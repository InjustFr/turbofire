import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { address, listing, open, serve } from '../src/open.ts';
import { writeProfile } from './profiles.ts';
import { turbofire } from './turbofire.ts';

const root = mkdtempSync(join(tmpdir(), 'turbofire-open-'));
const folder = join(root, 'profiles');
const dist = join(root, 'dist');
let served: Awaited<ReturnType<typeof serve>>;
let good = '';

function get(path: string, options: { host?: string; method?: string; from?: typeof served } = {}): Promise<{ status: number; body: string; policy: string }> {
    const { port, host } = new URL((options.from ?? served).url);
    return new Promise((done, failed) => {
        request({ host: '127.0.0.1', port, path, method: options.method ?? 'GET', headers: { host: options.host ?? host } }, (response) => {
            let body = '';
            response.on('data', (data: Buffer) => (body += data.toString()));
            response.on('end', () => {
                done({ status: response.statusCode ?? 0, body, policy: String(response.headers['content-security-policy']) });
            });
        })
            .on('error', failed)
            .end();
    });
}

beforeAll(async () => {
    mkdirSync(folder);
    mkdirSync(dist);
    mkdirSync(join(folder, 'sub'));
    writeFileSync(join(dist, 'index.html'), 'interface');
    good = writeProfile(folder, [['f', null, 0]], [[-1, 0, 1, 5, 0, 0]], { label: 'GET /‮x' }).slice(folder.length + 1);
    writeFileSync(join(root, 'secret.json'), 'secret');
    writeFileSync(join(folder, 'other.json'), '{"password":"secret"}');
    writeFileSync(join(folder, '.hidden.json'), 'secret');
    writeFileSync(join(folder, 'notes.txt'), 'secret');
    writeFileSync(join(folder, 'sub', 'in.json'), 'secret');
    symlinkSync(join(root, 'secret.json'), join(folder, 'link.json'));
    served = await serve(folder, dist);
});

afterAll(() => {
    served.server.close();
    rmSync(root, { recursive: true, force: true });
});

describe('the server of open', () => {
    it('serves the interface, the list and a profile, with its policy', async () => {
        const page = await get('/');
        expect([page.status, page.body]).toEqual([200, 'interface']);
        expect(page.policy).toContain("default-src 'none'");
        expect(page.policy).toContain("frame-ancestors 'none'");
        const list = JSON.parse((await get('/api/profiles')).body) as { total: number; profiles: { name: string; label?: string }[] };
        expect(list.total).toBe(2);
        expect(list.profiles.find((entry) => entry.name === good)?.label).toBe('GET /\\u{202e}x');
        expect(list.profiles.find((entry) => entry.name === 'other.json')).toHaveProperty('error');
        expect((await get(`/api/profiles/${good}`)).status).toBe(200);
    });

    it.each([{ host: 'evil.example' }, { host: 'localhost' }, { method: 'POST' }, { method: 'DELETE' }])('refuses %j', async (options) => {
        for (const path of ['/', '/api/profiles', `/api/profiles/${good}`]) {
            const answer = await get(path, options);
            expect(answer.status).toBeGreaterThanOrEqual(400);
            expect(answer.body).not.toContain('turbofire/1');
        }
    });

    it.each([
        '/api/profiles/../secret.json',
        '/api/profiles/%2e%2e%2fsecret.json',
        '/api/profiles/..%2Fsecret.json',
        `/api/profiles/${encodeURIComponent(join(root, 'secret.json'))}`,
        '/api/profiles/.hidden.json',
        '/api/profiles/notes.txt',
        '/api/profiles/sub%2Fin.json',
        '/api/profiles/link.json',
        '/api/profiles/other.json',
        '/api/profiles/%',
        '/../secret.json',
    ])('never sends what %s names', async (path) => {
        const answer = await get(path);
        expect(answer.status).toBeGreaterThanOrEqual(400);
        expect(answer.body).not.toContain('secret"');
        expect(answer.body).not.toBe('secret');
    });
});

describe('the list of open', () => {
    const write = (name: string) => writeProfile(join(root, name), [['f', null, 0]], [[-1, 0, 1, 5, 0, 0]]);

    it('says a profile with a cut end is broken', () => {
        mkdirSync(join(root, 'cut'));
        const path = write('cut');
        writeFileSync(path, readFileSync(path, 'utf8').slice(0, -10));
        expect(listing(join(root, 'cut')).profiles[0]).toHaveProperty('error', 'not valid JSON');
    });

    it('keeps the given profile beyond the 100 most recent', () => {
        mkdirSync(join(root, 'many'));
        const old = write('many');
        utimesSync(old, 1, 1);
        for (let index = 0; index < 101; index++) write('many');
        expect(listing(join(root, 'many')).profiles).toHaveLength(100);
        const found = listing(join(root, 'many'), old.slice(join(root, 'many').length + 1));
        expect([found.total, found.profiles.length]).toEqual([102, 101]);
        expect(found.profiles.map((entry) => join(root, 'many', entry.name))).toContain(old);
    });
});

describe('open with a listening address', () => {
    it('answers the Host 127.0.0.1 with any port, and no other', async () => {
        const running = await serve(folder, dist, undefined, { host: '0.0.0.0', port: 0 });
        try {
            expect(running.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/$/);
            for (const host of ['127.0.0.1', '127.0.0.1:1234']) expect((await get('/api/profiles', { host, from: running })).status).toBe(200);
            for (const host of ['evil.example:7227', 'localhost:7227', '0.0.0.0:7227', 'interface:7227', '127.0.0.1.evil.example']) {
                const answer = await get(`/api/profiles/${good}`, { host, from: running });
                expect([answer.status, answer.body]).toEqual([421, 'unknown host']);
            }
        } finally {
            running.server.close();
        }
    });

    it('refuses any other port than its own without the option', async () => {
        expect((await get('/', { host: '127.0.0.1:1' })).status).toBe(421);
    });

    it.each(['7227', 'localhost:1', '::1:1', '1.2.3.4:65536', '1.2.3:1', '0.0.0.0:'])('does not take %s', (value) => {
        expect(address(value)).toBeNull();
    });

    it.each([
        [['open', '--listen'], 2, 'Usage:'],
        [['open', '--listen', 'localhost:1'], 2, '--listen needs'],
    ])('refuses %j', (args, code, message) => {
        const { status, stderr } = turbofire(args, { cwd: root });
        expect(status).toBe(code);
        expect(stderr).toContain(message);
    });

    it.each([
        ['192.0.2.1', () => 0, 'this machine has no such address'],
        ['127.0.0.1', () => Number(new URL(served.url).port), 'the port is taken'],
    ])('says in one line why it cannot listen on %s', async (host, port, reason) => {
        const stderr = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
        try {
            expect(await open(undefined, { host, port: port() }, dist)).toBe(1);
            expect(stderr.mock.calls).toEqual([[`turbofire: cannot listen on ${host}:${port()}: ${reason}\n`]]);
        } finally {
            stderr.mockRestore();
        }
    });

    it.skipIf(process.getuid?.() === 0)('says why a folder cannot be read', async () => {
        const closed = join(root, 'closed');
        mkdirSync(closed, { mode: 0o000 });
        const running = await serve(closed, dist);
        try {
            const answer = await get('/api/profiles', { from: running });
            expect([answer.status, answer.body]).toEqual([403, 'permission denied']);
            expect(listing(join(root, 'nowhere'))).toEqual({ total: 0, profiles: [] });
        } finally {
            running.server.close();
            chmodSync(closed, 0o700);
        }
    });
});

describe('turbofire open', () => {
    it.each([
        [['open', 'none.json'], 1, 'turbofire: cannot open none.json: no such file\n'],
        [['open', '.'], 1, 'turbofire: cannot open .: it is a folder\n'],
        [['open', '--port'], 2, 'Usage:'],
        [['open', 'a', 'b'], 2, 'unexpected argument b'],
    ])('refuses %j', (args, code, message) => {
        const { status, stderr } = turbofire(args, { cwd: root });
        expect(status).toBe(code);
        expect(stderr).toContain(message);
    });

    it('is listed by --help', () => {
        expect(turbofire(['--help']).stdout).toContain('turbofire open [profile]');
    });
});
