import { describe, expect, it } from 'vitest';
import { analyze, readProfile } from '../src/index.ts';

const SIZE = 1_000_000;

interface Shape {
    shape: string;
    functions: number;
    parent: (index: number) => number;
    fn: (index: number) => number;
    rows: number;
}

const shapes: Shape[] = [
    { shape: 'one chain', functions: 1, parent: (index) => index - 1, fn: () => 0, rows: 1 },
    {
        shape: 'a random tree of 500 functions',
        functions: 500,
        parent: (index) => (index === 0 ? -1 : (Math.imul(index, 0x9e3779b1) >>> 0) % index),
        fn: (index) => index % 500,
        rows: 500,
    },
    { shape: 'as many functions at the top', functions: SIZE, parent: () => -1, fn: (index) => index, rows: SIZE },
];

describe('a 1,000,000 node profile', () => {
    it.each(shapes)('is read and analysed in under 20 s: $shape', ({ functions, parent, fn, rows }) => {
        const entries = Array.from({ length: functions }, (_, index) => `["f${index}",null,0]`);
        const nodes = Array.from({ length: SIZE }, (_, index) => `[${parent(index)},${fn(index)},1,1,1,1]`);
        const text = `{"format":"turbofire/1","runtime":"php","runtimeVersion":"8.5.0","mode":"trace","createdAt":1,"label":"big","time":${SIZE},"peakMemory":0,"droppedCalls":0,"outside":[0,0,0],"functions":[${entries.join()}],"nodes":[${nodes.join()}]}`;

        const started = Date.now();
        const result = analyze(readProfile(text));
        const first = result.functions[0];
        const calls = [first?.callers.length, first?.callees.length];
        const elapsed = Date.now() - started;

        expect(elapsed).toBeLessThan(20_000);
        expect(result.functions).toHaveLength(rows);
        expect(calls[0]).toBeGreaterThan(0);
    }, 60_000);
});
