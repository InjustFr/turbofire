import { spawn, spawnSync, type SpawnSyncReturns } from 'node:child_process';
import { once } from 'node:events';
import { chmodSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { Session } from 'node:inspector';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { analyze, readProfile, type SampleProfile } from '../../profile/src/index.ts';
import { buildProfile, listFunctions } from '../src/build.js';
import { createRecorder, debuggerReaders } from '../src/recorder.js';

const AGENT = new URL('../src/agent.js', import.meta.url).href;
const ROOT = mkdtempSync(join(tmpdir(), 'turbofire-'));
const TOKEN = 'very-secret-token';
const TIMEOUT = 60_000;

afterAll(() => {
    rmSync(ROOT, { recursive: true, force: true });
});

function app(name: string, source: string): string {
    const directory = mkdtempSync(join(ROOT, 'app-'));
    const path = join(directory, name);
    writeFileSync(path, source);
    return path;
}

function environment(out: string, extra: Record<string, string>): NodeJS.ProcessEnv {
    const clean = Object.entries(process.env).filter(([key]) => !/^(TURBOFIRE_|NODE_OPTIONS$)/.test(key));
    return { ...Object.fromEntries(clean), TURBOFIRE_OUTPUT_DIR: out, ...extra };
}

function run(script: string, extra: Record<string, string> = { TURBOFIRE_TRACE: '1' }, args: string[] = []) {
    const out = join(mkdtempSync(join(ROOT, 'out-')), 'profiles');
    const result: SpawnSyncReturns<string> = spawnSync(process.execPath, ['--import', AGENT, script, ...args], {
        env: environment(out, extra),
        encoding: 'utf8',
        timeout: TIMEOUT,
    });
    return { ...result, out };
}

function files(out: string): string[] {
    try {
        return readdirSync(out);
    } catch {
        return [];
    }
}

function read(path: string): SampleProfile {
    const profile = readProfile(readFileSync(path, 'utf8'));
    if (profile.mode !== 'sample') throw new Error('not a sample');
    return profile;
}

function only(out: string): SampleProfile {
    const found = files(out);
    expect(found).toEqual([expect.stringMatching(/^\d+-[0-9a-f]{16}\.json$/)]);
    return read(join(out, found[0] ?? ''));
}

function rows(profile: SampleProfile) {
    const byName = new Map(analyze(profile).functions.map((row) => [row.name, row]));
    return (name: string) => byName.get(name);
}

function median(values: number[]): number {
    return values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)] ?? Number.NaN;
}

function calls(coverage: string, script: string, name: string): number | undefined {
    type Report = { result: { url: string; functions: { functionName: string; ranges: { count: number }[] }[] }[] };
    const scripts = files(coverage).flatMap((file) => (JSON.parse(readFileSync(join(coverage, file), 'utf8')) as Report).result);
    const found = scripts.find((entry) => entry.url.endsWith(script))?.functions.find((entry) => entry.functionName === name);
    return found?.ranges[0]?.count;
}

const WORK = 'function spin(ms) { const end = Date.now() + ms; let n = 0; while (Date.now() < end) for (let i = 0; i < 100000; i++) n = (n + i) | 0 }\n';

describe('the order of the nodes', () => {
    it('is the one in which the samplers first saw them, times before memory', () => {
        const frame = (functionName: string) => ({ functionName, scriptId: '1', url: 'file:///app.js', lineNumber: 1, columnNumber: functionName.length });
        const node = (id: number, name: string, children: number[] = []) => ({ id, callFrame: frame(name), children });
        const heap = (id: number, name: string) => ({ id, callFrame: frame(name), selfSize: 8, children: [] });
        const built = buildProfile({
            cpu: {
                nodes: [node(1, '(root)', [2, 5]), node(2, 'main', [3, 4]), node(3, 'first'), node(4, 'second'), node(5, 'later')],
                samples: [3, 4, 5],
                timeDeltas: [1, 1, 1],
                startTime: 0,
                endTime: 3,
            },
            heap: { head: { ...heap(1, '(root)'), selfSize: 0, children: [heap(3, 'allocates'), heap(2, 'alsoAllocates')] } },
            coverage: null,
            source: () => null,
        }) as unknown as { functions: [string][]; nodes: [number, number][] };

        expect(built.nodes.map(([, fn]) => built.functions[fn]?.[0])).toEqual(['main', 'first', 'second', 'later', 'alsoAllocates', 'allocates']);
    });
});

describe('the lines of the own time', () => {
    const text = [
        'function hit() {}',
        '',
        'function primes(limit) {',
        '}',
        'function handler() {',
        '  for (;;) {}',
        '  primes();',
        '}',
        '',
        'function a() {} function b() {}',
        '',
        '',
        '',
        '',
        '',
    ].join('\n');
    const offset = (line: number): number => text.split('\n').slice(0, line - 1).join('\n').length + (line > 1 ? 1 : 0);
    const range = (functionName: string, from: number, to: number) => ({ functionName, ranges: [{ startOffset: offset(from), endOffset: offset(to + 1) - 1, count: 1 }] });
    const frame = (functionName: string, line: number) => ({ functionName, scriptId: '7', url: 'file:///app.js', lineNumber: line - 1, columnNumber: 9 });

    function built(positionTicks: [number, number][], { primes = false, refused = false } = {}) {
        const listed = new Map();
        listFunctions(listed, [{ scriptId: '7', url: 'file:///app.js', functions: [{ functionName: '', ranges: [{ startOffset: 0, endOffset: text.length, count: 1 }] }, range('hit', 1, 1), range('primes', 3, 4), range('a', 10, 10), { functionName: 'b', ranges: [{ startOffset: offset(10) + 16, endOffset: offset(10) + 31, count: 1 }] }] }]);
        const ticks = positionTicks.map(([line, count]) => ({ line, ticks: count }));
        const hitCount = positionTicks.reduce((total, [, count]) => total + count, 0);
        const handler = { id: 2, callFrame: frame('handler', 5), hitCount, positionTicks: ticks, children: primes ? [3] : [] };
        const profile = buildProfile({
            cpu: {
                nodes: [{ id: 1, callFrame: frame('(root)', 0), children: [2] }, handler, ...(primes ? [{ id: 3, callFrame: frame('primes', 3), children: [] }] : [])],
                samples: primes ? [2, 3] : [2],
                timeDeltas: [1000, 1000],
                startTime: 0,
                endTime: 2000,
            },
            heap: { head: { id: 1, callFrame: frame('(root)', 0), selfSize: 0, children: [] } },
            coverage: null,
            source: () => (refused ? null : text),
            listed,
            lastLine: ((_script: string, line: number) => (refused ? null : line === 4 ? 8 : 4)) as unknown as () => null,
        }) as unknown as { functions: [string][]; nodes: unknown[]; lines: [number, number, unknown[]][] };
        return profile;
    }

    it.each([false, true])('names the function declared before a line outside, in the profile or not: %s', (primes) => {
        const profile = built([[3, 6], [6, 2], [3, 2]], { primes });

        expect(profile.lines).toEqual([[0, 10, [[3, 8, true, ['primes', 3]], [6, 2, false, null]]]]);
        expect(profile.functions.map(([name]) => name)).toEqual(primes ? ['handler', 'primes'] : ['handler']);
    });

    it('keeps the line of a call as an ordinary line, and 5 lines at most', () => {
        const profile = built([[7, 9], [6, 5], [5, 4], [8, 3], [1, 2], [2, 1]]);

        expect(profile.lines).toEqual([[0, 24, [[7, 9, false, null], [6, 5, false, null], [5, 4, false, null], [8, 3, false, null], [1, 2, true, ['hit', 1]]]]]);
    });

    it('names nothing for a line past the end of the file, between functions, or where several are declared', () => {
        const profile = built([[530, 3], [2, 2], [10, 1]]);

        expect(profile.lines).toEqual([[0, 6, [[530, 3, true, null], [2, 2, true, null], [10, 1, true, null]]]]);
    });

    type Declared = [name: string, start: number, end: number];

    function linesIn(source: string, listedFunctions: Declared[], sampled: Declared[], line: number) {
        const listed = new Map();
        listFunctions(listed, [{ scriptId: '7', url: 'file:///app.js', functions: listedFunctions.map(([functionName, startOffset, endOffset]) => ({ functionName, ranges: [{ startOffset, endOffset, count: 1 }] })) }]);
        const nodes = sampled.map(([functionName, at], index) => {
            const before = source.slice(0, at).split('\n');
            const hit = index === sampled.length - 1;
            const callFrame = { ...frame(functionName, before.length), columnNumber: (before.at(-1) as string).length };
            return { id: index + 2, callFrame, hitCount: hit ? 1 : 0, positionTicks: hit ? [{ line, ticks: 1 }] : [], children: [] };
        });
        const profile = buildProfile({
            cpu: { nodes: [{ id: 1, callFrame: frame('(root)', 0), children: nodes.map((node) => node.id) }, ...nodes], samples: nodes.map((node) => node.id), timeDeltas: nodes.map(() => 1000), startTime: 0, endTime: 3000 },
            heap: { head: { id: 1, callFrame: frame('(root)', 0), selfSize: 0, children: [] } },
            coverage: null,
            source: () => source,
            listed,
        }) as unknown as { lines: [number, number, unknown[]][] };
        return profile.lines.map(([, , lines]) => lines);
    }

    it('gives each of two closures declared on one line its own end', () => {
        const source = '\nrun(() => 1, () => {\n\n});\n';
        const first: Declared = ['', source.indexOf('() => 1'), source.indexOf(', ()')];
        const second: Declared = ['', source.indexOf('() => {'), source.indexOf('}') + 1];

        expect(linesIn(source, [first, second], [first, second], 3)).toEqual([[[3, 1, false, null]]]);
    });

    it('names no closure when two are declared on the line, one of them no longer listed', () => {
        const source = 'function f() {}\nrun(() => 1, () => 1);\n';
        const f: Declared = ['f', source.indexOf('()'), 15];
        const first: Declared = ['', source.indexOf('() => 1'), source.indexOf(', ()')];
        const second: Declared = ['', source.lastIndexOf('() => 1'), source.indexOf(');')];

        expect(linesIn(source, [['f', 0, 15], first], [first, second, f], 2)).toEqual([[[2, 1, true, null]]]);
    });

    it.each([
        ['another length than V8 compiled', 400, 5],
        ['fewer lines than a sampled function', undefined, 40],
    ])('refuses a text of %s', (_case, length, line) => {
        const listed = new Map(length === undefined ? [] : [['7', { ranges: new Map(), length }]]);
        const profile = buildProfile({
            cpu: {
                nodes: [{ id: 1, callFrame: frame('(root)', 0), children: [2] }, { id: 2, callFrame: frame('handler', line), hitCount: 1, positionTicks: [{ line: line + 1, ticks: 1 }], children: [] }],
                samples: [2],
                timeDeltas: [1000],
                startTime: 0,
                endTime: 1000,
            },
            heap: { head: { id: 1, callFrame: frame('(root)', 0), selfSize: 0, children: [] } },
            coverage: null,
            source: () => text,
            listed,
        }) as unknown as { lines: unknown };

        expect(profile.lines).toEqual([[0, 1, [[line + 1, 1, false, null]]]]);
    });

    it.each([1, 2])('reads a stripped TypeScript file though V8 appended its address %i times', (appended) => {
        const url = 'file:///app.ts';
        const listed = new Map();
        const length = text.length + `\n\n//# sourceURL=${url}`.length * appended;
        listFunctions(listed, [{ scriptId: '7', url, functions: [{ functionName: '', ranges: [{ startOffset: 0, endOffset: length, count: 1 }] }, range('primes', 3, 4)] }]);
        const profile = buildProfile({
            cpu: {
                nodes: [{ id: 1, callFrame: frame('(root)', 0), children: [2] }, { id: 2, callFrame: { ...frame('handler', 5), url }, hitCount: 2, positionTicks: [{ line: 530, ticks: 1 }, { line: 3, ticks: 1 }], children: [] }],
                samples: [2],
                timeDeltas: [1000],
                startTime: 0,
                endTime: 1000,
            },
            heap: { head: { id: 1, callFrame: frame('(root)', 0), selfSize: 0, children: [] } },
            coverage: null,
            source: () => text,
            listed,
        }) as unknown as { lines: unknown };

        expect(profile.lines).toEqual([[0, 2, [[3, 1, true, ['primes', 3]], [530, 1, true, null]]]]);
    });

    it('takes no end from a list of breakpoints V8 has cut short', () => {
        const session = new Session();
        session.connect();
        const scripts: string[] = [];
        session.on('Debugger.scriptParsed', ({ params }) => scripts.push(params.scriptId));
        const { lastLine } = debuggerReaders(session);
        const lastOf = (statements: number): unknown => {
            (0, eval)(`(function () { let a = 0;\n${'a++;\n'.repeat(statements)}return a })`);
            return lastLine(scripts.at(-1), 0, 10) as unknown;
        };

        expect([lastOf(500), lastOf(1500)]).toEqual([502, null]);
        session.disconnect();
    });

    it('keeps what is known when V8 gives no source and no end', () => {
        const profile = built([[3, 2], [530, 1]], { refused: true });

        expect(profile.lines).toEqual([[0, 3, [[3, 2, true, null], [530, 1, false, null]]]]);
    });

    it('changes no figure', () => {
        const { lines, ...figures } = built([[3, 8], [6, 2]]);

        expect(lines).toHaveLength(1);
        expect(figures).toEqual({ time: 2_000_000, idle: 0, outside: [1_000_000, 0], functions: [['handler', '/app.js', 5, null]], nodes: [[-1, 0, 1_000_000, 0]] });
    });
});

describe('recording a program', () => {
    it.each(['app.mjs', 'app.cjs'])('covers %s from start to exit without a warning', (name) => {
        const result = run(app(name, `${WORK}spin(100); console.log('done')`));

        expect([result.status, result.stdout, result.stderr]).toEqual([0, 'done\n', '']);
        expect(rows(only(result.out))('spin')?.inclusive.estimatedTime).toBeGreaterThan(50e6);
    });

    it('gives the lines of a program recorded to its end, all inside a function that calls none', () => {
        const script = app('app.cjs', `${WORK}spin(200)`);
        const own = rows(only(run(script).out))('spin')?.own;

        expect(own?.samples).toBeGreaterThan(10);
        expect(own?.lines.map((line) => [line.line, line.outside])).toEqual(own?.lines.map(() => [1, false]));
    });

    it('calls no code of a long function inlined', () => {
        const script = app('app.cjs', `function long() { const end = Date.now() + 200; let n = 0;\n${'n++;\n'.repeat(1500)}while (Date.now() < end) for (let i = 0; i < 100000; i++) n = (n + i) | 0; return n }\nlong()`);
        const own = rows(only(run(script).out))('long')?.own;

        expect(own?.lines[0]).toMatchObject({ line: 1502, outside: false });
    });

    it('calls nothing inlined when a loader has added lines to the file on disk', () => {
        const added = app('added.cjs', `${WORK}spin(200)`);
        const script = app(
            'loader.cjs',
            `const Module = require('node:module'); const compile = Module.prototype._compile
            Module.prototype._compile = function (content, file) { return compile.call(this, '\\n'.repeat(20) + content, file) }
            require(${JSON.stringify(added)})`,
        );
        const own = rows(only(run(script).out))('spin')?.own;

        expect(own?.lines.map((line) => [line.line, line.outside])).toEqual([[21, false]]);
    });

    it.each([{}, { TURBOFIRE_TRACE: '0' }, { TURBOFIRE_TOKEN: '' }])('does nothing when not asked: %j', (extra) => {
        const result = run(app('app.cjs', `console.log(process.listenerCount('exit'))`), extra);

        expect([result.status, result.stdout, result.stderr]).toEqual([0, '0\n', '']);
        expect(() => statSync(result.out)).toThrow('ENOENT');
    });

    it.each([
        ['', 0],
        ['process.exit(7)', 7],
        ['process.exitCode = 7', 7],
        ["throw new Error('boom')", 1],
        ["Promise.reject(new Error('boom'))", 1],
        ['process.kill(99999999, 0)', 1],
    ])('keeps the exit code and output after %j', (ending, code) => {
        const script = app('app.cjs', `console.log('out'); ${ending}`);
        const bare = run(script, {});
        const traced = run(script);

        expect([traced.status, traced.stdout, traced.stderr]).toEqual([code, bare.stdout, bare.stderr]);
        only(traced.out);
    });

    it.each(['SIGINT', 'SIGTERM'] as const)('leaves a profile and still ends by %s', (signal) => {
        const result = run(app('app.cjs', `setTimeout(() => process.kill(process.pid, '${signal}'), 20); setInterval(() => {}, 1000)`));

        expect(result.signal).toBe(signal);
        only(result.out);
    });

    it('leaves a signal from outside to end the program', async () => {
        const script = app('app.cjs', `console.log('up'); setInterval(() => {}, 1000)`);
        const out = join(mkdtempSync(join(ROOT, 'out-')), 'profiles');
        const child = spawn(process.execPath, ['--import', AGENT, script], {
            env: environment(out, { TURBOFIRE_TRACE: '1' }),
        });
        child.stdout.once('data', () => {
            child.kill('SIGTERM');
        });
        const [, signal] = (await once(child, 'exit')) as [unknown, string];

        expect(signal).toBe('SIGTERM');
        only(out);
    });

    it.each([
        ["process.on('SIGINT', () => { console.log('handled'); process.exit(3) })", 3, null],
        ["process.once('SIGINT', () => { console.log('handled'); process.kill(process.pid, 'SIGINT') })", null, 'SIGINT'],
        [
            "const h = () => { console.log('handled'); if (process.listenerCount('SIGINT') === 1) { process.off('SIGINT', h); process.kill(process.pid, 'SIGINT') } }; process.on('SIGINT', h)",
            null,
            'SIGINT',
        ],
    ])('lets the handler of the program decide: %s', (handler, status, signal) => {
        const result = run(
            app('app.cjs', `${handler}; setTimeout(() => process.kill(process.pid, 'SIGINT'), 20); setTimeout(() => {}, 5000)`),
        );

        expect([result.stdout, result.status, result.signal]).toEqual(['handled\n', status, signal]);
        only(result.out);
    });

    it('says it cannot write and keeps the exit code', () => {
        const script = app('app.cjs', `console.log('out'); process.exitCode = 7`);
        const locked = mkdtempSync(join(ROOT, 'locked-'));
        chmodSync(locked, 0o500);
        const result = run(script, { TURBOFIRE_TRACE: '1', TURBOFIRE_OUTPUT_DIR: locked });

        expect([result.status, result.stdout]).toEqual([7, 'out\n']);
        expect(result.stderr).toBe('turbofire: cannot write the profile: EACCES\n');
        expect(files(locked)).toEqual([]);
    });

    it('says it cannot write when the program stops the sampling itself', () => {
        const script = app(
            'app.cjs',
            `const { Session } = require('node:inspector')
            const session = new Session(); session.connect()
            for (const method of ['enable', 'startSampling', 'stopSampling']) session.post('HeapProfiler.' + method)`,
        );
        const result = run(script);

        expect([result.status, result.stderr]).toEqual([0, expect.stringMatching(/^turbofire: cannot write the profile: .*\n$/)]);
    });

    it('keeps the folder chosen at the start', () => {
        const script = app('app.cjs', `process.chdir('/')`);
        const base = mkdtempSync(join(ROOT, 'cwd-'));
        const result = spawnSync(process.execPath, ['--import', AGENT, script], {
            cwd: base,
            env: environment('relative', { TURBOFIRE_TRACE: '1' }),
        });

        expect(result.status).toBe(0);
        only(join(base, 'relative'));
    });

    it('records the main thread only, and one profile per process', () => {
        const worker = app('worker.cjs', `require('node:worker_threads').parentPort.postMessage('from worker')`);
        const child = app('child.cjs', `process.exitCode = 0`);
        const script = app(
            'app.cjs',
            `const { Worker } = require('node:worker_threads')
            require('node:child_process').fork(${JSON.stringify(child)})
            new Worker(${JSON.stringify(worker)}).on('message', (m) => console.log(m))`,
        );
        const result = run(script);

        expect([result.status, result.stdout]).toEqual([0, 'from worker\n']);
        const labels = files(result.out).map((name) => read(join(result.out, name)).label);
        expect(labels.map((label) => label.split('/').at(-1)).toSorted()).toEqual(['app.cjs', 'child.cjs']);
    });

    it('keeps private data out, in a private file', () => {
        writeFileSync(join(ROOT, 'lib.mjs'), 'export function imported() {}');
        writeFileSync(join(ROOT, 'c#.cjs'), 'exports.sharp = function sharp() {}');
        const script = app(
            'app.mjs',
            `const { imported } = await import(${JSON.stringify(join(ROOT, 'lib.mjs'))} + '?token=query-secret#fragment-secret')
            imported()
            const { createRequire } = await import('node:module')
            createRequire(import.meta.url)(${JSON.stringify(join(ROOT, 'c#.cjs'))}).sharp()
            const data = await import('data:text/javascript,export function fromData() { return "data-secret" }')
            data.fromData(); eval('(function fromEval() {})()')
            eval('(function fromSourceUrl() {})()\\n//# sourceURL=/tmp/x.js?token=url-secret')
            const { runInThisContext } = await import('node:vm')
            runInThisContext('(function fromVm() {})()', { filename: '/a/b.js#vm-secret' })`,
        );
        const result = run(
            script,
            { TURBOFIRE_TRACE: '1', TURBOFIRE_COUNTS: '1', TURBOFIRE_TOKEN: TOKEN, TURBOFIRE_PORT: '0', SECRET: 'env-secret' },
            ['argument-secret'],
        );
        const found = files(result.out);
        const text = readFileSync(join(result.out, found[0] ?? ''), 'utf8');
        const row = rows(only(result.out));

        expect(text).not.toMatch(/secret/i);
        expect(row('imported')?.file).toBe(realpathSync(join(ROOT, 'lib.mjs')));
        expect(row('sharp')?.file).toBe(realpathSync(join(ROOT, 'c#.cjs')));
        expect([row('fromData')?.file, row('fromEval')?.file]).toEqual([null, null]);
        expect([row('fromSourceUrl')?.file, row('fromVm')?.file]).toEqual(['/tmp/x.js', '/a/b.js']);
        expect(statSync(result.out).mode & 0o777).toBe(0o700);
        expect(statSync(join(result.out, found[0] ?? '')).mode & 0o777).toBe(0o600);
    });

    it('labels inline code without its arguments', () => {
        const out = join(mkdtempSync(join(ROOT, 'out-')), 'profiles');
        spawnSync(process.execPath, ['--import', AGENT, '-e', '1', '/argument-secret'], {
            env: environment(out, { TURBOFIRE_TRACE: '1' }),
        });

        expect(only(out).label).toBe('node');
    });
});

describe('figures, against answers the agent did not compute', () => {
    const counted = `const seen = { plain: 0, fib: 0, method: 0, arrow: 0, left: 0, right: 0, later: 0 }
        function plain() { seen.plain++ }
        function fib(n) { seen.fib++; return n < 2 ? n : fib(n - 1) + fib(n - 2) }
        const box = { method() { seen.method++ } }
        const arrow = () => { seen.arrow++ }
        function left() { seen.left++ } function right() { seen.right++ }
        async function later() { await 1; await 2 }
        function* stream() { yield 1; yield 2 }
        function/*c*/* commented() { yield 1; yield 2 }
        function            * spaced() { yield 1; yield 2 }
        for (let i = 0; i < 1234; i++) { plain(); box.method(); arrow(); left(); if (i % 2) right() }
        fib(20); later(); [...stream()]; [...commented()]; [...spaced()]
        console.log(JSON.stringify(seen))`;

    it.each(['app.mjs', 'app.cjs'])('counts the calls of %s as the program does', (name) => {
        const result = run(app(name, counted), { TURBOFIRE_TRACE: '1', TURBOFIRE_COUNTS: '1' });
        const expected = JSON.parse(result.stdout) as Record<string, number>;
        const row = rows(only(result.out));
        delete expected['later'];

        for (const [fn, calls] of Object.entries(expected)) expect([fn, row(fn)?.calls]).toEqual([fn, calls]);
        for (const fn of ['later', 'stream', 'commented', 'spaced']) expect([fn, row(fn)?.calls ?? null]).toEqual([fn, null]);
        expect(analyze(only(result.out)).functions.filter((entry) => entry.name.startsWith('module ') && entry.calls !== null)).toEqual([]);
    });

    it('leaves every count absent unless asked', () => {
        const profile = only(run(app('app.cjs', counted)).out);

        expect(profile.counts).toBe(false);
        expect(profile.functions.filter((entry) => entry.calls !== null)).toEqual([]);
    });

    it('charges time to the function that computes, within 10% of its own clock, and waiting to nobody', () => {
        const script = app(
            'app.mjs',
            `function burn() { const from = Date.now(); let n = 0; while (Date.now() - from < 800) for (let i = 0; i < 100000; i++) n = (n + i) | 0; console.log(Date.now() - from) }
            const pause = (ms) => new Promise((done) => setTimeout(done, ms))
            async function waiter() { await pause(500); afterWait() }
            function afterWait() { const end = Date.now() + 100; let n = 0; while (Date.now() < end) for (let i = 0; i < 100000; i++) n = (n + i) | 0 }
            burn(); await waiter()`,
        );
        const recordings = Array.from({ length: 5 }, () => {
            const result = run(script);
            const profile = only(result.out);
            const row = rows(profile);
            const burnt = Number(result.stdout) * 1e6;
            return {
                burnError: Math.abs((row('burn')?.inclusive.estimatedTime ?? 0) - burnt) / burnt,
                waiter: row('waiter')?.inclusive.estimatedTime ?? 0,
                waiterSelf: row('waiter')?.self.estimatedTime ?? 0,
                afterWait: row('afterWait')?.inclusive.estimatedTime ?? 0,
                idle: profile.estimatedIdle ?? 0,
            };
        });
        const of = (figure: keyof (typeof recordings)[number]) => median(recordings.map((each) => each[figure]));

        expect(of('burnError')).toBeLessThan(0.1);
        expect(of('waiter')).toBeLessThan(150e6);
        expect(of('waiterSelf')).toBeLessThan(50e6);
        expect(of('afterWait')).toBeGreaterThan(80e6);
        expect(of('idle')).toBeGreaterThan(400e6);
    }, TIMEOUT);

    it('leaves the call counts of the program own coverage alone when traced', () => {
        const coverage = mkdtempSync(join(ROOT, 'coverage-'));
        const script = app('app.cjs', 'function hit() {} for (let i = 0; i < 1000; i++) hit()');
        run(script, { TURBOFIRE_TRACE: '1', NODE_V8_COVERAGE: coverage });

        expect(calls(coverage, 'app.cjs', 'hit')).toBe(1000);
    });

    it('estimates the bytes allocated, freed ones included, within 15%', () => {
        const script = app(
            'app.cjs',
            `let last; function allocate() { for (let i = 0; i < 700000; i++) last = new Array(100).fill(1) }
            allocate()`,
        );
        const elements = 100 * 8;
        const headers = 16 + 32;
        const total = 700_000 * (elements + headers);
        const found = rows(only(run(script).out))('allocate')?.inclusive.estimatedMemory ?? 0;

        expect(total).toBeGreaterThan(500e6);
        expect(Math.abs(found - total) / total).toBeLessThan(0.15);
    }, 120_000);
});

async function server(extra: Record<string, string> = {}) {
    const script = app(
        'server.cjs',
        `function hit() {}
        function fib(n) { return n < 2 ? n : fib(n - 1) + fib(n - 2) }
        function primes(limit) { let found = 0; for (let n = 2; n < limit; n++) { let prime = true; for (let d = 2; d * d <= n; d++) if (n % d === 0) { prime = false; break } if (prime) found++ } return found }
        const fresh = () => new Function('function add(a, b) { return (a + b) | 0 } function batch(n) { for (let i = 0; i < 1000; i++) n = add(n, i); return n } let n = 0; for (let i = 0; i < 1e4; i++) n = batch(n); return n')
        require('node:http').createServer((request, response) => {
            if (request.url === '/fresh') { const run = fresh(); const from = performance.now(); run(); return response.end(String(performance.now() - from)) }
            if (request.url === '/primes') return response.end(String(primes(60000)))
            if (request.url === '/handle') { let total = 0; for (let i = 0; i < 2e6; i++) total = (total + i) | 0; return response.end(String(total + primes(20000))) }
            if (request.url === '/exit') return response.end('bye', () => process.exit())
            if (request.url === '/fib') { const from = performance.now(); fib(27); return response.end(String(performance.now() - from)) }
            for (let i = 0; i < 1000; i++) hit()
            const end = performance.now() + Number(request.url.slice(1)); while (performance.now() < end);
            response.end('ok')
        }).listen(0, '127.0.0.1', function () { console.log(this.address().port) })`,
    );
    const out = join(mkdtempSync(join(ROOT, 'out-')), 'profiles');
    const child = spawn(process.execPath, ['--import', AGENT, script], {
        env: environment(out, { TURBOFIRE_TOKEN: TOKEN, TURBOFIRE_PORT: '0', ...extra }),
    });
    let stderr = '';
    let stdout = '';
    const ready = new Promise<void>((done) => {
        const check = (): void => {
            if (/listening on \S+\n/.test(stderr) && stdout.includes('\n')) done();
        };
        child.stderr.on('data', (chunk) => {
            stderr += String(chunk);
            check();
        });
        child.stdout.on('data', (chunk) => {
            stdout += String(chunk);
            check();
        });
    });
    await ready;
    const control = /listening on (\S+)/.exec(stderr)?.[1] ?? '';
    const ask = async (path: string, token: string | null = TOKEN, method = 'POST') => {
        const response = await fetch(control + path, { method, headers: token === null ? {} : { 'X-Turbofire': token } });
        return [response.status, (await response.text()).trim()] as const;
    };
    const get = (path: string) => fetch(`http://127.0.0.1:${stdout.trim()}${path}`).then((response) => response.text());
    const call = (ms = 0) => get(`/${ms}`);
    const timeFib = async () => {
        const times = [];
        for (let i = 0; i < 5; i++) times.push(Number(await (await fetch(`http://127.0.0.1:${stdout.trim()}/fib`)).text()));
        return Math.min(...times);
    };
    return { child, control, ask, call, get, timeFib, out };
}

describe('recording a server', () => {
    it('starts and stops on demand, several times, with the token only', async () => {
        const { child, control, ask, call, out } = await server({ TURBOFIRE_COUNTS: '1' });
        try {
            expect(control).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
            for (const wrong of [null, '', 'x', `${TOKEN.slice(0, -1)}x`, `${TOKEN}x`]) {
                expect(await ask('/start', wrong)).toEqual([403, 'Forbidden.']);
            }
            expect(await ask('/stop')).toEqual([409, 'No recording is running.']);
            expect(await ask('/other')).toEqual([404, 'Not found.']);
            expect(await ask('/start', TOKEN, 'GET')).toEqual([405, 'Use POST.']);
            await call();
            expect(files(out)).toEqual([]);

            for (const requests of [2, 3]) {
                expect((await ask('/start'))[0]).toBe(200);
                expect((await ask('/start'))[0]).toBe(409);
                for (let i = 0; i < requests; i++) await call(20);
                const [status, path] = await ask('/stop');
                const profile = read(path);

                expect(status).toBe(200);
                expect(rows(profile)('hit')?.calls).toBe(requests * 1000);
                expect(profile.functions.filter((entry) => entry.file?.includes('packages/node/src'))).toEqual([]);
                expect(readFileSync(path, 'utf8')).not.toContain(TOKEN);
            }
        } finally {
            child.kill('SIGKILL');
        }
    }, TIMEOUT);

    it('gives the program its speed back after a recording with counts', async () => {
        const { child, ask, timeFib } = await server({ TURBOFIRE_COUNTS: '1' });
        try {
            const ratios = [];
            for (let round = 0; round < 5; round++) {
                await ask('/start');
                const during = await timeFib();
                await ask('/stop');
                ratios.push((await timeFib()) / during);
            }

            expect(median(ratios)).toBeLessThan(0.65);
        } finally {
            child.kill('SIGKILL');
        }
    }, TIMEOUT);

    it('switches coverage once more when a recording without counts leaves the program running', () => {
        vi.stubEnv('NODE_V8_COVERAGE', '');
        const real = Reflect.get(Session.prototype, 'post') as (...args: unknown[]) => void;
        const posted: string[] = [];
        let refused = '';
        const spy = vi.spyOn(Session.prototype, 'post').mockImplementation(function (this: Session, ...args: unknown[]) {
            const method = String(args[0]);
            posted.push(method);
            if (method !== refused) real.apply(this, args);
            else (args.at(-1) as (error: Error) => void)(new Error('refused'));
        });
        const switchesAfter = (method: string) => posted.slice(posted.lastIndexOf(method) + 1).filter((name) => name.endsWith('PreciseCoverage'));
        const once = ['Profiler.startPreciseCoverage', 'Profiler.stopPreciseCoverage'];
        const record = (outputDir: string, ending: boolean) => {
            const recorder = createRecorder({ outputDir, counts: false, label: 'switch' });
            recorder.start(false);
            recorder.stop(ending);
        };
        try {
            record(mkdtempSync(join(ROOT, 'out-')), false);
            expect(switchesAfter('HeapProfiler.stopSampling')).toEqual(once);

            expect(() => {
                record(app('file', ''), false);
            }).toThrow();
            expect(switchesAfter('HeapProfiler.stopSampling')).toEqual(once);

            record(mkdtempSync(join(ROOT, 'out-')), true);
            expect(switchesAfter('HeapProfiler.stopSampling')).toEqual([]);

            refused = 'Profiler.start';
            expect(() => {
                record(ROOT, false);
            }).toThrow('refused');
            expect(switchesAfter('Profiler.start')).toEqual(once);
        } finally {
            spy.mockRestore();
            vi.unstubAllEnvs();
        }
    });

    it('charges a function that was hot before the recording with its own time', async () => {
        const { child, ask, get } = await server();
        try {
            const ratios = [];
            for (let recording = 0; recording < 3; recording++) {
                for (let i = 0; i < 5; i++) await get('/primes');
                await ask('/start');
                for (let i = 0; i < 250; i++) {
                    await get('/primes');
                    await get('/fib');
                }
                const [, path] = await ask('/stop');
                const profile = read(path);
                const found = rows(profile)('primes');
                const callers = analyze(profile).functions.filter((row) => !['primes', 'fib'].includes(row.name) && row.file?.endsWith('server.cjs'));

                expect(found?.self.estimatedTime).toBeGreaterThan(20e6);
                ratios.push(callers.reduce((total, row) => total + row.self.estimatedTime, 0) / (found?.self.estimatedTime ?? 0));
            }

            expect(median(ratios)).toBeLessThan(0.5);
        } finally {
            child.kill('SIGKILL');
        }
    }, TIMEOUT);

    it('gives the lines of a handler and names the hot function on its own lines outside it', async () => {
        const { child, ask, get } = await server();
        try {
            for (let i = 0; i < 300; i++) await get('/handle');
            for (let recording = 0; recording < 2; recording++) {
                await ask('/start');
                for (let i = 0; i < 100; i++) await get('/handle');
                const [, path] = await ask('/stop');
                const profile = read(path);
                const handlers = analyze(profile).functions.filter((row) => row.file?.endsWith('server.cjs') && row.line > 4 && row.own !== null);
                const onPrimes = handlers.flatMap((row) => row.own?.lines ?? []).filter((line) => line.outside && line.line === 3);

                expect(handlers.length).toBeGreaterThan(0);
                expect(onPrimes.length).toBeGreaterThan(0);
                expect(onPrimes.map((line) => line.possible)).toEqual(onPrimes.map(() => ({ name: 'primes', line: 3 })));
            }
        } finally {
            child.kill('SIGKILL');
        }
    }, TIMEOUT);

    it('runs the program optimised during a recording without counts', async () => {
        const { child, ask, timeFib } = await server();
        try {
            const ratios = [];
            for (let round = 0; round < 5; round++) {
                const before = await timeFib();
                await ask('/start');
                ratios.push(before / await timeFib());
                await ask('/stop');
            }

            expect(median(ratios)).toBeGreaterThan(0.65);
        } finally {
            child.kill('SIGKILL');
        }
    }, TIMEOUT);

    it('keeps small functions inlined during and after a recording without counts', async () => {
        const { child, ask, get } = await server();
        const time = async () => {
            const times = [];
            for (let i = 0; i < 5; i++) times.push(Number(await get('/fresh')));
            return Math.min(...times);
        };
        try {
            const before = await time();
            const ratios = [];
            for (let round = 0; round < 5; round++) {
                await ask('/start');
                const during = await time();
                await ask('/stop');
                ratios.push(before / Math.max(during, await time()));
            }

            expect(Math.max(...ratios)).toBeGreaterThan(0.3);
        } finally {
            child.kill('SIGKILL');
        }
    }, TIMEOUT);

    it('leaves the call counts of the program own coverage alone', async () => {
        const coverage = mkdtempSync(join(ROOT, 'coverage-'));
        const { child, ask, call, get, out } = await server({ NODE_V8_COVERAGE: coverage });
        await call();
        await ask('/start');
        await call(100);
        await ask('/stop');
        await call();
        const exited = once(child, 'exit');
        await get('/exit');
        await exited;

        expect(calls(coverage, 'server.cjs', 'hit')).toBe(3000);
        expect(only(out).lines).toEqual(expect.arrayContaining([expect.anything()]));
    }, TIMEOUT);

    it('answers 500 when it cannot write, and records again', async () => {
        const locked = mkdtempSync(join(ROOT, 'locked-'));
        chmodSync(locked, 0o500);
        const { child, ask, call } = await server({ TURBOFIRE_OUTPUT_DIR: locked });
        try {
            await ask('/start');
            expect(await ask('/stop')).toEqual([500, 'Turbofire cannot write the profile.']);
            await call();
            expect((await ask('/start'))[0]).toBe(200);
        } finally {
            child.kill('SIGKILL');
        }
    }, TIMEOUT);

    it('keeps a recording still running when the server is stopped by a signal', async () => {
        const { child, ask, out } = await server();
        await ask('/start');
        child.kill('SIGTERM');
        const [, signal] = (await once(child, 'exit')) as [unknown, string];

        expect(signal).toBe('SIGTERM');
        only(out);
    }, TIMEOUT);

    it('leaves a program running when the port is taken or invalid, and does not keep it alive', async () => {
        const taken = createServer().listen(0, '127.0.0.1');
        await new Promise((done) => taken.once('listening', () => {
            done(undefined);
        }));
        const address = taken.address();
        const port = typeof address === 'object' ? String(address?.port) : '';
        const script = app('app.cjs', `setTimeout(() => console.log('ran'), 200)`);
        const env = { TURBOFIRE_TOKEN: TOKEN };

        for (const value of [port, 'nope', '70000']) {
            const result = run(script, { ...env, TURBOFIRE_PORT: value });
            expect([result.status, result.stdout, result.stderr]).toEqual([0, 'ran\n', expect.stringMatching(/^turbofire: .*\n$/)]);
        }
        expect(run(script, { ...env, TURBOFIRE_PORT: '0' }).status).toBe(0);
        taken.close();
    }, TIMEOUT);
});
