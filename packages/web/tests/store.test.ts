import { analyze, nodeRows, readProfile } from '@turbofire/profile';
import { describe, expect, it } from 'vitest';
import { NODE_PROFILE } from '../../profile/tests/node-profile.ts';
import { PHP_PROFILE } from '../../profile/tests/php-profile.ts';
import { detail, load, overview } from '../src/infrastructure/store.ts';

const ORDER = { page: 1, sort: 'call', dir: 'desc' } as const;

describe('the figures of the page', () => {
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
        expect(found?.callers.rows.map((caller) => caller.calls)).toEqual(found?.callers.rows.map(() => null));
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
