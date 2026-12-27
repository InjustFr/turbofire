import { describe, expect, expectTypeOf, it } from 'vitest';
import {
    analyze,
    ProfileError,
    readProfile,
    type Profile,
    type SampleAnalysis,
    type SampleCall,
    type SampleFunctionRow,
    type SampleProfile,
} from '../src/index.ts';
import { NODE_PROFILE } from './node-profile.ts';
import { PHP_SAMPLE_PROFILE } from './php-profile.ts';

const valid = {
    format: 'turbofire/1',
    runtime: 'node',
    runtimeVersion: '22.16.0',
    mode: 'sample',
    createdAt: 1,
    label: 'secret-label',
    time: 100,
    idle: 7,
    timeInterval: 1000000,
    memoryInterval: 32768,
    counts: true,
    outside: [10, 1],
    functions: [
        ['f', null, 1, 2],
        ['g', null, 1, 3],
        ['unseen', null, 9, 5],
        ['g', null, 1, null],
    ],
    nodes: [
        [-1, 0, 20, 100],
        [0, 1, 30, 200],
        [1, 0, 40, 300],
        [-1, 3, 0, 0],
    ],
};

function refusal(change: object): string {
    try {
        readProfile(JSON.stringify({ ...valid, ...change }));
    } catch (error) {
        expect(error).toBeInstanceOf(ProfileError);
        return (error as ProfileError).message;
    }
    throw new Error('the profile was accepted');
}

function sample(text: string): SampleProfile {
    const profile = readProfile(text);
    if (profile.mode !== 'sample') throw new Error('not a sample');
    return profile;
}

describe('a sample profile', () => {
    it('reads a profile written by the Node agent', () => {
        const profile = sample(NODE_PROFILE);
        const rows = analyze(profile).functions;

        expect(profile.counts).toBe(true);
        expect(rows.find((row) => row.name === 'fib')?.calls).toBe(92_735 + 57_314);
        expect(rows.find((row) => row.name === 'build')?.calls).toBe(1);
    });

    it('reads a profile written by the PHP extension, with null for what PHP does not measure', () => {
        const profile = sample(PHP_SAMPLE_PROFILE);
        const rows = analyze(profile).functions;

        expect(profile).toMatchObject({ memoryInterval: null, estimatedIdle: null, droppedSamples: 0 });
        expect(profile.outside.estimatedMemory).toBeNull();
        expect(rows.find((row) => row.name === 'page')).toMatchObject({
            calls: null,
            self: { estimatedTime: 0, estimatedMemory: null },
            inclusive: { estimatedTime: 10733833, estimatedMemory: null },
        });
        expect(rows.find((row) => row.name === 'md5')?.callers[0]?.inclusive.estimatedMemory).toBeNull();
    });

    it('gives null for dropped samples when the profile does not count them', () => {
        expect(sample(NODE_PROFILE).droppedSamples).toBeNull();
    });

    it('estimates each function once through recursion, and keeps unsampled counts', () => {
        const [f, g, unseen] = analyze(sample(JSON.stringify(valid))).functions;

        expect(f).toEqual(
            expect.objectContaining({
                calls: 2,
                self: { estimatedTime: 60, estimatedMemory: 400 },
                inclusive: { estimatedTime: 90, estimatedMemory: 600 },
            }),
        );
        expect(f?.callers.map((call) => call.inclusive.estimatedTime)).toEqual([90, 40]);
        expect(f?.callees.map((call) => call.inclusive.estimatedTime)).toEqual([70]);
        expect(g?.calls).toBeNull();
        expect(unseen).toMatchObject({ name: 'unseen', calls: 5, self: { estimatedTime: 0 } });
    });

    it('accepts a profile that no sample landed in', () => {
        const empty = { ...valid, time: 0, outside: [0, 0], functions: [], nodes: [], counts: false };

        expect(analyze(sample(JSON.stringify(empty)))).toEqual({ nodes: [], functions: [] });
    });

    it.each<[object, string]>([
        [{ counts: 1 }, 'counts: expected a boolean'],
        [{ counts: false }, 'functions[0] calls: expected null, as counts are off'],
        [{ idle: -1 }, 'idle: expected a non-negative exact integer'],
        [{ timeInterval: 0 }, 'timeInterval: expected an exact integer of at least 1'],
        [{ memoryInterval: undefined }, 'memoryInterval: expected an exact integer of at least 1'],
        [{ memoryInterval: null }, 'outside memory: expected null, as memoryInterval is null'],
        [{ memoryInterval: null, outside: [10, null] }, 'nodes[0] self memory: expected null, as memoryInterval is null'],
        [{ outside: [10, null] }, 'outside memory: expected a non-negative exact integer'],
        [{ nodes: [[-1, 0, 1, null]] }, 'nodes[0] self memory: expected a non-negative exact integer'],
        [{ droppedSamples: null }, 'droppedSamples: expected a non-negative exact integer'],
        [{ outside: [10, 1, 0] }, 'outside: expected an array of 2 figures'],
        [{ outside: [-1, 1] }, 'outside time: expected a non-negative exact integer'],
        [{ functions: [['secret', null, 1]] }, 'functions[0]: expected an array [name, file, line, calls]'],
        [{ functions: [['secret', null, 1, 0]] }, 'functions[0] calls: expected null or an exact integer of at least 1'],
        [{ nodes: [[-1, 0, 1]] }, 'nodes[0]: expected an array of 4 figures'],
        [{ nodes: [[0, 0, 1, 1]] }, 'nodes[0] parent: expected -1 or an earlier node'],
        [{ nodes: [[-1, 9, 1, 1]] }, 'nodes[0] function: expected an index of functions'],
        [{ nodes: [[-1, 0, -1, 1]] }, 'nodes[0] self time: expected a non-negative exact integer'],
        [{ nodes: [[-1, 0, 1, -1]] }, 'nodes[0] self memory: expected a non-negative exact integer'],
        [{ time: 101 }, 'time: the self times plus the outside time do not equal it'],
    ])('refuses %j', (change, message) => {
        expect(refusal(change)).toBe(message);
    });

    it('has no lines unless the profile holds them, and leaves every figure alone when it does', () => {
        const without = sample(JSON.stringify(valid));
        const lines = [[0, 10, [[3, 4, true, ['primes', 3]], [7, 6, false, null]]]];
        const withLines = sample(JSON.stringify({ ...valid, lines }));
        const bare = (profile: SampleProfile) => analyze(profile).functions.map(({ own, ...row }) => [own === null, row]);

        expect(without.lines).toEqual([]);
        expect(analyze(without).functions.map((row) => row.own)).toEqual([null, null, null]);
        expect(bare(withLines).map(([, row]) => row)).toEqual(bare(without).map(([, row]) => row));
        expect(analyze(withLines).functions[0]?.own).toEqual({
            samples: 10,
            lines: [
                { line: 7, samples: 6, outside: false, possible: null },
                { line: 3, samples: 4, outside: true, possible: { name: 'primes', line: 3 } },
            ],
        });
    });

    it('adds up the lines of functions merged into one, and keeps 5', () => {
        const line = (at: number, samples: number) => [at, samples, false, null];
        const lines = [
            [1, 20, [line(1, 9), line(2, 5), line(3, 3), line(4, 2), line(5, 1)]],
            [3, 10, [line(2, 6), line(6, 4)]],
        ];
        const merged = analyze(sample(JSON.stringify({ ...valid, lines }))).functions[1]?.own;

        expect(merged?.samples).toBe(30);
        expect(merged?.lines.map(({ line: at, samples }) => [at, samples])).toEqual([[2, 11], [1, 9], [6, 4], [3, 3], [4, 2]]);
    });

    it.each<[unknown, string]>([
        [{}, 'lines: expected an array'],
        [[[0, 1]], 'lines[0]: expected an array [function, samples, lines]'],
        [[[4, 1, []]], 'lines[0] function: expected an index of functions'],
        [[[0, 1, []], [0, 1, []]], 'lines[1] function: expected a function not listed before'],
        [[[0, 0, []]], 'lines[0] samples: expected an exact integer of at least 1'],
        [[[0, 1, 2]], 'lines[0] lines: expected an array'],
        [[[0, 1, [[1, 1, false]]]], 'lines[0] lines[0]: expected an array [line, samples, outside, possible]'],
        [[[0, 1, [[0, 1, false, null]]]], 'lines[0] lines[0] line: expected an exact integer of at least 1'],
        [[[0, 1, [[1, 0.5, false, null]]]], 'lines[0] lines[0] samples: expected an exact integer of at least 1'],
        [[[0, 1, [[1, 1, 1, null]]]], 'lines[0] lines[0] outside: expected a boolean'],
        [[[0, 1, [[1, 1, false, ['f', 1]]]]], 'lines[0] lines[0] possible: expected null, as the line is not outside'],
        [[[0, 1, [[1, 1, true, 'f']]]], 'lines[0] lines[0] possible: expected null or an array [name, line]'],
        [[[0, 1, [[1, 1, true, [1, 1]]]]], 'lines[0] lines[0] possible name: expected a string'],
        [[[0, 1, [[1, 1, true, ['f', 0]]]]], 'lines[0] lines[0] possible line: expected an exact integer of at least 1'],
        [[[0, 1, [[1, 1, false, null], [2, 1, false, null]]]], 'lines[0] lines: expected no more samples than the total of the function'],
    ])('refuses the lines %j', (lines, message) => {
        expect(refusal({ lines })).toBe(message);
    });

    it('cannot be read as exact without checking its mode, as far as the types go', () => {
        expectTypeOf<Profile>().not.toHaveProperty('time');
        expectTypeOf<Profile>().not.toHaveProperty('peakMemory');
        expectTypeOf<SampleProfile['nodes'][number]>().not.toHaveProperty('time');
        expectTypeOf<SampleProfile['nodes'][number]>().not.toHaveProperty('memory');
        expectTypeOf<SampleProfile['nodes'][number]>().not.toHaveProperty('calls');
        expectTypeOf<SampleFunctionRow['self']>().not.toHaveProperty('time');
        expectTypeOf<SampleCall>().not.toHaveProperty('calls');
        expectTypeOf<SampleProfile['estimatedIdle']>().toEqualTypeOf<number | null>();
        expectTypeOf<SampleProfile['memoryInterval']>().toEqualTypeOf<number | null>();
        expectTypeOf<SampleProfile['droppedSamples']>().toEqualTypeOf<number | null>();
        expectTypeOf<SampleFunctionRow['self']['estimatedMemory']>().toEqualTypeOf<number | null>();
        expectTypeOf<SampleFunctionRow['calls']>().toEqualTypeOf<number | null>();
        expectTypeOf<SampleAnalysis['functions'][number]>().not.toHaveProperty('timePerCall');
    });
});
