import { spawn, spawnSync } from 'node:child_process';
import { closeSync, existsSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readlinkSync, realpathSync, renameSync, rmSync, statSync } from 'node:fs';
import { constants } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { visible } from './text.ts';

const REPOSITORY = resolve(import.meta.dirname, '../../..');
const EXTENSION = join(REPOSITORY, 'extension/modules/turbofire.so');
const MARKER = '<turbofire>';
const PROBE = `echo "${MARKER}", json_encode([extension_loaded("turbofire"), (string) ini_get("turbofire.output_dir"), PHP_BINARY]);`;

class Refusal extends Error {}

function say(message: string): void {
    process.stderr.write(`turbofire: ${visible(message)}\n`);
}

type Probe = [loaded: boolean, folder: string, binary: string];

function probe(options: string[]): Probe {
    const { error, stdout } = spawnSync('php', [...options, '-r', PROBE], {
        encoding: 'utf8',
        env: { ...process.env, TURBOFIRE_TRACE: '0' },
    });
    if (error) {
        throw new Refusal((error as NodeJS.ErrnoException).code === 'ENOENT' ? 'php is not on the PATH' : `php cannot be run: ${error.message}`);
    }
    const answer = stdout.lastIndexOf(MARKER);
    return answer === -1 ? [false, '', ''] : (JSON.parse(stdout.slice(answer + MARKER.length).split('\n')[0] ?? '') as Probe);
}

function prepare(script: string): { options: string[]; folder: string; chosen: boolean; binary: string } {
    const stats = statSync(script, { throwIfNoEntry: false });
    if (stats?.isDirectory()) throw new Refusal(`${script}: it is a folder, not a script`);
    if (!stats?.isFile()) throw new Refusal(`${script}: no such script file`);
    const { options, loaded, folder, chosen, binary } = detect();
    if (!loaded) {
        throw new Refusal(`the Turbofire extension is not loadable by this php; build it with: make extension (run it in ${REPOSITORY})`);
    }
    return { options, folder, chosen, binary };
}

function detect() {
    const options: string[] = [];
    let [loaded, folder, binary] = probe(options);
    if (!loaded) {
        options.push('-d', `extension=${EXTENSION}`);
        [loaded, folder, binary] = probe(options);
    }
    const chosen = loaded && folder !== '';
    return { options, loaded, folder: resolve(chosen ? folder : '/tmp/turbofire'), chosen, binary };
}

export function profileFolder(): string {
    try {
        return detect().folder;
    } catch {
        return '/tmp/turbofire';
    }
}

function guard(folder: string, made: boolean): void {
    const user = process.geteuid?.();
    if (user === undefined) return;
    const entry = lstatSync(folder, { throwIfNoEntry: false });
    const found = entry?.uid === user ? statSync(folder, { throwIfNoEntry: false }) : entry;
    if (found === undefined && !made) return;
    let reason;
    if (found === undefined) reason = 'cannot be checked';
    else if (found.uid !== user) reason = 'belongs to another user';
    else if (found.mode & 0o022) reason = 'is writable by others';
    if (reason) throw new Refusal(`${folder} ${reason}, nothing is recorded; choose a folder with turbofire.output_dir`);
}

function privateFolder(folder: string, chosen: boolean): string {
    try {
        let made = false;
        try {
            mkdirSync(folder, { recursive: true, mode: 0o700 });
            made = true;
        } finally {
            if (!chosen) guard(folder, made);
        }
        return mkdtempSync(join(folder, '.run-'));
    } catch (error) {
        if (error instanceof Refusal) throw error;
        throw new Refusal(`the profile folder ${folder} cannot be created or written (${(error as NodeJS.ErrnoException).code ?? 'error'})`);
    }
}

function link(path: string): string {
    try {
        return readlinkSync(path);
    } catch {
        return '';
    }
}

function holders(marker: string, binary: string): number[] {
    if (existsSync('/proc')) {
        const executable = realpathSync(binary);
        return readdirSync('/proc')
            .filter((pid) => /^\d+$/.test(pid) && link(`/proc/${pid}/fd/3`) === marker && link(`/proc/${pid}/exe`) === executable)
            .map(Number);
    }
    const names = [basename(binary), basename(realpathSync(binary))];
    const { stdout, signal } = spawnSync('/usr/sbin/lsof', ['-n', '-P', '+c0', '-Fpc', '--', marker], { encoding: 'utf8' });
    if (signal) return holders(marker, binary);
    return Array.from(stdout.matchAll(/^p(\d+)\nc(.*)$/gm))
        .filter(([, , name = '']) => names.includes(name))
        .map(([, pid]) => Number(pid));
}

function terminate(pid: number): void {
    try {
        process.kill(pid, 'SIGTERM');
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error;
    }
}

async function trace(options: string[], binary: string, runFolder: string, script: string, args: string[]): Promise<number> {
    const marker = join(realpathSync(runFolder), 'alive');
    const inherited = openSync(marker, 'w');
    const stayAlive = (): void => undefined;
    for (const signal of ['SIGINT', 'SIGQUIT', 'SIGHUP'] as const) process.on(signal, stayAlive);
    const php = spawn('php', [...options, '-d', `turbofire.output_dir=${runFolder}`, '-f', script, '--', ...args], {
        stdio: ['inherit', 'inherit', 'inherit', inherited],
        env: { ...process.env, TURBOFIRE_TRACE: '1' },
    });
    closeSync(inherited);
    process.on('SIGTERM', () => {
        const running = php.exitCode === null && php.signalCode === null ? [php.pid ?? 0] : [];
        new Set([...running, ...holders(marker, binary)]).forEach(terminate);
    });
    const code = await new Promise<number>((done, failed) => {
        php.on('error', failed);
        php.on('exit', (status, signal) => {
            done(signal ? 128 + constants.signals[signal] : (status ?? 1));
        });
    });
    while (holders(marker, binary).length > 0) await setTimeout(100);
    return code;
}

function collect(runFolder: string, folder: string): string[] {
    const profiles = readdirSync(runFolder)
        .filter((name) => name.endsWith('.json'))
        .sort()
        .map((name) => {
            const profile = join(folder, name);
            renameSync(join(runFolder, name), profile);
            return profile;
        });
    rmSync(runFolder, { recursive: true, force: true });
    return profiles;
}

function quoted(path: string): string {
    return /^[\w./-]+$/.test(path) ? path : `'${path.replaceAll("'", "'\\''")}'`;
}

export async function run(script: string, args: string[]): Promise<number> {
    try {
        const { options, folder, chosen, binary } = prepare(script);
        const runFolder = privateFolder(folder, chosen);
        const code = await trace(options, binary, runFolder, script, args);
        const profiles = collect(runFolder, folder);
        if (profiles.length === 0) say(`no profile was written in ${folder} (script killed, or folder full or not writable)`);
        for (const profile of profiles) {
            say(`profile: ${profile}`);
            say(`read it with: turbofire report ${quoted(profile)}`);
        }
        return code;
    } catch (error) {
        if (!(error instanceof Refusal)) throw error;
        say(error.message);
        return 1;
    }
}
