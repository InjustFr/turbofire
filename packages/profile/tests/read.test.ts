import { describe, expect, it } from 'vitest';
import { analyze, ProfileError, readProfile } from '../src/index.ts';
import { PHP_PROFILE } from './php-profile.ts';

const valid = {
    format: 'turbofire/1',
    runtime: 'php',
    runtimeVersion: '8.5.0',
    mode: 'trace',
    createdAt: 1,
    label: 'secret-label',
    time: 10,
    peakMemory: 100,
    droppedCalls: 2,
    outside: [4, -1, 0],
    functions: [['secretName', '/app/secret.php', 3]],
    nodes: [[-1, 0, 1, 6, -5, 7]],
};

function refusal(text: string): string {
    try {
        readProfile(text);
    } catch (error) {
        expect(error).toBeInstanceOf(ProfileError);
        return (error as ProfileError).message;
    }
    throw new Error('the profile was accepted');
}

function changed(change: object): string {
    return JSON.stringify({ ...valid, ...change });
}

const node = (figures: unknown[]): object => ({ nodes: [figures] });

describe('readProfile', () => {
    it('reads a profile written by the PHP extension', () => {
        const file = JSON.parse(PHP_PROFILE) as typeof valid;
        const profile = readProfile(PHP_PROFILE);
        if (profile.mode !== 'trace') throw new Error('not a trace');
        const { outside, functions, nodes, ...header } = profile;

        expect(file).toMatchObject(header);
        expect([outside.time, outside.memory, outside.peak]).toEqual(file.outside);
        expect(functions.map(({ name, file: path, line }) => [name, path, line])).toEqual(file.functions);
        expect(nodes.map((n) => [n.parent, n.function, n.calls, n.time, n.memory, n.peak])).toEqual(file.nodes);
    });

    it('merges the entries of a file included three times', () => {
        const table = analyze(readProfile(PHP_PROFILE)).functions;

        expect(table.map((row) => row.name)).toEqual([
            'include /app/run.php',
            'include /app/lib.php',
            '{closure:/app/lib.php:2}',
            'fib',
            'A::__callStatic',
            'str_repeat',
        ]);
        expect(table.map((row) => row.calls)).toEqual([1, 3, 3, 5, 1, 1]);
    });

    it.each(['', '{"format":"turbofire/1",', 'secret'])('refuses %j', (text) => {
        expect(refusal(text)).toBe('not a profile: the text is not valid JSON');
    });

    it.each(['[]', 'null', '1', '"secret"'])('refuses %j', (text) => {
        expect(refusal(text)).toBe('not a profile: the JSON is not an object');
    });

    it.each<[object, string]>([
        [{ format: 'secret/2' }, 'format: this format is not supported, expected turbofire/1'],
        [{ format: undefined }, 'format: this format is not supported, expected turbofire/1'],
        [{ mode: 'secret' }, 'mode: this mode is not supported, expected trace or sample'],
        [{ runtime: 1 }, 'runtime: expected a string'],
        [{ runtimeVersion: undefined }, 'runtimeVersion: expected a string'],
        [{ label: null }, 'label: expected a string'],
        [{ createdAt: '1' }, 'createdAt: expected a non-negative exact integer'],
        [{ time: 1.5 }, 'time: expected a non-negative exact integer'],
        [{ peakMemory: -1 }, 'peakMemory: expected a non-negative exact integer'],
        [{ droppedCalls: 2 ** 53 }, 'droppedCalls: expected a non-negative exact integer'],
        [{ outside: [4, 0] }, 'outside: expected an array of 3 figures'],
        [{ outside: [-4, 0, 0] }, 'outside time: expected a non-negative exact integer'],
        [{ outside: [4, 0.5, 0] }, 'outside memory: expected an exact integer'],
        [{ outside: [4, 0, -1] }, 'outside peak: expected a non-negative exact integer'],
        [{ functions: {} }, 'functions: expected an array'],
        [{ functions: [['secret', null]] }, 'functions[0]: expected an array [name, file, line]'],
        [{ functions: [[null, null, 0]] }, 'functions[0] name: expected a string'],
        [{ functions: [['secret', 1, 0]] }, 'functions[0] file: expected a string or null'],
        [{ functions: [['secret', null, -1]] }, 'functions[0] line: expected a non-negative exact integer'],
        [{ nodes: undefined }, 'nodes: expected an array'],
        [node([-1, 0, 1, 6, 0]), 'nodes[0]: expected an array of 6 figures'],
        [node([0, 0, 1, 6, 0, 0]), 'nodes[0] parent: expected -1 or an earlier node'],
        [node([-2, 0, 1, 6, 0, 0]), 'nodes[0] parent: expected -1 or an earlier node'],
        [node([-1, 1, 1, 6, 0, 0]), 'nodes[0] function: expected an index of functions'],
        [node([-1, 0, 0, 6, 0, 0]), 'nodes[0] calls: expected an exact integer of at least 1'],
        [node([-1, 0, 1, -6, 0, 0]), 'nodes[0] self time: expected a non-negative exact integer'],
        [node([-1, 0, 1, 6, '0', 0]), 'nodes[0] self memory: expected an exact integer'],
        [node([-1, 0, 1, 6, 0, -1]), 'nodes[0] self peak growth: expected a non-negative exact integer'],
        [{ time: 11 }, 'time: the self times plus the outside time do not equal it'],
        [node([-1, 0, 1, 6, Number.MAX_SAFE_INTEGER, 0]), 'nodes: figures too large to be added exactly'],
        [node([-1, 0, 1, 6, -Number.MAX_SAFE_INTEGER, 0]), 'nodes: figures too large to be added exactly'],
        [
            {
                nodes: [
                    [-1, 0, Number.MAX_SAFE_INTEGER, 6, 0, 0],
                    [-1, 0, 1, 0, 0, 0],
                ],
            },
            'nodes: figures too large to be added exactly',
        ],
        [
            {
                nodes: [
                    [-1, 0, 1, 6, 0, Number.MAX_SAFE_INTEGER],
                    [-1, 0, 1, 0, 0, 1],
                ],
            },
            'nodes: figures too large to be added exactly',
        ],
    ])('refuses %j', (change, message) => {
        expect(refusal(changed(change))).toBe(message);
    });

    it('accepts hostile names, unknown fields and a profile without nodes', () => {
        const names = ['__proto__', 'constructor', 'toString', 'a\n"b'];
        const profile = readProfile(
            changed({
                extra: true,
                functions: names.map((name) => [name, null, 0]),
                nodes: names.map((_, index) => [-1, index, 1, index === 0 ? 6 : 0, 0, 0]),
            }),
        );

        expect(analyze(profile).functions.map((row) => row.name)).toEqual(names);
        expect(analyze(readProfile(changed({ time: 4, nodes: [] })))).toEqual({ nodes: [], functions: [] });
    });
});
