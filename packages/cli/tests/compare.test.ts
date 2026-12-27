import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { writeProfile, type Entry, type Node } from './profiles.ts';
import { turbofire } from './turbofire.ts';

const folder = mkdtempSync(join(tmpdir(), 'turbofire-compare-'));
afterAll(() => {
    rmSync(folder, { recursive: true, force: true });
});

const profile = (functions: Entry[], nodes: Node[], header?: object): string => writeProfile(folder, functions, nodes, header);

interface Change {
    before: number | null;
    after: number | null;
    difference: number;
    possibleNoise?: boolean;
}

interface Line {
    name: string;
    file: string | null;
    status: string;
    selfTimeNs: Change;
    caller: { name: string | null; status: string; calls: Change } | null;
    callsFromItself: Change | null;
}

interface Facts {
    notes: string[];
    warnings: string[];
    newFunctions: number;
    goneFunctions: number;
    rankings: Record<'selfTime' | 'inclusiveTime' | 'memory' | 'calls', { differing: number; leftOutAsNoise: number; lines: Line[] }>;
}

function json(args: string[]): Facts {
    const { stdout, stderr, status } = turbofire(['report', '--compare', ...args, '--json']);
    expect(stderr).toBe('');
    expect(status).toBe(0);
    return JSON.parse(stdout) as Facts;
}

const FILE = '/app/run.php';

const before = (): string =>
    profile(
        [
            ['main', FILE, 1],
            ['{closure:render():3}', FILE, 3],
            ['{closure:{closure:render():3}:4}', FILE, 4],
            ['old', FILE, 20],
            ['str_repeat', null, 0],
            ['fib', FILE, 30],
        ],
        [
            [-1, 0, 1, 10_000, 100, 100],
            [0, 1, 2, 4000, 0, 0],
            [1, 2, 2, 1000, 0, 0],
            [0, 3, 1, 500, -40, 60],
            [0, 4, 3, 300, 0, 0],
            [0, 5, 1, 2000, 0, 0],
            [5, 5, 4, 3000, 0, 0],
        ],
    );

const after = (): string =>
    profile(
        [
            ['main', FILE, 1],
            ['{closure:render():5}', FILE, 5],
            ['{closure:{closure:render():5}:6}', FILE, 6],
            ['{closure:render():7}', FILE, 7],
            ['young', FILE, 25],
            ['str_repeat', null, 0],
            ['fib', FILE, 32],
        ],
        [
            [-1, 0, 1, 10_000, 100, 100],
            [0, 1, 2, 4000, 0, 0],
            [1, 2, 2, 1000, 0, 0],
            [0, 3, 3, 6000, 0, 0],
            [3, 3, 1, 1000, 0, 0],
            [0, 4, 1, 100, 0, 0],
            [5, 5, 9, 900, 0, 0],
            [0, 6, 1, 2000, 0, 0],
            [7, 6, 6, 3000, 0, 0],
        ],
    );

describe('report --compare', () => {
    it('matches moved, grouped and nested closures, and gives the figures known by hand', () => {
        const facts = json([before(), after()]);
        expect(facts).toMatchObject({
            timeNs: { before: 20_800, after: 28_000, difference: 7200 },
            calls: { before: 14, after: 26, difference: 12 },
            functionCount: { before: 6, after: 6, difference: 0 },
            newFunctions: 1,
            goneFunctions: 1,
            warnings: [],
        });
        expect(facts.notes[0]).toBe('Neither profile dropped calls, so call count differences are exact.');
        expect(facts.rankings.calls.differing).toBe(5);
        expect(facts.rankings.calls.lines).toMatchObject([
            {
                name: 'str_repeat',
                file: null,
                status: 'both',
                calls: { before: 3, after: 9, difference: 6 },
                caller: { name: 'young', status: 'new', calls: { before: null, after: 9, difference: 9 } },
                callsFromItself: null,
            },
            {
                name: '{closure:render()}',
                line: 5,
                lineBefore: 3,
                lineAfter: 5,
                groupedBefore: 1,
                groupedAfter: 2,
                calls: { before: 2, after: 6, difference: 4 },
                selfTimeNs: { before: 4000, after: 11_000, difference: 7000, possibleNoise: false },
                inclusiveTimeNs: { before: 5000, after: 12_000, difference: 7000 },
                timePerCallNs: { before: 2500, after: 2000, difference: -500 },
                caller: { name: 'main', calls: { before: 2, after: 5, difference: 3 } },
                callsFromItself: { before: 0, after: 1, difference: 1 },
            },
            {
                name: 'fib',
                calls: { difference: 2 },
                caller: { name: 'main', calls: { before: 1, after: 1 } },
                callsFromItself: { before: 4, after: 6, difference: 2 },
            },
            { name: 'young', status: 'new', lineBefore: null, calls: { before: null, after: 1, difference: 1 } },
            {
                name: 'old',
                status: 'gone',
                line: 20,
                lineAfter: null,
                calls: { before: 1, after: null, difference: -1 },
                selfNetMemoryBytes: { before: -40, after: null, difference: 40 },
                selfPeakGrowthBytes: { before: 60, after: null, difference: -60 },
                caller: { name: 'main', status: 'gone', calls: { before: 1, after: null, difference: -1 } },
            },
        ]);
        expect(facts.rankings.memory).toMatchObject({ differing: 1, lines: [{ name: 'old' }] });
        expect(facts.rankings.selfTime.lines.map((line) => line.name)).not.toContain('{closure:{closure:render()}}');
    });

    it('prints the same facts as Markdown, with the options anywhere', () => {
        const paths = [before(), after()] as const;
        const { stdout, status } = turbofire(['report', paths[0], '--limit', '2', '--compare', paths[1]]);
        expect(status).toBe(0);
        expect(stdout).toContain('- Before: `/app/run.php`, `php` `8.6.1`, 1970-01-01T00:00:00.000Z');
        expect(stdout).toContain('| Total time | 20.8 µs | 28 µs | +7.2 µs |');
        expect(stdout).toContain('| Peak memory | 2 KB | 2 KB | 0 B |');
        expect(stdout).toContain('| Total calls | 14 | 26 | +12 |');
        expect(stdout).toContain('New functions: 1. Gone functions: 1.');
        expect(stdout).toContain('2 of 5 functions that differ are shown.');
        expect(stdout).toContain(
            '| `{closure:render()}` (groups 1 → 2 functions) | 2 → 6 (+4) | 4 µs → 11 µs (+7 µs) | 5 µs → 12 µs (+7 µs) | 2.5 µs → 2 µs (-500 ns) | 0 B → 0 B (0 B) | 0 B → 0 B (0 B) | `/app/run.php:5` | `main`: calls 2 → 5 (+3), inclusive 5 µs → 12 µs (+7 µs); itself: calls 0 → 1 (+1) |',
        );
        expect(stdout).not.toMatch(/%|Infinity|NaN|regression/);
        const gone = turbofire(['report', '--compare', ...paths]).stdout;
        expect(gone).toContain('| `old` (gone) | 1 →  (-1) | 500 ns →  (-500 ns) |');
        expect(gone).toContain('`main` (gone caller): calls 1 →  (-1)');
        expect(gone).toContain(' → 100 ns (+100 ns, noise?) |');
        expect(gone).toContain('1 left out: their difference is small and may be noise.');
    });

    it.each([
        ['a quarter of the smaller value', 1000, 1250, 2000, 2000, false],
        ['under a quarter of the smaller value', 1000, 1249, 2000, 2000, true],
        ['the same, decreasing', 1249, 1000, 2000, 2000, true],
        ['a hundredth of the larger total', 0, 1000, 100_000, 100_000, false],
        ['under a hundredth of the larger total', 0, 999, 100_000, 100_000, true],
        ['under a hundredth of the larger total, over one of the smaller', 0, 500, 1000, 100_000, true],
    ])('marks noise: %s', (_, first, second, firstTotal, secondTotal, noise) => {
        const path = (time: number, total: number): string =>
            profile(
                [['f', null, 0]],
                time === 0 ? [] : [[-1, 0, 1, time, 0, 0]],
                { time: total, outside: [total - time, 0, 0] },
            );
        const { selfTime, inclusiveTime, calls } = json([path(first, firstTotal), path(second, secondTotal)]).rankings;
        for (const ranking of [selfTime, inclusiveTime]) {
            expect(ranking).toMatchObject({ differing: 1, leftOutAsNoise: noise ? 1 : 0 });
            expect(ranking.lines).toHaveLength(noise ? 0 : 1);
        }
        for (const line of calls.lines) expect(line.selfTimeNs.possibleNoise).toBe(noise);
    });

    it('ranks by the size of the difference, decreases with increases', () => {
        const path = (down: number, up: number): string =>
            profile(
                [
                    ['down', FILE, 1],
                    ['up', FILE, 2],
                ],
                [
                    [-1, 0, down, down * 1000, 0, down * 100],
                    [-1, 1, up, up * 1000, 0, up * 100],
                ],
            );
        for (const ranking of Object.values(json([path(10, 1), path(1, 3)]).rankings)) {
            expect(ranking.lines.map((line) => line.name)).toEqual(['down', 'up']);
        }
    });

    it('gives the main caller when no count changed', () => {
        const path = (time: number): string =>
            profile(
                [
                    ['a', FILE, 1],
                    ['b', FILE, 2],
                    ['f', FILE, 3],
                ],
                [
                    [-1, 0, 1, 10, 0, 0],
                    [-1, 1, 1, 10, 0, 0],
                    [0, 2, 1, time, 0, 0],
                    [1, 2, 3, 100, 0, 0],
                ],
            );
        expect(json([path(1000), path(5000)]).rankings.selfTime.lines[0]).toMatchObject({
            name: 'f',
            caller: { name: 'b', calls: { before: 3, after: 3, difference: 0 } },
        });
    });

    it('shows 10 functions of a ranking by default', () => {
        const many = profile(
            Array.from({ length: 11 }, (_, index): Entry => [`f${index}`, FILE, index]),
            Array.from({ length: 11 }, (_, index): Node => [-1, index, 1, 1000, 0, 100]),
        );
        for (const ranking of Object.values(json([profile([], []), many]).rankings)) {
            expect(ranking.differing).toBe(11);
            expect(ranking.lines).toHaveLength(10);
        }
    });

    it('says in words that nothing differs, with or without any function', () => {
        const same = before();
        const empty = profile([], []);
        for (const paths of [
            [same, same],
            [empty, empty],
        ]) {
            const { stdout, status } = turbofire(['report', '--compare', ...paths]);
            expect(status).toBe(0);
            expect(stdout.match(/No function differs\./g)).toHaveLength(4);
            expect(stdout).not.toContain('| Function |');
        }
        expect(turbofire(['report', '--compare', empty, same]).stdout).toContain('No function call was recorded in the before profile.');
    });

    it('warns about dropped calls, other labels and versions, other paths and inflated times', () => {
        const tiny = (file: string, header: object = {}, calls = 100_000): string =>
            profile([['tiny', file, 1]], [[-1, 0, calls, 1000, 0, 0]], header);
        const { warnings, notes } = json([
            tiny('/here/a.php', { droppedCalls: 4, label: 'GET /a' }),
            tiny('/there/a.php', { droppedCalls: 2, label: 'GET /a|b', runtimeVersion: '8.4.0' }),
        ]);
        expect(warnings).toEqual([
            expect.stringContaining('The before profile dropped 4 calls (limit turbofire.max_nodes), so the counts are incomplete'),
            expect.stringContaining('The after profile dropped 2 calls'),
            expect.stringContaining('`GET /a` before, `GET /a|b` after'),
            expect.stringContaining('`8.6.1` before, `8.4.0` after'),
            expect.stringContaining('the paths probably differ'),
            expect.stringContaining('very frequent functions, so their real share is lower: `tiny`'),
        ]);
        expect(notes.join()).not.toContain('exact');
        expect(json([tiny('/a.php'), tiny('/a.php')]).warnings).toEqual([]);

        const whole = tiny('/a.php', {}, 1);
        const dropped = tiny('/a.php', { droppedCalls: 1 }, 1);
        const inflated = tiny('/a.php');
        for (const paths of [
            [whole, dropped],
            [dropped, whole],
        ]) {
            expect(json(paths).notes.join()).not.toContain('exact');
        }
        for (const paths of [
            [whole, inflated],
            [inflated, whole],
        ]) {
            expect(json(paths).warnings).toEqual([expect.stringContaining('their real share is lower: `tiny`')]);
        }
    });

    const sample = { mode: 'sample', counts: false, idle: 0, timeInterval: 1, memoryInterval: 1, outside: [0, 0] };
    it.each([
        [{}, { runtime: 'node' }, 'runtime: php and node do not compare'],
        [{}, sample, 'mode: trace and sample do not compare'],
        [sample, sample, 'mode: sampled profiles cannot be compared yet'],
    ])('refuses %j with %j in one line', (first, second, reason) => {
        const paths = [profile([], [], first), profile([], [], second)];
        const { stdout, stderr, status } = turbofire(['report', '--compare', ...paths]);
        expect([status, stdout]).toEqual([1, '']);
        expect(stderr).toBe(`turbofire: cannot compare ${paths.join(' and ')}: ${reason}\n`);
    });

    it('names the one file it cannot read', () => {
        const good = profile([], []);
        const bad = join(folder, 'bad.json');
        writeFileSync(bad, '{}');
        for (const [paths, message] of [
            [[good, join(folder, 'none.json')], `${join(folder, 'none.json')}: no such file`],
            [[folder, good], `${folder}: it is a folder`],
            [[good, bad], `${bad}: format: this format is not supported, expected turbofire/1`],
        ] as const) {
            const { stdout, stderr, status } = turbofire(['report', '--compare', ...paths]);
            expect([status, stdout, stderr]).toEqual([1, '', `turbofire: cannot read ${message}\n`]);
        }
    });

    it.each(['x', '\u{1F600}', '<', '"', '\\', '|', '\u0001', '`'])('stays under 96 KB and keeps its tables with long %j texts', (character) => {
        const huge = 9_000_000_000_000_000 / 1000;
        const long = (index: number): string => `${character.repeat(5000)}\u202e\n${index}`;
        const path = (scale: number, header: object): string => {
            const functions = Array.from({ length: 60 }, (_, index): Entry => [long(index), long(index), 123456]);
            const nodes = functions.flatMap((_, index): Node[] => [
                [index * 2 - 1, index, 100_000 + index * scale, Math.floor(huge / 60) * scale + index, -index * scale * 1e9, index * scale * 1e9],
                [index * 2, index, scale, scale, 0, 0],
            ]);
            return profile(functions, nodes, {
                droppedCalls: Number.MAX_SAFE_INTEGER,
                label: long(scale),
                runtimeVersion: long(scale),
                ...header,
            });
        };
        const paths = [path(1, {}), path(7, {})];
        for (const args of [[], ['--json']]) {
            const { stdout, status } = turbofire(['report', '--compare', ...paths, ...args]);
            expect(status).toBe(0);
            expect(Buffer.byteLength(stdout)).toBeLessThan(96 * 1024);
            expect(stdout.replaceAll('\n', '')).not.toMatch(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u);
            expect(stdout).toContain('…');
        }
        const rows = turbofire(['report', '--compare', ...paths]).stdout.split('\n').filter((line) => line.startsWith('| ') && line.includes('123456'));
        expect(rows.length).toBeGreaterThanOrEqual(20);
        for (const found of rows) expect(found.match(/(?<!\\)\|/g)).toHaveLength(10);
    });

    it('reads and compares two 1,000,000 node profiles without a common function in a time that does not grow quadratically', () => {
        const path = (prefix: string, size: number): string => {
            const functions = Array.from({ length: size }, (_, index): Entry => [`${prefix}${index}`, FILE, index]);
            return profile(
                functions,
                functions.map((_, index): Node => [index === 0 ? -1 : index >> 1, index, 1, 1, 1, 1]),
            );
        };
        const fastest = (size: number): number => {
            const paths = [path('f', size), path('g', size)];
            const durations = [1, 2].map(() => {
                const started = performance.now();
                expect(json(paths).rankings.calls.differing).toBe(2 * size);
                return performance.now() - started;
            });
            return Math.min(...durations);
        };
        expect(fastest(1_000_000) / fastest(100_000)).toBeLessThan(50);
    }, 300_000);
});
