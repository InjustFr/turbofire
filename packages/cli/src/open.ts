import { accessSync, closeSync, constants, fstatSync, openSync, readdirSync, readFileSync, readSync, realpathSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { isIPv4 } from 'node:net';
import { basename, dirname, extname, join, relative, resolve, sep } from 'node:path';
import { ProfileError, readProfile } from '@turbofire/profile';
import { LARGEST_FILE, REASONS, reason } from './report.ts';
import { visible } from './text.ts';

const LISTED = 100;
const START = 64 * 1024;
const END = 64;
const SMALL_FILE = 1024 * 1024;
const DEFAULT_FOLDER = '/tmp/turbofire';
const LISTEN_REASONS: Partial<Record<string, string>> = {
    EADDRINUSE: 'the port is taken',
    EADDRNOTAVAIL: 'this machine has no such address',
    EACCES: 'permission denied',
};
const ROOT = resolve(import.meta.dirname, '../../..');

const TYPES: Partial<Record<string, string>> = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
};

const HEADERS = {
    'Content-Security-Policy':
        "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; connect-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Referrer-Policy': 'no-referrer',
    'Cache-Control': 'no-store',
};

function names(folder: string): string[] {
    try {
        return readdirSync(folder, { withFileTypes: true })
            .filter((entry) => entry.isFile() && entry.name.endsWith('.json') && !entry.name.startsWith('.'))
            .map((entry) => entry.name);
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
        throw error;
    }
}

function opened<T>(path: string, read: (descriptor: number, size: number) => T): T {
    const descriptor = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
        const stats = fstatSync(descriptor);
        if (!stats.isFile()) throw new ProfileError('it is not a file');
        return read(descriptor, stats.size);
    } finally {
        closeSync(descriptor);
    }
}

function header(start: string): Partial<Record<string, unknown>> | null {
    const end = start.indexOf(',"functions":[');
    if (end === -1) return null;
    try {
        const data = JSON.parse(`${start.slice(0, end)}}`) as Partial<Record<string, unknown>>;
        const { format, label, runtime, createdAt, time, mode } = data;
        const known = format === 'turbofire/1' && (mode === 'trace' || mode === 'sample');
        return known && typeof label === 'string' && typeof runtime === 'string' && typeof createdAt === 'number' && typeof time === 'number'
            ? data
            : null;
    } catch {
        return null;
    }
}

function modified(path: string): number {
    try {
        return statSync(path).mtimeMs;
    } catch {
        return 0;
    }
}

function entry(folder: string, name: string) {
    try {
        return opened(join(folder, name), (descriptor, size) => {
            if (size > LARGEST_FILE) return { name, error: 'tooLarge' };
            const buffer = Buffer.alloc(Math.min(size, START));
            const data = header(buffer.toString('utf8', 0, readSync(descriptor, buffer, 0, buffer.length, 0)));
            if (data) {
                const tail = Buffer.alloc(Math.min(size, END));
                const end = tail.toString('utf8', 0, readSync(descriptor, tail, 0, tail.length, size - tail.length));
                if (!/\]\s*\}\s*$/.test(end)) return { name, error: 'not valid JSON' };
                const { label, runtime, createdAt, time, mode } = data;
                return { name, label, runtime, createdAt, time, estimated: mode === 'sample' };
            }
            if (size > SMALL_FILE) return { name, error: 'not a Turbofire profile' };
            const profile = readProfile(readFileSync(descriptor, 'utf8'));
            return {
                name,
                label: profile.label,
                runtime: profile.runtime,
                createdAt: profile.createdAt,
                time: profile.mode === 'trace' ? profile.time : profile.estimatedTime,
                estimated: profile.mode === 'sample',
            };
        });
    } catch (error) {
        const { code, message } = error as NodeJS.ErrnoException;
        return { name, error: code ?? message };
    }
}

export function listing(folder: string, given?: string) {
    const all = names(folder).map((name) => ({ name, modified: modified(join(folder, name)) }));
    const profiles = all
        .sort((a, b) => b.modified - a.modified)
        .filter(({ name }, index) => index < LISTED || name === given)
        .map(({ name }) => entry(folder, name))
        .sort((a, b) => Number('createdAt' in b ? b.createdAt : 0) - Number('createdAt' in a ? a.createdAt : 0))
        .map((found) => ({
            ...found,
            file: visible(found.name),
            ...('label' in found ? { label: visible(found.label as string), runtime: visible(found.runtime as string) } : {}),
            ...('error' in found ? { error: visible(found.error) } : {}),
        }));
    return { total: all.length, profiles };
}

function list(response: ServerResponse, folder: string, given: string | undefined): void {
    let found: ReturnType<typeof listing>;
    try {
        found = listing(folder, given);
    } catch (error) {
        text(response, 403, visible(reason(error)));
        return;
    }
    send(response, 200, 'application/json', JSON.stringify(found));
}

function assets(dist: string): Map<string, string> {
    const files = readdirSync(dist, { recursive: true, withFileTypes: true }).filter((found) => found.isFile());
    return new Map(
        files.map((found) => {
            const path = join(found.parentPath, found.name);
            return [`/${relative(dist, path).split(sep).join('/')}`, path];
        }),
    );
}

function send(response: ServerResponse, status: number, type: string, body: string | Buffer): void {
    response.writeHead(status, { ...HEADERS, 'Content-Type': type, 'Content-Length': Buffer.byteLength(body) });
    response.end(body);
}

function text(response: ServerResponse, status: number, body: string): void {
    send(response, status, 'text/plain; charset=utf-8', body);
}

function known(folder: string, segment: string): string | undefined {
    try {
        const name = decodeURIComponent(segment);
        return names(folder).includes(name) ? name : undefined;
    } catch {
        return undefined;
    }
}

function profile(response: ServerResponse, folder: string, segment: string): void {
    const name = known(folder, segment);
    if (name === undefined) {
        text(response, 404, 'not found');
        return;
    }
    try {
        const content = opened(join(folder, name), (descriptor, size) => (size > LARGEST_FILE ? null : readFileSync(descriptor, 'utf8')));
        if (content === null) {
            text(response, 413, 'too large');
            return;
        }
        readProfile(content);
        send(response, 200, 'application/json', content);
    } catch (error) {
        const { code, message } = error as NodeJS.ErrnoException;
        text(response, 422, visible(code ?? message));
    }
}

export interface Address {
    host: string;
    port: number;
}

export function address(value: string): Address | null {
    const [, host = '', port = ''] = /^([^:]+):(\d{1,5})$/.exec(value) ?? [];
    return isIPv4(host) && Number(port) <= 65535 ? { host, port: Number(port) } : null;
}

export function serve(folder: string, dist: string, given?: string, listen?: Address): Promise<{ server: Server; url: string }> {
    const files = assets(dist);
    let host = '';
    const answer = (request: IncomingMessage, response: ServerResponse): void => {
        const sent = request.headers.host ?? '';
        if (listen ? !/^127\.0\.0\.1(:\d{1,5})?$/.test(sent) : sent !== host) {
            text(response, 421, 'unknown host');
            return;
        }
        if (request.method !== 'GET' && request.method !== 'HEAD') {
            text(response, 405, 'method not allowed');
            return;
        }
        const [path = ''] = (request.url ?? '').split('?');
        const file = files.get(path === '/' ? '/index.html' : path);
        if (file !== undefined) send(response, 200, TYPES[extname(file)] ?? 'application/octet-stream', readFileSync(file));
        else if (path === '/api/profiles') list(response, folder, given);
        else if (path.startsWith('/api/profiles/')) profile(response, folder, path.slice('/api/profiles/'.length));
        else text(response, 404, 'not found');
    };
    const server = createServer((request, response) => {
        try {
            answer(request, response);
        } catch (error) {
            text(response, 500, visible((error as Error).message));
        }
    });
    return new Promise((done, failed) => {
        server.once('error', failed);
        server.listen(listen?.port ?? 0, listen?.host ?? '127.0.0.1', () => {
            const bound = server.address();
            host = `127.0.0.1:${typeof bound === 'object' && bound ? bound.port : 0}`;
            done({ server, url: `http://${host}/` });
        });
    });
}

function refused(path: string): string | { folder: string; name: string } {
    try {
        const real = realpathSync(path);
        const stats = statSync(real);
        if (stats.isDirectory()) return 'it is a folder';
        if (!stats.isFile()) return 'it is not a file';
        accessSync(real, constants.R_OK);
        const name = basename(real);
        if (!name.endsWith('.json') || name.startsWith('.')) return 'the name of a profile ends with .json and does not start with a dot';
        return { folder: dirname(real), name };
    } catch (error) {
        const { code, message } = error as NodeJS.ErrnoException;
        return REASONS[code ?? ''] ?? code ?? message;
    }
}

export async function open(path: string | undefined, listen?: Address, dist = join(ROOT, 'packages/web/dist')): Promise<number> {
    let folder = DEFAULT_FOLDER;
    let query = '';
    let given: string | undefined;
    if (path !== undefined) {
        const found = refused(path);
        if (typeof found === 'string') {
            process.stderr.write(`turbofire: cannot open ${visible(path)}: ${visible(found)}\n`);
            return 1;
        }
        folder = found.folder;
        given = found.name;
        query = `#/overview?profile=${encodeURIComponent(found.name)}`;
    }
    try {
        statSync(join(dist, 'index.html'));
    } catch {
        process.stderr.write(`turbofire: the interface is not built; build it with: npm run build (run it in ${visible(ROOT)})\n`);
        return 1;
    }
    let served: Awaited<ReturnType<typeof serve>>;
    try {
        served = await serve(folder, dist, given, listen);
    } catch (error) {
        const { code, message } = error as NodeJS.ErrnoException;
        const at = listen ? `${listen.host}:${listen.port}` : '127.0.0.1';
        process.stderr.write(`turbofire: cannot listen on ${at}: ${LISTEN_REASONS[code ?? ''] ?? visible(code ?? message)}\n`);
        return 1;
    }
    const { server, url } = served;
    const stopped = new Promise<void>((done) => {
        const stop = (): void => {
            server.close(() => {
                done();
            });
            server.closeAllConnections();
        };
        process.once('SIGINT', stop);
        process.once('SIGTERM', stop);
    });
    try {
        if (names(folder).length === 0) {
            process.stdout.write(`turbofire: no profile in ${visible(folder)}; record one with: turbofire run <script.php>\n`);
        }
    } catch (error) {
        process.stderr.write(`turbofire: cannot read ${visible(folder)}: ${visible(reason(error))}\n`);
    }
    process.stdout.write(`turbofire: open ${url}${query}\nturbofire: press Ctrl+C to stop\n`);
    await stopped;
    return 0;
}
