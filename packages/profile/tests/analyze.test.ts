import { describe, expect, it } from 'vitest';
import { analyze, readProfile, type Call, type Figures, type TraceProfile } from '../src/index.ts';

type Entry = [string, string | null, number];
type Node = [number, number, number, number, number, number];

function profileText(functions: Entry[], nodes: Node[], outside: [number, number, number] = [3, -2, 1]): string {
    return JSON.stringify({
        format: 'turbofire/1',
        runtime: 'php',
        runtimeVersion: '8.5.0',
        mode: 'trace',
        createdAt: 1,
        label: 'generated',
        time: nodes.reduce((total, node) => total + node[3], outside[0]),
        peakMemory: 0,
        droppedCalls: 0,
        outside,
        functions,
        nodes,
    });
}

function trace(text: string): TraceProfile {
    const profile = readProfile(text);
    if (profile.mode !== 'trace') throw new Error('not a trace');
    return profile;
}

function seeded(seed: number): (below: number) => number {
    let state = seed;
    return (below) => {
        state = (state + 0x6d2b79f5) | 0;
        let mixed = Math.imul(state ^ (state >>> 15), state | 1);
        mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
        return ((mixed ^ (mixed >>> 14)) >>> 0) % below;
    };
}

function sum(all: Figures[]): Figures {
    return all.reduce(
        (total, { time, memory, peak }) => ({
            time: total.time + time,
            memory: total.memory + memory,
            peak: total.peak + peak,
        }),
        { time: 0, memory: 0, peak: 0 },
    );
}

describe('call order', () => {
    it('lists functions, callers and callees by their first call', () => {
        const profile = readProfile(
            '{"format":"turbofire/1","runtime":"php","runtimeVersion":"8.5.0","mode":"trace","createdAt":1,"label":"/app/index.php","time":6,"peakMemory":0,"droppedCalls":0,"outside":[0,0,0],"functions":[["include /app/index.php","/app/index.php",1],["b","/app/index.php",2],["c","/app/index.php",3],["late","/app/index.php",4]],"nodes":[[-1,0,1,1,0,0],[0,1,2,1,0,0],[0,2,1,1,0,0],[2,1,1,1,0,0],[1,3,1,1,0,0],[0,3,1,1,0,0]]}',
        );
        const { functions } = analyze(profile);
        const name = (id: number | null) => (id === null ? null : functions[id]?.name);

        expect(functions.map((row) => row.name.split(' ')[0])).toEqual(['include', 'b', 'c', 'late']);
        expect(functions[0]?.callees.map((call) => name(call.callee))).toEqual(['b', 'c', 'late']);
        expect(functions[1]?.callers.map((call) => name(call.caller)?.split(' ')[0])).toEqual(['include', 'c']);
        expect(functions[3]?.callers.map((call) => name(call.caller)?.split(' ')[0])).toEqual(['b', 'include']);
    });
});

describe('analyze', () => {
    it('counts the outermost calls of a recursion only, per function and per pair', () => {
        const table = analyze(
            readProfile(
                profileText(
                    [
                        ['f', null, 0],
                        ['g', null, 0],
                    ],
                    [
                        [-1, 0, 1, 10, 1, 1],
                        [0, 1, 1, 20, -9, 2],
                        [1, 0, 2, 30, 1, 3],
                        [2, 1, 3, 40, 1, 4],
                    ],
                ),
            ),
        ).functions;
        const [f, g] = table;

        expect(f).toMatchObject({ calls: 3, self: { time: 40, memory: 2, peak: 4 }, timePerCall: 100 / 3 });
        expect(f?.inclusive).toEqual({ time: 100, memory: -6, peak: 10 });
        expect(g?.inclusive).toEqual({ time: 90, memory: -7, peak: 9 });
        expect(f?.callers).toEqual([
            { caller: null, callee: 0, calls: 1, inclusive: { time: 100, memory: -6, peak: 10 } },
            { caller: 1, callee: 0, calls: 2, inclusive: { time: 70, memory: 2, peak: 7 } },
        ]);
        expect(f?.callees).toEqual([{ caller: 0, callee: 1, calls: 4, inclusive: { time: 90, memory: -7, peak: 9 } }]);
    });

    it('keeps apart entries that differ in name, file or line, and leaves out the ones without a node', () => {
        const table = analyze(
            readProfile(
                profileText(
                    [
                        ['f', 'a', 1],
                        ['f', 'a', 2],
                        ['f', 'b', 1],
                        ['f', null, 1],
                        ['g', 'a', 1],
                        ['dropped', null, 0],
                        ['f', 'a', 1],
                    ],
                    [0, 1, 2, 3, 4, 6].map((entry): Node => [-1, entry, 1, 1, 0, 0]),
                ),
            ),
        ).functions;

        expect(table.map((row) => [row.name, row.file, row.line, row.calls])).toEqual([
            ['f', 'a', 1, 2],
            ['f', 'a', 2, 1],
            ['f', 'b', 1, 1],
            ['f', null, 1, 1],
            ['g', 'a', 1, 1],
        ]);
    });

    it.each(Array.from({ length: 200 }, (_, index) => index + 1))('matches a naive calculation, seed %i', (seed) => {
        const random = seeded(seed);
        const entries = Array.from({ length: 1 + random(8) }, (): Entry => [`f${random(4)}`, null, random(2)]);
        const nodes = Array.from(
            { length: random(60) },
            (_, index): Node => [
                random(4) === 0 ? -1 : random(index + 1) - 1,
                random(entries.length),
                1 + random(5),
                random(100),
                random(200) - 100,
                random(50),
            ],
        );
        const profile = trace(profileText(entries, nodes, [random(9), random(9) - 4, random(9)]));
        const result = analyze(profile);

        const key = (index: number): string => JSON.stringify(entries[profile.nodes[index]?.function ?? -1]);
        const lineage = (index: number): number[] =>
            index === -1 ? [] : [index, ...lineage(profile.nodes[index]?.parent ?? -1)];
        const all = profile.nodes.map((_, index) => index);
        const inclusive = all.map((index) => sum(profile.nodes.filter((_, other) => lineage(other).includes(index))));
        const caller = (index: number): string | null => {
            const parent = profile.nodes[index]?.parent ?? -1;
            return parent === -1 ? null : key(parent);
        };
        const figures = (matches: (index: number) => boolean): { calls: number; inclusive: Figures } => ({
            calls: all.filter(matches).reduce((total, index) => total + (profile.nodes[index]?.calls ?? 0), 0),
            inclusive: sum(
                all
                    .filter((index) => matches(index) && !lineage(index).slice(1).some(matches))
                    .map((index) => inclusive[index] as Figures),
            ),
        });

        expect(result.nodes).toEqual(inclusive);
        const top = sum(result.nodes.filter((_, index) => profile.nodes[index]?.parent === -1));
        const self = sum(profile.nodes);
        expect(self.time + profile.outside.time).toBe(profile.time);
        expect(top).toEqual(self);
        result.nodes.forEach((node, index) => {
            expect(node.time).toBeGreaterThanOrEqual(profile.nodes[index]?.time ?? 0);
        });

        const names = result.functions.map((row) => JSON.stringify([row.name, row.file, row.line]));
        expect(names.toSorted()).toEqual([...new Set(all.map(key))].toSorted());

        result.functions.forEach((row, id) => {
            const own = (index: number): boolean => key(index) === names[id];
            expect({ calls: row.calls, inclusive: row.inclusive }).toEqual(figures(own));
            expect(row.self).toEqual(sum(profile.nodes.filter((_, index) => own(index))));
            expect(row.inclusive.time).toBeGreaterThanOrEqual(row.self.time);
            expect(row.inclusive.time).toBeLessThanOrEqual(profile.time);
            expect(row.timePerCall).toBe(row.inclusive.time / row.calls);

            const pair = (call: Call): void => {
                const from = call.caller === null ? null : names[call.caller];
                const matches = (index: number): boolean => key(index) === names[call.callee] && caller(index) === from;
                expect({ calls: call.calls, inclusive: call.inclusive }).toEqual(figures(matches));
            };
            row.callers.forEach(pair);
            row.callees.forEach(pair);

            expect(row.callers.map((call) => (call.caller === null ? null : names[call.caller])).toSorted()).toEqual(
                [...new Set(all.filter(own).map(caller))].toSorted(),
            );
            expect(row.callees.map((call) => names[call.callee]).toSorted()).toEqual(
                [...new Set(all.filter((index) => caller(index) === names[id]).map(key))].toSorted(),
            );
        });
    });
});
