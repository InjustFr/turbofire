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

export interface Estimate {
    estimatedTime: number;
    estimatedMemory: number | null;
}

export interface SampleFunction extends ProfileFunction {
    calls: number | null;
}

export interface SampleNode extends Estimate {
    parent: number;
    function: number;
}

export interface OwnLine {
    line: number;
    samples: number;
    outside: boolean;
    possible: { name: string; line: number } | null;
}

export interface OwnLines {
    samples: number;
    lines: OwnLine[];
}

export interface FunctionLines extends OwnLines {
    function: number;
}

interface Header {
    format: 'turbofire/1';
    runtime: string;
    runtimeVersion: string;
    createdAt: number;
    label: string;
}

export interface SampleProfile extends Header {
    mode: 'sample';
    estimatedTime: number;
    estimatedIdle: number | null;
    timeInterval: number;
    memoryInterval: number | null;
    counts: boolean;
    droppedSamples: number | null;
    outside: Estimate;
    functions: SampleFunction[];
    nodes: SampleNode[];
    lines: FunctionLines[];
}

export interface TraceProfile extends Header {
    mode: 'trace';
    time: number;
    peakMemory: number;
    droppedCalls: number;
    outside: Figures;
    functions: ProfileFunction[];
    nodes: ProfileNode[];
}

export type Profile = TraceProfile | SampleProfile;

export type Summary = Header & { time: number } & (
        | { mode: 'trace'; droppedCalls: number }
        | { mode: 'sample'; counts: boolean }
    );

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

function readLink(value: unknown[], index: number, functions: number): { parent: number; function: number } {
    const [parent, fn] = value;
    if (!isInteger(parent, -1) || parent >= index) refuse(`nodes[${index}] parent`, '-1 or an earlier node');
    if (!isInteger(fn, 0) || fn >= functions) refuse(`nodes[${index}] function`, 'an index of functions');
    return { parent, function: fn };
}

function readNode(value: unknown, index: number, functions: number): ProfileNode {
    if (!isTuple(value, 6)) refuse(`nodes[${index}]`, 'an array of 6 figures');
    const link = readLink(value, index, functions);
    const [, , calls, time, memory, peak] = value;
    if (!isInteger(calls, 1)) refuse(`nodes[${index}] calls`, 'an exact integer of at least 1');
    if (!isInteger(time, 0)) refuse(`nodes[${index}] self time`, NATURAL);
    if (!isInteger(memory)) refuse(`nodes[${index}] self memory`, 'an exact integer');
    if (!isInteger(peak, 0)) refuse(`nodes[${index}] self peak growth`, NATURAL);
    return { ...link, calls, time, memory, peak };
}

function checkSums({ time, outside, nodes }: TraceProfile): void {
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

function readSampleFunction(value: unknown, index: number, counts: boolean): SampleFunction {
    if (!isTuple(value, 4)) refuse(`functions[${index}]`, 'an array [name, file, line, calls]');
    const entry = readFunction(value.slice(0, 3), index);
    const calls = value[3];
    if (calls === null) return { ...entry, calls };
    if (!counts) refuse(`functions[${index}] calls`, 'null, as counts are off');
    if (!isInteger(calls, 1)) refuse(`functions[${index}] calls`, 'null or an exact integer of at least 1');
    return { ...entry, calls };
}

function estimate(time: unknown, memory: unknown, measured: boolean, place: string): Estimate {
    if (!isInteger(time, 0)) refuse(`${place} time`, NATURAL);
    if (!measured) {
        if (memory !== null) refuse(`${place} memory`, 'null, as memoryInterval is null');
        return { estimatedTime: time, estimatedMemory: null };
    }
    if (!isInteger(memory, 0)) refuse(`${place} memory`, NATURAL);
    return { estimatedTime: time, estimatedMemory: memory };
}

function readSampleNode(value: unknown, index: number, functions: number, measured: boolean): SampleNode {
    if (!isTuple(value, 4)) refuse(`nodes[${index}]`, 'an array of 4 figures');
    const link = readLink(value, index, functions);
    return { ...link, ...estimate(value[2], value[3], measured, `nodes[${index}] self`) };
}

function interval(data: Partial<Record<string, unknown>>, field: string): number {
    const value = data[field];
    return isInteger(value, 1) ? value : refuse(field, 'an exact integer of at least 1');
}

function checkEstimates({ estimatedTime, outside, functions, nodes }: SampleProfile): void {
    let times = outside.estimatedTime;
    let memories = outside.estimatedMemory ?? 0;
    for (const node of nodes) {
        times += node.estimatedTime;
        memories += node.estimatedMemory ?? 0;
    }
    const calls = functions.reduce((total, entry) => total + (entry.calls ?? 0), 0);
    if (Math.max(times, memories, calls) > Number.MAX_SAFE_INTEGER) {
        throw new ProfileError('nodes: figures too large to be added exactly');
    }
    if (times !== estimatedTime) {
        throw new ProfileError('time: the self times plus the outside time do not equal it');
    }
}

function readHeader(data: Partial<Record<string, unknown>>): Header {
    return {
        format: 'turbofire/1',
        runtime: string(data, 'runtime'),
        runtimeVersion: string(data, 'runtimeVersion'),
        createdAt: natural(data, 'createdAt'),
        label: string(data, 'label'),
    };
}

function readCounts(data: Partial<Record<string, unknown>>): boolean {
    const counts = data['counts'];
    return typeof counts === 'boolean' ? counts : refuse('counts', 'a boolean');
}

function positive(value: unknown, place: string): number {
    return isInteger(value, 1) ? value : refuse(place, 'an exact integer of at least 1');
}

function readPossible(value: unknown, outside: boolean, place: string): OwnLine['possible'] {
    if (value === null) return null;
    if (!outside) refuse(place, 'null, as the line is not outside');
    if (!isTuple(value, 2)) refuse(place, 'null or an array [name, line]');
    const [name, line] = value;
    if (typeof name !== 'string') refuse(`${place} name`, 'a string');
    return { name, line: positive(line, `${place} line`) };
}

function readOwnLine(value: unknown, place: string): OwnLine {
    if (!isTuple(value, 4)) refuse(place, 'an array [line, samples, outside, possible]');
    const [line, samples, outside, possible] = value;
    if (typeof outside !== 'boolean') refuse(`${place} outside`, 'a boolean');
    return {
        line: positive(line, `${place} line`),
        samples: positive(samples, `${place} samples`),
        outside,
        possible: readPossible(possible, outside, `${place} possible`),
    };
}

function readLines(value: unknown, functions: number): FunctionLines[] {
    if (value === undefined) return [];
    if (!Array.isArray(value)) refuse('lines', 'an array');
    const listed = new Set<number>();
    return value.map((entry: unknown, index): FunctionLines => {
        const place = `lines[${index}]`;
        if (!isTuple(entry, 3)) refuse(place, 'an array [function, samples, lines]');
        const [fn, total, own] = entry;
        if (!isInteger(fn, 0) || fn >= functions) refuse(`${place} function`, 'an index of functions');
        if (listed.has(fn)) refuse(`${place} function`, 'a function not listed before');
        listed.add(fn);
        const samples = positive(total, `${place} samples`);
        if (!Array.isArray(own)) refuse(`${place} lines`, 'an array');
        const lines = own.map((line: unknown, at) => readOwnLine(line, `${place} lines[${at}]`));
        if (lines.reduce((sum, line) => sum + line.samples, 0) > samples) {
            refuse(`${place} lines`, 'no more samples than the total of the function');
        }
        return { function: fn, samples, lines };
    });
}

function readSample(data: Partial<Record<string, unknown>>): SampleProfile {
    const header = readHeader(data);
    const counts = readCounts(data);
    const outside = data['outside'];
    if (!isTuple(outside, 2)) refuse('outside', 'an array of 2 figures');
    const memoryInterval = data['memoryInterval'] === null ? null : interval(data, 'memoryInterval');
    const measured = memoryInterval !== null;
    const figures = {
        estimatedTime: natural(data, 'time'),
        estimatedIdle: data['idle'] === null ? null : natural(data, 'idle'),
        timeInterval: interval(data, 'timeInterval'),
        memoryInterval,
        droppedSamples: data['droppedSamples'] === undefined ? null : natural(data, 'droppedSamples'),
        outside: estimate(outside[0], outside[1], measured, 'outside'),
    };
    const functions = list(data, 'functions').map((entry, index) => readSampleFunction(entry, index, counts));
    const nodes = list(data, 'nodes').map((node, index) => readSampleNode(node, index, functions.length, measured));
    const lines = readLines(data['lines'], functions.length);
    const profile: SampleProfile = { ...header, mode: 'sample', counts, ...figures, functions, nodes, lines };
    checkEstimates(profile);
    return profile;
}

function readTrace(data: Partial<Record<string, unknown>>): TraceProfile {
    const header = {
        ...readHeader(data),
        mode: 'trace' as const,
        time: natural(data, 'time'),
        peakMemory: natural(data, 'peakMemory'),
        droppedCalls: natural(data, 'droppedCalls'),
        outside: readOutside(data['outside']),
    };
    const functions = list(data, 'functions').map(readFunction);
    const nodes = list(data, 'nodes').map((node, index) => readNode(node, index, functions.length));
    const profile: TraceProfile = { ...header, functions, nodes };
    checkSums(profile);
    return profile;
}

function readMode(data: Partial<Record<string, unknown>>): Profile['mode'] {
    if (data['format'] !== 'turbofire/1') {
        throw new ProfileError('format: this format is not supported, expected turbofire/1');
    }
    const mode = data['mode'];
    if (mode !== 'trace' && mode !== 'sample') {
        throw new ProfileError('mode: this mode is not supported, expected trace or sample');
    }
    return mode;
}

export function readProfile(text: string): Profile {
    const data = parse(text);
    return readMode(data) === 'sample' ? readSample(data) : readTrace(data);
}

export function readSummary(text: string): Summary {
    const data = parse(text);
    const mode = readMode(data);
    const header = readHeader(data);
    const time = natural(data, 'time');
    return mode === 'trace'
        ? { ...header, mode, time, droppedCalls: natural(data, 'droppedCalls') }
        : { ...header, mode, time: time + natural(data, 'idle'), counts: readCounts(data) };
}
