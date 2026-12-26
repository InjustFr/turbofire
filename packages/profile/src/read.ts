export interface Figures {
    time: number;
    memory: number;
    peak: number;
}

export interface ProfileFunction {
    name: string;
    file: string | null;
    line: number;
}

export interface ProfileNode extends Figures {
    parent: number;
    function: number;
    calls: number;
}

export interface Profile {
    format: 'turbofire/1';
    runtime: string;
    runtimeVersion: string;
    mode: 'trace';
    createdAt: number;
    label: string;
    time: number;
    peakMemory: number;
    droppedCalls: number;
    outside: Figures;
    functions: ProfileFunction[];
    nodes: ProfileNode[];
}

export class ProfileError extends Error {
    override readonly name = 'ProfileError';
}

const NATURAL = 'a non-negative exact integer';

function refuse(place: string, expected: string): never {
    throw new ProfileError(`${place}: expected ${expected}`);
}

function isInteger(value: unknown, min = -Number.MAX_SAFE_INTEGER): value is number {
    return typeof value === 'number' && Number.isSafeInteger(value) && value >= min;
}

function isTuple(value: unknown, length: number): value is unknown[] {
    return Array.isArray(value) && value.length === length;
}

function parse(text: string): Partial<Record<string, unknown>> {
    let data: unknown;
    try {
        data = JSON.parse(text);
    } catch {
        throw new ProfileError('not a profile: the text is not valid JSON');
    }
    if (typeof data !== 'object' || data === null || Array.isArray(data)) {
        throw new ProfileError('not a profile: the JSON is not an object');
    }
    return data;
}

function string(data: Partial<Record<string, unknown>>, field: string): string {
    const value = data[field];
    return typeof value === 'string' ? value : refuse(field, 'a string');
}

function natural(data: Partial<Record<string, unknown>>, field: string): number {
    const value = data[field];
    return isInteger(value, 0) ? value : refuse(field, NATURAL);
}

function list(data: Partial<Record<string, unknown>>, field: string): unknown[] {
    const value = data[field];
    return Array.isArray(value) ? value : refuse(field, 'an array');
}

function readOutside(value: unknown): Figures {
    if (!isTuple(value, 3)) refuse('outside', 'an array of 3 figures');
    const [time, memory, peak] = value;
    if (!isInteger(time, 0)) refuse('outside time', NATURAL);
    if (!isInteger(memory)) refuse('outside memory', 'an exact integer');
    if (!isInteger(peak, 0)) refuse('outside peak', NATURAL);
    return { time, memory, peak };
}

function readFunction(value: unknown, index: number): ProfileFunction {
    if (!isTuple(value, 3)) refuse(`functions[${index}]`, 'an array [name, file, line]');
    const [name, file, line] = value;
    if (typeof name !== 'string') refuse(`functions[${index}] name`, 'a string');
    if (file !== null && typeof file !== 'string') refuse(`functions[${index}] file`, 'a string or null');
    if (!isInteger(line, 0)) refuse(`functions[${index}] line`, NATURAL);
    return { name, file, line };
}

function readNode(value: unknown, index: number, functions: number): ProfileNode {
    if (!isTuple(value, 6)) refuse(`nodes[${index}]`, 'an array of 6 figures');
    const [parent, fn, calls, time, memory, peak] = value;
    if (!isInteger(parent, -1) || parent >= index) refuse(`nodes[${index}] parent`, '-1 or an earlier node');
    if (!isInteger(fn, 0) || fn >= functions) refuse(`nodes[${index}] function`, 'an index of functions');
    if (!isInteger(calls, 1)) refuse(`nodes[${index}] calls`, 'an exact integer of at least 1');
    if (!isInteger(time, 0)) refuse(`nodes[${index}] self time`, NATURAL);
    if (!isInteger(memory)) refuse(`nodes[${index}] self memory`, 'an exact integer');
    if (!isInteger(peak, 0)) refuse(`nodes[${index}] self peak growth`, NATURAL);
    return { parent, function: fn, calls, time, memory, peak };
}

function checkSums({ time, outside, nodes }: Profile): void {
    let times = outside.time;
    let memories = Math.abs(outside.memory);
    let peaks = outside.peak;
    let calls = 0;
    for (const node of nodes) {
        times += node.time;
        memories += Math.abs(node.memory);
        peaks += node.peak;
        calls += node.calls;
    }
    if (Math.max(times, memories, peaks, calls) > Number.MAX_SAFE_INTEGER) {
        throw new ProfileError('nodes: figures too large to be added exactly');
    }
    if (times !== time) {
        throw new ProfileError('time: the self times plus the outside time do not equal it');
    }
}

export function readProfile(text: string): Profile {
    const data = parse(text);
    if (data['format'] !== 'turbofire/1') {
        throw new ProfileError('format: this format is not supported, expected turbofire/1');
    }
    if (data['mode'] !== 'trace') {
        throw new ProfileError('mode: this mode is not supported, expected trace');
    }
    const header = {
        format: 'turbofire/1' as const,
        runtime: string(data, 'runtime'),
        runtimeVersion: string(data, 'runtimeVersion'),
        mode: 'trace' as const,
        createdAt: natural(data, 'createdAt'),
        label: string(data, 'label'),
        time: natural(data, 'time'),
        peakMemory: natural(data, 'peakMemory'),
        droppedCalls: natural(data, 'droppedCalls'),
        outside: readOutside(data['outside']),
    };
    const functions = list(data, 'functions').map(readFunction);
    const nodes = list(data, 'nodes').map((node, index) => readNode(node, index, functions.length));
    const profile: Profile = { ...header, functions, nodes };
    checkSums(profile);
    return profile;
}
