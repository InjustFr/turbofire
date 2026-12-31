import { analyze, nodeRows, readProfile } from '@turbofire/profile';
import { describe, expect, it } from 'vitest';
import { NODE_PROFILE } from '../../profile/tests/node-profile.ts';
import { PHP_PROFILE, PHP_SAMPLE_PROFILE } from '../../profile/tests/php-profile.ts';
import { callsPage, flamePage } from '../src/infrastructure/graphs.ts';
import { comparison, detail, differenceDetail, differencePage, load, overview } from '../src/infrastructure/store.ts';

const ORDER = { page: 1, sort: 'call', dir: 'desc' } as const;

describe('the figures of the page', () => {
    it('hold no memory, rather than 0, for a sampled PHP profile', () => {
        const loaded = load(PHP_SAMPLE_PROFILE);
        const { summary, table: rows } = overview(loaded, 'memory', 'desc', 0.005);
        expect(summary).toMatchObject({ sampled: true, memory: null, peakMemory: null });
        expect(rows.rows.map((row) => [row.id, row.memory])).toEqual(rows.rows.map((_, id) => [id, null]));
        expect(detail(loaded, 0, ORDER, ORDER)?.fn).toMatchObject({ selfMemory: null, peak: null });
        const wanted = { measure: 'memory', sort: 'value', dir: 'desc', page: 1 } as const;
        const calls = callsPage(loaded, { ...wanted, fn: null, opened: [] });
        expect(calls).toMatchObject({ measure: 'time', total: summary.time });
        expect(calls?.drawing).not.toBeNull();
        const flames = flamePage(loaded, { ...wanted, sort: 'call', zoom: null, find: '', group: null, least: 0.005 });
        expect(flames).toMatchObject({ measure: 'time', total: summary.time });
        expect(flames.flame).not.toBeNull();
        expect(() => comparison(PHP_SAMPLE_PROFILE, PHP_SAMPLE_PROFILE)).toThrow('sampled profiles cannot be compared yet');
    });

    it('count the samples that did not fit', () => {
        const dropped = JSON.stringify({ ...JSON.parse(PHP_SAMPLE_PROFILE), droppedSamples: 4 });
        expect(load(dropped).summary.droppedSamples).toBe(4);
        expect(load(NODE_PROFILE).summary.droppedSamples).toBe(0);
    });

    it('never name the collector as the slowest, state its share apart, and name the entry script by its file', () => {
        const text = JSON.stringify({
            format: 'turbofire/1',
            runtime: 'node',
            runtimeVersion: '22.16.0',
            mode: 'sample',
            createdAt: 1,
            label: '/app/run.js',
            timeInterval: 1000,
            memoryInterval: 1000,
            counts: false,
            time: 100,
            idle: 0,
            outside: [0, 0],
            functions: [['(garbage collector)', null, 0, null], ['module /app/run.js', '/app/run.js', 1, null], ['work', '/app/run.js', 2, null]],
            nodes: [[-1, 0, 60, 0], [-1, 1, 10, 0], [1, 2, 30, 0]],
        });
        const shown = overview(load(text), 'call', 'asc', 0.005);
        expect(shown.sentence.target?.name).toBe('work');
        expect(shown.garbage).toBe(0.6);
        expect(shown.table.rows.map((row) => row.name)).toEqual(['(garbage collector)', 'run.js', 'work']);
    });

    it('tell two functions of the same name apart by their file in a comparison', () => {
        const calling = (time: number): string =>
            JSON.stringify({
                format: 'turbofire/1',
                runtime: 'php',
                runtimeVersion: '8.5.0',
                mode: 'trace',
                createdAt: 1,
                label: 'GET /',
                time: 2 * time + 2,
                peakMemory: 0,
                droppedCalls: 0,
                outside: [0, 0, 0],
                functions: [['A::x', '/a.php', 1], ['A::x', '/b.php', 1], ['z', '/z.php', 1]],
                nodes: [[-1, 0, 1, 1, 0, 0], [-1, 1, 1, 1, 0, 0], [0, 2, 1, time, 0, 0], [1, 2, 1, time, 0, 0]],
            });
        const compared = comparison(calling(1), calling(9));
        if (compared === 'tooManyFunctions') throw new Error(compared);
        const rows = differencePage(compared, 'name', 'asc', 'all', 1).rows;
        expect(rows.map((row) => [row.name, row.file, row.twin])).toEqual([['A::x', '/a.php', true], ['A::x', '/b.php', true], ['z', '/z.php', false]]);
        const z = differenceDetail(compared, rows[2]?.id ?? -1, 1);
        expect(z?.fn.twin).toBe(false);
        expect(z?.callers.rows.map((caller) => [caller.file, caller.twin])).toEqual([['/a.php', true], ['/b.php', true]]);
    });

    it('hold the lines of the self time with names made visible, and none for an old profile', () => {
        const text = JSON.stringify({
            format: 'turbofire/1',
            runtime: 'node',
            runtimeVersion: '22.16.0',
            mode: 'sample',
            createdAt: 1,
            label: '/app/run.js',
            timeInterval: 1000,
            memoryInterval: null,
            counts: false,
            time: 100,
            idle: 0,
            outside: [0, null],
            functions: [['handler', '/app/run.js', 5, null]],
            nodes: [[-1, 0, 100, null]],
            lines: [[0, 4, [[3, 3, true, ['pri\nmes', 3]]]]],
        });
        const loaded = load(text);
        expect(detail(loaded, 0, ORDER, ORDER)?.fn.own).toEqual({ samples: 4, lines: [{ line: 3, samples: 3, outside: true, possible: { name: 'pri\\nmes', line: 3 } }] });
        expect(overview(loaded, 'call', 'asc', 0.005).sentence.inlined).toEqual({ possible: 'pri\\nmes' });
        expect(detail(load(NODE_PROFILE), 0, ORDER, ORDER)?.fn.own).toBeNull();
    });

    it('are estimated, with blank counts and callers by time, for a sampled profile', () => {
        const profile = readProfile(NODE_PROFILE);
        if (profile.mode !== 'sample') throw new Error('not sampled');
        const analysis = analyze(profile);
        const loaded = load(NODE_PROFILE);
        const shown = overview(loaded, 'call', 'desc', 0.005);
        expect(shown.summary).toMatchObject({ sampled: true, time: profile.estimatedTime, idle: profile.estimatedIdle, peakMemory: null, calls: null });
        expect(shown.sentence.callerCalls).toBeNull();
        const id = analysis.functions.findIndex((row) => row.name === 'fib');
        const row = analysis.functions[id];
        const found = detail(loaded, id, ORDER, ORDER);
        expect(found?.fn).toMatchObject({ calls: row?.calls, timePerCall: null, peak: null, selfTime: row?.self.estimatedTime });
        expect(found?.fn.totalTime).toBe(row?.inclusive.estimatedTime);
        expect(found?.callers.rows.map(({ name, calls, time }) => ({ name, calls, time }))).toEqual([
            { name: 'work', calls: null, time: 1250000 },
            { name: 'fib', calls: null, time: 1250000 },
        ]);
    });

    it('keeps the dropped calls and the traced figures of analyze', () => {
        const text = PHP_PROFILE.replace('"droppedCalls":0', '"droppedCalls":3');
        const profile = readProfile(text);
        const analysis = analyze(profile);
        const loaded = load(text);
        expect(overview(loaded, 'calls', 'desc', 0.005).summary.droppedCalls).toBe(3);
        analysis.functions.forEach((row, id) => {
            const { self, inclusive } = row;
            expect(detail(loaded, id, ORDER, ORDER)?.fn).toMatchObject({
                calls: row.calls,
                selfTime: 'time' in self ? self.time : undefined,
                totalTime: 'time' in inclusive ? inclusive.time : undefined,
                peak: 'peak' in self ? self.peak : undefined,
            });
        });
    });

    const traced = (functions: unknown[], nodes: unknown[], time = 100): string =>
        JSON.stringify({
            format: 'turbofire/1',
            runtime: 'php',
            runtimeVersion: '8.5.0',
            mode: 'trace',
            createdAt: 1,
            label: 'GET /',
            time,
            peakMemory: 0,
            droppedCalls: 0,
            outside: [0, 0, 0],
            functions,
            nodes,
        });

    it('do not take an included file for the entry script when the first call is not an include', () => {
        const text = traced(
            [['{closure:/site/index.php:3}', '/site/index.php', 3], ['include /site/config.php', '/site/config.php', 1]],
            [[-1, 0, 1, 60, 0, 0], [0, 1, 1, 40, 0, 0]],
        );
        expect(overview(load(text), 'call', 'asc', 0.005).table.rows.map((row) => row.name)).toEqual([
            '{closure:/site/index.php:3}',
            'include /site/config.php',
        ]);
    });

    it('sort the callers before paging them, and return to call order', () => {
        const count = 101;
        const ids = Array.from({ length: count }, (_, index) => index);
        const text = traced(
            [...ids.map((id) => [`f${id}`, '/a.php', id + 1]), ['leaf', '/a.php', 500]],
            [...ids.map((id) => [-1, id, 1, 1, 0, 0]), ...ids.map((id) => [id, count, id + 1, 1, 0, 0])],
            2 * count,
        );
        const loaded = load(text);
        const callers = (sort: 'call' | 'calls', dir: 'asc' | 'desc') =>
            detail(loaded, count, { page: 1, sort, dir }, ORDER)?.callers.rows.slice(0, 3).map((row) => row.calls);
        expect(callers('calls', 'desc')).toEqual([101, 100, 99]);
        expect(callers('calls', 'asc')).toEqual([1, 2, 3]);
        expect(callers('call', 'desc')).toEqual([1, 2, 3]);
    });

    it('pick the script, the slowest function, its caller and the largest self times, in call order', () => {
        const functions = Array.from({ length: 30 }, (_, index) => [index === 0 ? 'include /a.php' : `f${index}`, '/a.php', index + 1]);
        const selves = functions.map((_, index) => (index === 29 ? 500 : index >= 10 && index < 20 ? index : 1));
        const nodes = selves.map((self, index) => [index === 29 ? 25 : index === 0 ? -1 : 0, index, 1, self, 0, 0]);
        const loaded = load(traced(functions, nodes, selves.reduce((total, self) => total + self, 0)));
        const names = (sort: 'call' | 'selfTime') => overview(loaded, sort, 'desc', 0.005).table.rows.map((row) => row.name);
        expect(names('call')).toEqual(['a.php', 'f13', 'f14', 'f15', 'f16', 'f17', 'f18', 'f19', 'f25', 'f29']);
        expect(names('selfTime').slice(0, 3)).toEqual(['f29', 'f19', 'f18']);
        expect(overview(loaded, 'call', 'desc', 0.005).table.total).toBe(30);
        expect(detail(loaded, 29, ORDER, ORDER)?.block).not.toBeNull();
    });

    it('draw no graph without a call or without time', () => {
        for (const text of [traced([['f', '/a.php', 1]], [[-1, 0, 1, 0, 0, 0]], 0), traced([], [], 0)]) {
            expect(overview(load(text), 'call', 'asc', 0.005).flame).toBeNull();
        }
    });

    it('put the entry script of a sampled profile on top, and name the slowest function even when it is not drawn', () => {
        const text = JSON.stringify({
            format: 'turbofire/1',
            runtime: 'node',
            runtimeVersion: '22.16.0',
            mode: 'sample',
            createdAt: 1,
            label: '/app/run.js',
            timeInterval: 1000,
            memoryInterval: 1000,
            counts: false,
            time: 1000,
            idle: 0,
            outside: [0, 0],
            functions: [
                ['run', 'node:internal/modules/esm/module_job', 1, null],
                ['module /app/run.js', '/app/run.js', 1, null],
                ['work', '/app/run.js', 2, null],
                ['(garbage collector)', null, 0, null],
            ],
            nodes: [[-1, 0, 2, 0], [0, 1, 995, 0], [1, 2, 3, 0], [-1, 3, 0, 0]],
        });
        const loaded = load(text);
        const shown = overview(loaded, 'call', 'asc', 0.005).flame;
        const script = shown?.blocks.find((block) => block.id === 1);
        expect(script).toMatchObject({ level: 0, width: 0.998 });
        expect(detail(loaded, 2, ORDER, ORDER)?.stack.map((each) => each.name)).toEqual(['run.js', 'work']);
        expect(overview(loaded, 'call', 'asc', 0.999).flame?.names).toMatchObject({ 1: 'run.js' });
    });

    it('name the function of each node', () => {
        const profile = readProfile(PHP_PROFILE);
        const rows = nodeRows(profile);
        const { functions } = analyze(profile);
        expect(rows).toHaveLength(profile.nodes.length);
        profile.nodes.forEach((node, index) => {
            expect(functions[rows[index] ?? -1]?.name).toBe(profile.functions[node.function]?.name);
        });
    });
});

describe('the call graph and the flame graph page', () => {
    const measured = (functions: unknown[], nodes: unknown[], outside: [number, number, number] = [0, 0, 0]): string =>
        JSON.stringify({
            format: 'turbofire/1',
            runtime: 'php',
            runtimeVersion: '8.5.0',
            mode: 'trace',
            createdAt: 1,
            label: 'GET /',
            time: (nodes as number[][]).reduce((total, node) => total + (node[3] as number), outside[0]),
            peakMemory: 900,
            droppedCalls: 0,
            outside,
            functions,
            nodes,
        });
    const text = measured(
        [['include /a.php', '/a.php', 1], ['load', '/a.php', 2], ['work', '/a.php', 3], ['helper', '/a.php', 4]],
        [[-1, 0, 1, 10, 0, 100], [0, 1, 1, 20, 0, 600], [1, 3, 5, 10, 0, 0], [0, 2, 1, 50, 0, 100], [3, 3, 2, 10, 0, 0]],
        [0, 0, 200],
    );
    const calls: Parameters<typeof callsPage>[1] = { measure: 'time', fn: null, opened: [], sort: 'call', dir: 'desc', page: 1 };
    const blocks: Parameters<typeof flamePage>[1] = { measure: 'time', zoom: null, find: '', group: null, sort: 'call', dir: 'desc', page: 1, least: 0.005 };

    it('mark the slowest in time, and share the growth of the whole profile in memory', () => {
        const loaded = load(text);
        expect(callsPage(loaded, calls)).toMatchObject({ total: 100, marked: 3 });
        expect(callsPage(loaded, { ...calls, measure: 'memory' })).toMatchObject({ total: 1000, marked: 1 });
        expect(flamePage(loaded, { ...blocks, measure: 'memory' }).rows.rows[0]).toMatchObject({ total: 800, self: 100, share: 0.8 });
    });

    it('list every call in call order, or those of the chosen function, sorted by any column', () => {
        const loaded = load(text);
        const rows = (wanted: Partial<Parameters<typeof callsPage>[1]>) =>
            callsPage(loaded, { ...calls, ...wanted })?.rows.rows.map((row) => `${row.caller?.name ?? '-'}>${row.fn.name} ${row.calls}`);
        expect(rows({})).toEqual(['->a.php 1', 'a.php>load 1', 'load>helper 5', 'a.php>work 1', 'work>helper 2']);
        expect(rows({ sort: 'calls' })?.[0]).toBe('load>helper 5');
        expect(rows({ fn: 3 })).toEqual(['a.php>work 1', 'work>helper 2']);
        expect(callsPage(loaded, { ...calls, fn: 9 })).toBeNull();
    });

    it('zoom on a call path, find by name in the part shown and list the narrow blocks', () => {
        const loaded = load(text);
        const zoomed = flamePage(loaded, { ...blocks, zoom: 1 });
        expect(zoomed.zoom).toMatchObject({ fn: { name: 'load' }, total: 30, self: 20, calls: 1 });
        expect(zoomed.callers).toEqual([{ path: 0, name: 'a.php' }]);
        expect(zoomed.rows.rows.map((row) => [row.fn.name, row.calls])).toEqual([['helper', 5]]);
        expect(flamePage(loaded, { ...blocks, find: 'help' }).found).toEqual({ functions: 1, paths: 2 });
        expect(flamePage(loaded, { ...blocks, zoom: 1, find: 'work' }).found).toEqual({ functions: 0, paths: 0 });
        expect(flamePage(loaded, { ...blocks, zoom: 99 }).zoom).toBeNull();
        expect(flamePage(loaded, { ...blocks, group: 0, least: 0.5 }).rows.rows.map((row) => row.fn.name)).toEqual(['load']);
    });

    it('name the first caller of a function and count the others', () => {
        const rows = overview(load(text), 'call', 'asc', 0.005).table.rows;
        expect(rows.map((row) => [row.name, row.caller?.name, row.otherCallers])).toEqual([
            ['a.php', undefined, 0],
            ['load', 'a.php', 0],
            ['helper', 'load', 1],
            ['work', 'a.php', 0],
        ]);
    });

    it('draw nothing without a call, or when the measure is 0 everywhere', () => {
        const flat = load(measured([['f', '/a.php', 1]], [[-1, 0, 1, 100, 0, 0]]));
        expect(callsPage(flat, { ...calls, measure: 'memory' })).toMatchObject({ drawing: null, marked: null });
        expect(flamePage(flat, { ...blocks, measure: 'memory' }).flame).toBeNull();
        const outer = load(measured([['f', '/a.php', 1]], [[-1, 0, 1, 0, 0, 0]], [100, 0, 500]));
        for (const measure of ['time', 'memory'] as const) {
            expect(callsPage(outer, { ...calls, measure })).toMatchObject({ drawing: null, marked: null });
            expect(flamePage(outer, { ...blocks, measure }).flame).toBeNull();
        }
        expect(callsPage(load(measured([], [])), calls)?.drawing).toBeNull();
    });

    it('are computed and redrawn for 1,000,000 functions in a time that does not grow quadratically', () => {
        const profileOf = (size: number): string => {
            const functions = Array.from({ length: size }, (_, index) => [`f${index}`, null, 0]);
            return measured(functions, Array.from({ length: size }, (_, index) => [-1, index, 1, 1, 0, 1]));
        };
        const durations = (profile: string, size: number): number[] => {
            const loaded = load(profile);
            return [
                () => callsPage(loaded, calls),
                () => flamePage(loaded, blocks),
                () => callsPage(loaded, { ...calls, opened: ['top'], measure: 'memory' }),
                () => flamePage(loaded, { ...blocks, find: 'f99', measure: 'memory' }),
                () => flamePage(loaded, { ...blocks, zoom: size / 2 }),
            ].map((work) => {
                const started = performance.now();
                work();
                return performance.now() - started;
            });
        };
        const small = profileOf(100_000);
        const large = profileOf(1_000_000);
        const rounds = Array.from({ length: 5 }, () => ({ small: durations(small, 100_000), large: durations(large, 1_000_000) }));
        ['calls page', 'flame page', 'opened', 'find', 'zoom'].forEach((name, work) => {
            const median = (size: 'small' | 'large') => rounds.map((round) => round[size][work] as number).toSorted((a, b) => a - b)[2] as number;
            expect(median('large') / Math.max(median('small'), 5), name).toBeLessThan(50);
        });
    }, 300_000);
});
