import { spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { afterAll, describe, expect, it } from 'vitest';
import { BIN, turbofire } from './turbofire.ts';

const folder = realpathSync(mkdtempSync(join(tmpdir(), 'turbofire-run-')));
const extension = join(import.meta.dirname, '../../../extension/modules/turbofire.so');
afterAll(() => {
    rmSync(folder, { recursive: true, force: true });
});

let written = 0;
function setup(code: string, ini: string[] = []) {
    const cwd = join(folder, String(written++));
    const profiles = join(cwd, 'deep', 'profiles');
    mkdirSync(cwd);
    writeFileSync(join(cwd, 'php.ini'), [`turbofire.output_dir=${profiles}`, ...ini].join('\n'));
    writeFileSync(join(cwd, 'script.php'), `<?php\n${code}\n`);
    return { cwd, profiles, env: { ...process.env, PHPRC: cwd, PHP_INI_SCAN_DIR: '' } };
}

function named(stderr: string): string[] {
    return Array.from(stderr.matchAll(/^turbofire: profile: (.+)$/gm), (match) => match[1] ?? '');
}

interface Traced {
    functions: [string][];
    nodes: number[][];
}

function calls(profile: string): Record<string, number> {
    const { functions, nodes } = JSON.parse(readFileSync(profile, 'utf8')) as Traced;
    const counts: Record<string, number> = {};
    for (const [, index = 0, count = 0] of nodes) {
        const name = functions[index]?.[0] ?? '';
        counts[name] = (counts[name] ?? 0) + count;
    }
    return counts;
}

describe('run', () => {
    it('traces the script, keeps its streams and arguments, and names the profile', () => {
        const options = setup('function twice($x) { return $x . $x; } twice(1); twice(2); twice(3); echo json_encode($argv), stream_get_contents(STDIN); fwrite(STDERR, "mine\\n");');
        const args = ['--json', '--help', '-d', '--', 'a b', ''];
        const { stdout, stderr, status } = turbofire(['run', 'script.php', ...args], { ...options, input: ' in' });
        expect(status).toBe(0);
        expect(stdout).toBe(`${JSON.stringify(['script.php', ...args])} in`);
        const [profile = ''] = named(stderr);
        expect(stderr).toBe(`mine\nturbofire: profile: ${profile}\nturbofire: read it with: turbofire report ${profile}\n`);
        expect(profile.startsWith(`${options.profiles}/`)).toBe(true);
        expect(calls(profile)['twice']).toBe(3);
        expect(readdirSync(options.profiles)).toHaveLength(1);
        expect(turbofire(['report', profile]).stdout).toContain('| `twice` | 3 |');
    });

    it('accepts a script starting with a dash after --', () => {
        const options = setup('');
        writeFileSync(join(options.cwd, '-x.php'), '<?php echo $argv[0];');
        expect(turbofire(['run', '--', '-x.php'], options).stdout).toBe('-x.php');
    });

    it('works when php.ini already loads the extension', () => {
        const options = setup('echo 1;', [`extension=${extension}`]);
        const { stdout, stderr, status } = turbofire(['run', 'script.php'], options);
        expect([status, stdout]).toEqual([0, '1']);
        expect(stderr).not.toContain('Warning');
        expect(named(stderr)).toHaveLength(1);
    });

    it.each([
        ['exit(7);', 7],
        ['missing();', 255],
    ])('keeps the exit code of %s', (code, expected) => {
        const { status, stderr } = turbofire(['run', 'script.php'], setup(code));
        expect(status).toBe(expected);
        expect(named(stderr)).toHaveLength(1);
    });

    it('says that a killed script left no profile', () => {
        const options = setup('exec("kill -9 " . getmypid());');
        const { status, stderr } = turbofire(['run', 'script.php'], options);
        expect(status).toBe(137);
        expect(stderr).toContain('no profile was written');
        expect(readdirSync(options.profiles)).toEqual([]);
    });

    it('names the profile of every fork, even one that outlives the script', () => {
        const options = setup('function child() {} if (pcntl_fork() === 0) { usleep(300000); child(); exit; }');
        const profiles = named(turbofire(['run', 'script.php'], options).stderr);
        expect(profiles).toHaveLength(2);
        expect(profiles.filter((profile) => calls(profile)['child'] === 1)).toHaveLength(1);
    });

    it('waits for a fork that changed its process title', () => {
        const options = setup('function child() {} if (pcntl_fork() === 0) { cli_set_process_title("worker"); usleep(500000); child(); exit; }');
        const profiles = named(turbofire(['run', 'script.php'], options).stderr);
        expect(profiles).toHaveLength(2);
        expect(readdirSync(options.profiles)).toHaveLength(2);
    });

    it('does not wait for another program left in the background', () => {
        const started = Date.now();
        const { status } = turbofire(['run', 'script.php'], setup('exec("sleep 20 > /dev/null 2>&1 &");'));
        expect(status).toBe(0);
        expect(Date.now() - started).toBeLessThan(15000);
    });

    it('names only its own profile when other runs share the folder', () => {
        const options = setup('');
        mkdirSync(options.profiles, { recursive: true });
        writeFileSync(join(options.profiles, 'other.json'), '{}');
        const profiles = named(turbofire(['run', 'script.php'], options).stderr);
        expect(profiles).toHaveLength(1);
        expect(profiles[0]).not.toContain('other');
    });

    it('keeps waiting for a fork that is shutting down after Ctrl-C', async () => {
        const options = setup(
            'function child() {} $parent = getmypid(); if (pcntl_fork() === 0) { pcntl_async_signals(true); $stop = false; pcntl_signal(SIGINT, function () use (&$stop) { $stop = true; }); while (shell_exec("kill -0 $parent 2>&1") === null) usleep(10000); touch("ready"); while (!$stop) usleep(10000); usleep(2000000); child(); exit; }',
        );
        const run = spawn(BIN, ['run', 'script.php'], { ...options, detached: true });
        let stderr = '';
        run.stderr.on('data', (data: Buffer) => (stderr += data.toString()));
        const code = new Promise((done) => run.on('close', done));
        while (!existsSync(join(options.cwd, 'ready'))) await setTimeout(20);
        await setTimeout(300);
        process.kill(-(run.pid ?? 0), 'SIGINT');
        expect(await code).toBe(0);
        const profiles = named(stderr);
        expect(profiles).toHaveLength(2);
        expect(profiles.filter((profile) => calls(profile)['child'] === 1)).toHaveLength(1);
        expect(readdirSync(options.profiles)).toHaveLength(2);
    });

    it('forwards SIGTERM once', async () => {
        const options = setup(
            'pcntl_async_signals(true); $n = 0; pcntl_signal(SIGTERM, function () use (&$n) { $n++; }); touch("ready"); while (!$n) usleep(10000); usleep(300000); echo $n; exit(3);',
        );
        const run = spawn(BIN, ['run', 'script.php'], options);
        let stdout = '';
        run.stdout.on('data', (data: Buffer) => (stdout += data.toString()));
        const code = new Promise((done) => run.on('close', done));
        while (!existsSync(join(options.cwd, 'ready'))) await setTimeout(20);
        run.kill('SIGTERM');
        expect(await code).toBe(3);
        expect(stdout).toBe('1');
    });

    it('sends SIGTERM to a script that changed its process title', async () => {
        const options = setup('cli_set_process_title("worker"); touch("ready"); sleep(20); echo "survived";');
        const run = spawn(BIN, ['run', 'script.php'], options);
        let stdout = '';
        run.stdout.on('data', (data: Buffer) => (stdout += data.toString()));
        const code = new Promise((done) => run.on('close', done));
        while (!existsSync(join(options.cwd, 'ready'))) await setTimeout(20);
        run.kill('SIGTERM');
        expect(await code).toBe(143);
        expect(stdout).toBe('');
    });

    it.each([
        ['none.php', 'none.php: no such script file'],
        ['.', '.: it is a folder, not a script'],
    ])('does not start %s', (script, message) => {
        const { status, stderr } = turbofire(['run', script], setup(''));
        expect([status, stderr]).toEqual([1, `turbofire: ${message}\n`]);
    });

    it('does not start without a profile folder, php or the extension', () => {
        const options = setup('echo "started";');
        writeFileSync(join(options.cwd, 'deep'), '');
        const refused = turbofire(['run', 'script.php'], options);
        expect([refused.status, refused.stdout]).toEqual([1, '']);
        expect(refused.stderr).toMatch(/^turbofire: the profile folder .+ cannot be created or written \(ENOTDIR\)\n$/);

        const bin = join(options.cwd, 'bin');
        mkdirSync(bin);
        const path = `${bin}:${process.execPath.replace(/\/node$/, '')}`;
        const env = { ...options.env, PATH: path };
        const run = () => spawn(process.execPath, ['--experimental-strip-types', '--disable-warning=ExperimentalWarning', BIN, 'run', 'script.php'], { cwd: options.cwd, env });
        const output = async (): Promise<string> => {
            const child = run();
            let text = '';
            child.stderr.on('data', (data: Buffer) => (text += data.toString()));
            const code = await new Promise((done) => child.on('close', done));
            return `${String(code)} ${text}`;
        };
        return output().then(async (without) => {
            expect(without).toBe('1 turbofire: php is not on the PATH\n');
            writeFileSync(join(bin, 'php'), '#!/bin/sh\necho "PHP Warning: nope" >&2\necho \'<turbofire>[false,""]\'\n');
            chmodSync(join(bin, 'php'), 0o755);
            expect(await output()).toMatch(/^1 turbofire: the Turbofire extension is not loadable by this php; build it with: make extension \(run it in .+\)\n$/);
        });
    });
});

describe('report --compare', () => {
    it('matches the closures and eval code of a script after lines are added above them', () => {
        const script = `function render() {
            $outer = function ($x) { $inner = fn () => strlen($x); return $inner(); };
            $outer("x");
            eval('$f = function () { return 1; }; $f(); $f();');
            $object = new class { function go() { return array_map(fn ($v) => $v, [1, 2, 3]); } };
            $object->go();
        }
        render();`;
        const options = setup(script);
        const trace = (): string => named(turbofire(['run', 'script.php'], options).stderr)[0] ?? '';
        const before = trace();
        writeFileSync(join(options.cwd, 'script.php'), `<?php\n\n\n${script}\n`);
        const { stdout, status } = turbofire(['report', '--compare', before, trace(), '--json']);
        expect(status).toBe(0);
        expect(JSON.parse(stdout)).toMatchObject({
            newFunctions: 0,
            goneFunctions: 0,
            warnings: [],
            calls: { before: 12, after: 12, difference: 0 },
            functionCount: { before: 9, after: 9 },
            rankings: { calls: { differing: 0 } },
        });
        const evaluated = Object.entries(calls(before)).find(([name]) => name.startsWith('{closure:') && name.includes("eval()'d code"));
        expect(evaluated?.[1]).toBe(2);
    });
});
