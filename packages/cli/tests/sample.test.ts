import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { NODE_PROFILE } from '../../profile/tests/node-profile.ts';
import { PHP_SAMPLE_PROFILE } from '../../profile/tests/php-profile.ts';
import { writeSample, type SampleEntry, type SampleNode } from './profiles.ts';
import { turbofire } from './turbofire.ts';

const folder = mkdtempSync(join(tmpdir(), 'turbofire-sample-'));
afterAll(() => {
    rmSync(folder, { recursive: true, force: true });
});

const profile = (functions: SampleEntry[], nodes: SampleNode[], header?: object): string => writeSample(folder, functions, nodes, header);

function run(args: string[]): string {
    const { stdout, stderr, status } = turbofire(['report', ...args]);
    expect(stderr).toBe('');
    expect(status).toBe(0);
    return stdout;
}

const json = (path: string): Record<string, never> => JSON.parse(run([path, '--json'])) as Record<string, never>;

const KNOWN: [SampleEntry[], SampleNode[], object] = [
    [
        ['(garbage collector)', null, 0, null],
        ['run', 'node:internal/loader', 5, null],
        ['main', '/app/run.js', 1, null],
        ['fib', '/app/run.js', 2, 9],
        ['never', '/app/run.js', 9, 4],
        ['(garbage collector)', '/app/run.js', 7, 1],
    ],
    [
        [-1, 0, 500, 0],
        [-1, 1, 0, 0],
        [1, 2, 1000, 1024],
        [2, 3, 3000, 2048],
        [3, 3, 2000, 0],
        [-1, 5, 100, 0],
    ],
    { counts: true, idle: 9000, outside: [400, 512] },
];

describe('report on a sampled profile', () => {
    it('gives the figures known by hand', () => {
        const facts = json(profile(...KNOWN));
        expect(facts).toMatchObject({
            mode: 'sample',
            estimatedTimeNs: 16_000,
            estimatedFunctionTimeNs: 6100,
            estimatedGarbageCollectionTimeNs: 500,
            estimatedOutsideTimeNs: 400,
            estimatedIdleTimeNs: 9000,
            estimatedMemoryBytes: 3584,
            estimatedOutsideMemoryBytes: 512,
            timeIntervalNs: 1_000_000,
            memoryIntervalBytes: 32_768,
            functionCount: 5,
            uncountedFunctionCount: 2,
            leftOutOfInclusiveTimeCount: 1,
            warnings: [expect.stringContaining('inflated')],
        });
        expect(facts['rankings']).toMatchObject({
            selfTime: [
                { name: 'fib', estimatedSelfTimeNs: 5000, calls: 9, mainCaller: { name: 'main', estimatedInclusiveTimeNs: 5000 } },
                { name: 'main', calls: null, mainCaller: { name: 'run' } },
                { name: '(garbage collector)', file: '/app/run.js' },
            ],
            inclusiveTime: [{ name: 'main', estimatedInclusiveTimeNs: 6000 }, { name: 'fib' }, { name: '(garbage collector)' }],
            memory: [{ name: 'fib', estimatedSelfMemoryBytes: 2048 }, { name: 'main' }],
            calls: [{ name: 'fib', calls: 9 }, { name: 'never', calls: 4, mainCaller: null }, { name: '(garbage collector)' }],
        });
    });

    it('marks estimates in Markdown, and never shows an absent count as zero', () => {
        const stdout = run([profile(...KNOWN), '--limit', '2']);
        expect(stdout).toContain(
            'Recording length ~16 µs: ~6.1 µs in functions, ~500 ns of garbage collection, ~400 ns outside any function, ~9 µs idle.',
        );
        expect(stdout).toContain('~3.5 KB, ~512 B of it outside any function.');
        expect(stdout).toContain('every 1 ms, and a memory sample every 32 KB');
        expect(stdout).toContain('2 of 5 functions have no count.');
        expect(stdout).toContain('2 of 5 functions.');
        expect(stdout).toContain('| `main` | not counted | ~1 µs | ~6 µs | ~1 KB | `/app/run.js:1` | `run` ~6 µs |');
        expect(stdout).toContain('| `never` | 4 | ~0 ns | ~0 ns | ~0 B | `/app/run.js:9` |  |');
    });

    it('has no calls ranking without counts', () => {
        const path = profile([['main', '/app/run.js', 1, null]], [[-1, 0, 5, 0]]);
        expect(json(path)).toMatchObject({ rankings: { calls: null }, warnings: [], uncountedFunctionCount: null });
        const stdout = run([path]);
        expect(stdout).toContain('set TURBOFIRE_COUNTS=1');
        expect(stdout).toContain('| `main` | not counted |');
        expect(stdout).toContain('(outside any function) ~5 ns');
        expect(stdout).not.toContain('Most called');
        expect(stdout).not.toContain('Warning');
    });

    it('reads a real profile', () => {
        const stdout = run([profile([], [], JSON.parse(NODE_PROFILE) as object)]);
        expect(stdout).toContain('## Hottest by inclusive time');
        expect(stdout).toContain('`fib`');
        expect(stdout).not.toContain('| `(garbage collector)`');
    });

    it('says that PHP measures neither memory nor calls when it samples, and never shows 0 for them', () => {
        const sampled = { ...(JSON.parse(PHP_SAMPLE_PROFILE) as object), droppedSamples: 3 };
        const path = profile([], [], sampled);
        const stdout = run([path]);
        expect(stdout).toContain('Recording length ~12.4 ms: ~10.7 ms in functions, ~1.65 ms outside any function.');
        expect(stdout).toContain('memory is not measured');
        expect(stdout).toContain('record a trace instead of a sample');
        expect(stdout).toContain('| `md5` | not counted | ~5.43 ms | ~5.43 ms | not measured |');
        expect(stdout).toContain('Warning: 3 samples did not fit');
        expect(stdout).not.toMatch(/garbage|idle|JavaScript|0 B|By memory|TURBOFIRE_COUNTS/);
        expect(json(path)).toMatchObject({ estimatedMemoryBytes: null, estimatedIdleTimeNs: null, rankings: { memory: null, calls: null } });
    });

    it.each([[[]], [[['(garbage collector)', null, 0, null]]]] as [SampleEntry[]][])('prints no table without a function: %j', (functions) => {
        const stdout = run([profile(functions, functions.map((_, index): SampleNode => [-1, index, 5, 0]))]);
        expect(stdout).toContain('No sample landed in a function.');
        expect(stdout).toContain('0 functions.');
        expect(stdout).not.toContain('|');
    });

    const INLINED: [SampleEntry[], SampleNode[], object] = [
        [['handler', '/app/server.js', 5, null], ['primes', '/app/server.js', 1, null]],
        [[-1, 0, 100, 0], [0, 1, 10, 0]],
        { lines: [[0, 10, [[3, 6, true, ['primes', 3]], [7, 3, false, null], [530, 1, true, null]]]] },
    ];

    it('gives the lines of the self time, and says which are in inlined code', () => {
        const path = profile(...INLINED);
        const [handler, primes] = (json(path)['rankings'] as unknown as { selfTime: Record<string, unknown>[] }).selfTime;
        const stdout = run([path]);

        expect(handler?.['lines']).toEqual([
            { line: 3, estimatedSelfTimeShare: 0.6, outsideFunction: true, possibleFunction: { name: 'primes', line: 3 } },
            { line: 7, estimatedSelfTimeShare: 0.3, outsideFunction: false, possibleFunction: null },
            { line: 530, estimatedSelfTimeShare: 0.1, outsideFunction: true, possibleFunction: null },
        ]);
        expect(primes).not.toHaveProperty('lines');
        expect(stdout).toContain('Lines of the self time of `handler` (row 1 of the table above), with their estimated share of it:');
        expect(stdout).toContain('| 3 | ~60% | outside the function: this time is in code V8 inlined into it, possibly `primes` (declared on line 3) |');
        expect(stdout).toContain('| 7 | ~30% |  |');
        expect(stdout).toContain('| 530 | ~10% | outside the function: this time is in code V8 inlined into it |');
        expect(stdout).not.toContain('Lines of the self time of `primes`');
    });

    it('mentions no inlining when every line is inside its function', () => {
        const stdout = run([profile(INLINED[0], INLINED[1], { lines: [[0, 4, [[7, 3, false, null], [8, 1, false, null]]]] })]);

        expect(stdout).toContain('| Line | Share |\n');
        expect(stdout).not.toMatch(/inlined/i);
    });

    it('says nothing about lines for a profile without them', () => {
        expect(run([profile([], [], JSON.parse(NODE_PROFILE) as object)])).not.toMatch(/Lines of|inlined/);
    });

    it('keeps the order stable on ties, whatever the order in the file', () => {
        const entry = (name: string): SampleEntry => [name, '/app/run.js', 1, null];
        const nodes: SampleNode[] = [
            [-1, 0, 1, 1],
            [-1, 1, 1, 1],
            [0, 2, 1, 1],
            [1, 2, 1, 1],
        ];
        const first = json(profile([entry('a'), entry('b'), entry('c')], nodes));
        const second = json(profile([entry('b'), entry('a'), entry('c')], nodes));
        expect(second['rankings']).toEqual(first['rankings']);
        expect(first['rankings']).toMatchObject({ selfTime: [{ name: 'c', mainCaller: { name: 'a' } }, { name: 'a' }, { name: 'b' }] });
    });

    it('keeps hostile names as plain text in their cells', () => {
        const name = 'a|b`<x>[y](z)*\\\n# h\u001b\u007f\u009b\u202e\u2028\0\\';
        const lines = [[0, 1, [[1, 1, true, [name, 1]]]]];
        const path = profile([[name, `/app/${name}`, 3, 1]], [[-1, 0, 5, 1]], { label: name, counts: true, lines });
        for (const args of [[], ['--json']]) {
            expect(run([path, ...args]).replaceAll('\n', '')).not.toMatch(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u);
        }
        const rows = run([path])
            .split('\n')
            .filter((line) => line.startsWith('|'));
        expect(rows).toHaveLength(15);
        const widths = rows.map((line) => line.match(/(?<!\\)\|/g)?.length);
        expect([widths.filter((width) => width === 8).length, widths.filter((width) => width === 4).length]).toEqual([12, 3]);
        expect(run([path])).toContain('\n\n``a|b`<x>');
    });

    it.each(['x', '\u{1F600}', '<', '"', '\\', '|', '\u0001', '`'])('stays under 64 KB with long %j texts', (character) => {
        const long = (index: number): string => `${character.repeat(5000)}${index}`;
        const functions = Array.from({ length: 60 }, (_, index): SampleEntry => [long(index), long(index), 123456, 200_000 + index]);
        const nodes = functions.map((_, index): SampleNode => [index - 1, index, 1000 + ((index * 13) % 60), 60 - index]);
        const lines = functions.map((_, index) => [index, 5, [1, 2, 3, 4, 5].map((at) => [at, 1, true, [long(at), at]])]);
        const path = profile(functions, nodes, { label: long(0), runtime: long(1), runtimeVersion: long(2), counts: true, lines });
        for (const args of [[], ['--json']]) {
            const stdout = run([path, ...args]);
            expect(Buffer.byteLength(stdout)).toBeLessThan(64 * 1024);
            expect(stdout).toContain('…');
        }
    });
});
