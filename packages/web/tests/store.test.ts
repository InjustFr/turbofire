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
