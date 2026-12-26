import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { BIN, turbofire } from './turbofire.ts';

const folder = mkdtempSync(join(tmpdir(), 'turbofire-report-'));
afterAll(() => {
    rmSync(folder, { recursive: true, force: true });
});

type Entry = [string, string | null, number];
type Node = [number, number, number, number, number, number];

let written = 0;
function profile(functions: Entry[], nodes: Node[], header: object = {}): string {
    const path = join(folder, `${written++}.json`);
    const time = nodes.reduce((total, node) => total + node[3], 0);
    writeFileSync(
        path,
        JSON.stringify({
            format: 'turbofire/1',
            runtime: 'php',
            runtimeVersion: '8.6.1',
            mode: 'trace',
            createdAt: 0,
            label: '/app/run.php',
            time,
            peakMemory: 2048,
            droppedCalls: 0,
            outside: [0, 0, 0],
            functions,
            nodes,
            ...header,
        }),
    );
    return path;
}

function json(args: string[]): Record<string, never> {
    const { stdout, stderr, status } = turbofire(['report', ...args, '--json']);
    expect(stderr).toBe('');
    expect(status).toBe(0);
    return JSON.parse(stdout) as Record<string, never>;
}

const KNOWN: [Entry[], Node[]] = [
    [
        ['main', '/app/run.php', 1],
        ['fib', '/app/run.php', 2],
        ['str_repeat', null, 0],
    ],
    [
        [-1, 0, 1, 1000, -10, 100],
        [0, 1, 2, 3000, 500, 500],
        [1, 1, 5, 2000, 0, 0],
        [0, 2, 3, 600, 50, 0],
        [1, 2, 3, 400, 0, 0],
    ],
];

describe('report', () => {
    it('gives the figures known by hand', () => {
        const facts = json([profile(...KNOWN)]);
        expect(facts).toMatchObject({ timeNs: 7000, peakMemoryBytes: 2048, calls: 14, functionCount: 3, date: '1970-01-01T00:00:00.000Z', warnings: [] });
        expect(facts['rankings']).toMatchObject({
            selfTime: [{ name: 'fib', selfTimeNs: 5000, inclusiveTimeNs: 5400, calls: 7, callsFromItself: 5, mainCaller: { name: 'main', calls: 2 } }, { name: 'main' }, { name: 'str_repeat' }],
            inclusiveTime: [{ name: 'main', inclusiveTimeNs: 7000, mainCaller: { name: null, calls: 1 } }, { name: 'fib' }, { name: 'str_repeat' }],
            memory: [{ name: 'fib', selfPeakGrowthBytes: 500 }, { name: 'main', selfNetMemoryBytes: -10 }],
            calls: [{ name: 'fib' }, { name: 'str_repeat', file: null, calls: 6, mainCaller: { name: 'main', calls: 3 } }, { name: 'main' }],
        });
    });

    it('prints the same facts as Markdown', () => {
        const { stdout, status } = turbofire(['report', profile(...KNOWN), '--limit', '1']);
        expect(status).toBe(0);
        expect(stdout).toContain('Total time 7 µs, peak memory 2 KB, 14 calls, 3 functions.');
        expect(stdout).toContain('Call counts are exact. Times come from tracing');
        expect(stdout).toContain('1 of 3 functions.');
        expect(stdout).toContain('| `fib` | 7 | 771 ns | 5 µs | 5.4 µs | 500 B | 500 B | `/app/run.php:2` | `main` ×2, itself ×5 |');
        expect(stdout).toContain('| `main` | 1 | 7 µs | 1 µs | 7 µs | -10 B | 100 B | `/app/run.php:1` | (outside any function) ×1 |');
    });

    it('says when calls were dropped, and warns only past both limits', () => {
        const path = (calls: number, time: number): string => profile([['tiny', null, 0]], [[-1, 0, calls, time, 0, 0]], { droppedCalls: 4 });
        expect(turbofire(['report', path(100_000, 99_999_999)]).stdout).toContain('very frequent functions, so their real share is lower: `tiny`');
        expect(json([path(100_000, 99_999_999)])['warnings']).toHaveLength(2);
        expect(json([path(99_999, 99_999)])['warnings']).toEqual([]);
        expect(json([path(100_000, 100_000_000)])['warnings']).toEqual([]);
        const { stdout } = turbofire(['report', path(1, 1)]);
        expect(stdout).toContain('4 calls were dropped (limit turbofire.max_nodes), so the call counts are incomplete.');
        expect(stdout).not.toContain('exact');
    });

    it('prints no table without a function, and survives an impossible date', () => {
        const { stdout, status } = turbofire(['report', profile([], [], { createdAt: 9e15 })]);
        expect(status).toBe(0);
        expect(stdout).toContain('No function call was recorded.');
        expect(stdout).toContain('date unknown');
        expect(stdout).not.toContain('|');
    });

    it('keeps hostile names as plain text in their cells', () => {
        const name = 'a|b`<x>[y](z)*\\\n# h\u001b\u007f\u009b\u202e\u2028\0\\';
        const path = profile([[name, `/app/${name}`, 3]], [[-1, 0, 1, 5, 0, 1]], { label: name });
        for (const args of [[], ['--json']]) {
            const { stdout } = turbofire(['report', path, ...args]);
            expect(stdout.replaceAll('\n', '')).not.toMatch(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u);
        }
        const { stdout } = turbofire(['report', path]);
        const rows = stdout.split('\n').filter((line) => line.startsWith('|'));
        expect(rows).toHaveLength(12);
        for (const row of rows) expect(row.match(/(?<!\\)\|/g)).toHaveLength(10);
        expect(stdout).toContain('``a\\|b`<x>[y](z)*\\\\n# h\\x1b\\x7f\\x9b\\u{202e}\\u{2028}\\x00\\``');
    });

    it.each(['x', '\u{1F600}', '<', '"', '\\', '|', '\u0001', '`'])('stays under 64 KB and shortens long %j texts', (character) => {
        const long = (index: number): string => `${character.repeat(5000)}${index}`;
        const functions = Array.from({ length: 60 }, (_, index): Entry => [long(index), long(index), 123456]);
        const nodes = functions.map((_, index): Node => [index - 1, index, 200_000 + (index % 7), 1000 + ((index * 13) % 60), index, 60 - index]);
        const path = profile(functions, nodes, { label: long(0), runtime: long(1), runtimeVersion: long(2) });
        for (const args of [[], ['--json']]) {
            const { stdout, status } = turbofire(['report', path, ...args]);
            expect(status).toBe(0);
            expect(Buffer.byteLength(stdout)).toBeLessThan(64 * 1024);
            expect(stdout).toContain('…');
            expect(stdout).toContain(':123456');
        }
    });

    it('keeps the order of the arguments stable on ties', () => {
        const functions: Entry[] = [
            ['b', null, 0],
            ['a', null, 0],
        ];
        const nodes: Node[] = [
            [-1, 0, 1, 1, 0, 0],
            [-1, 1, 1, 1, 0, 0],
        ];
        expect(json([profile(functions, nodes)])['rankings']).toMatchObject({ selfTime: [{ name: 'a' }, { name: 'b' }], memory: [] });
    });

    it.each([
        [['report', join(folder, 'none.json')], 'no such file'],
        [['report', folder], 'it is a folder'],
        [['report', '/dev/null'], 'it is not a file'],
    ])('refuses %j in one line', (args, reason) => {
        const { stdout, stderr, status } = turbofire(args);
        expect([status, stdout]).toEqual([1, '']);
        expect(stderr).toBe(`turbofire: cannot read ${args[1] ?? ''}: ${reason}\n`);
    });

    it("gives the reader's own message, and escapes the path", () => {
        const path = join(folder, 'bad\u001b.json');
        writeFileSync(path, '{}');
        const { stderr, status } = turbofire(['report', path]);
        expect(status).toBe(1);
        expect(stderr).toBe(`turbofire: cannot read ${folder}/bad\\x1b.json: format: this format is not supported, expected turbofire/1\n`);
    });

    it('refuses a sampled profile', () => {
        const sample = { mode: 'sample', counts: false, idle: 0, timeInterval: 1, memoryInterval: 1, outside: [0, 0] };
        const { stdout, stderr, status } = turbofire(['report', profile([], [], sample)]);
        expect([status, stdout]).toEqual([1, '']);
        expect(stderr).toContain('mode: sampled Node profiles cannot be reported yet');
    });

    it('stays quiet when its output is closed early', () => {
        const functions = Array.from({ length: 3000 }, (_, index): Entry => [`f${index}`, null, 0]);
        const path = profile(functions, functions.map((_, index): Node => [-1, index, 1, 1, 0, 0]));
        const { stderr } = spawnSync('sh', ['-c', `"$0" report "$1" --limit 3000 | head -1`, BIN, path], { encoding: 'utf8' });
        expect(stderr).toBe('');
    });
});

describe('usage', () => {
    it('prints both commands on --help', () => {
        for (const args of [['--help'], ['run', '--help'], ['report', '--help']]) {
            const { stdout, status, stderr } = turbofire(args);
            expect([status, stderr]).toEqual([0, '']);
            expect(stdout).toContain('turbofire run <script.php> [args]');
            expect(stdout).toContain('--limit <n>');
        }
    });

    it.each([
        [[]],
        [['compare']],
        [['--json']],
        [['run']],
        [['run', '--fast', 'a.php']],
        [['report']],
        [['report', 'a', 'b']],
        [['report', 'a', '--colour']],
        [['report', 'a', '--limit', '0']],
        [['report', 'a', '--limit', '1.5']],
        [['report', 'a', '--limit=-1']],
        [['report', 'a', '--limit', '-1']],
        [['report', 'a', '--limit']],
    ])('refuses %j with the usage', (args) => {
        const { stdout, stderr, status } = turbofire(args);
        expect([status, stdout]).toEqual([2, '']);
        expect(stderr).toMatch(/^turbofire: .+\n\nUsage:/);
        expect(stderr).not.toContain('\\n');
    });
});
