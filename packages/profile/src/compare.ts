import { analyze, type Call, type FunctionRow } from './analyze.ts';
import { ProfileError, type Profile, type ProfileFunction, type TraceProfile } from './read.ts';

export interface Change {
    before: number | null;
    after: number | null;
    difference: number;
}

export interface TimeChange extends Change {
    possibleNoise: boolean;
}

export type Status = 'new' | 'gone' | 'both';

export interface CallerChange {
    caller: number | null;
    status: Status;
    calls: Change;
    inclusiveTime: TimeChange;
}

export interface FunctionChange {
    name: string;
    file: string | null;
    status: Status;
    lineBefore: number | null;
    lineAfter: number | null;
    groupedBefore: number;
    groupedAfter: number;
    calls: Change;
    selfTime: TimeChange;
    inclusiveTime: TimeChange;
    timePerCall: Change;
    selfMemory: Change;
    selfPeak: Change;
    callers: CallerChange[];
}

export interface Comparison {
    time: TimeChange;
    peakMemory: Change;
    calls: Change;
    functionCount: Change;
    functions: FunctionChange[];
    droppedCalls: { before: number; after: number };
    labelsDiffer: boolean;
    versionsDiffer: boolean;
    pathsDiffer: boolean;
}

export const LINE_NUMBERS = /:\d+(?=\})|\(\d+\)(?= : eval\(\)'d code)|:\d+\$[0-9a-f]+/g;

interface Found {
    row: FunctionRow;
    line: number;
    grouped: number;
}

interface Side {
    rows: FunctionRow[];
    found: Map<string, Found>;
}

function key({ name, file }: ProfileFunction): string {
    return file === null ? `:${name}` : `${name.length}:${name}${file}`;
}

function at<T>(list: T[], index: number): T {
    return list[index] as T;
}

function side(profile: TraceProfile): Side {
    const functions = profile.functions.map(({ name, file }) => ({
        name: name.replace(LINE_NUMBERS, ''),
        file: file === null ? null : file.replace(LINE_NUMBERS, ''),
        line: 0,
    }));
    const { functions: rows } = analyze({ ...profile, functions });
    const found = new Map(rows.map((row) => [key(row), { row, line: Number.MAX_SAFE_INTEGER, grouped: 0 }]));
    const seen = new Set<string>();
    for (const index of new Set(profile.nodes.map((node) => node.function))) {
        const real = at(profile.functions, index);
        const exact = `${real.line}:${key(real)}`;
        if (seen.has(exact)) continue;
        seen.add(exact);
        const group = found.get(key(at(functions, index))) as Found;
        group.line = Math.min(group.line, real.line);
        group.grouped++;
    }
    return { rows, found };
}

function change(before: number | null, after: number | null): Change {
    return { before, after, difference: (after ?? 0) - (before ?? 0) };
}

function status(before: unknown, after: unknown): Status {
    return before === undefined ? 'new' : after === undefined ? 'gone' : 'both';
}

export function compare(before: Profile, after: Profile): Comparison {
    if (before.runtime !== after.runtime) {
        throw new ProfileError(`runtime: ${before.runtime} and ${after.runtime} do not compare`);
    }
    if (before.mode !== after.mode) throw new ProfileError(`mode: ${before.mode} and ${after.mode} do not compare`);
    if (before.mode !== 'trace' || after.mode !== 'trace') {
        throw new ProfileError('mode: sampled profiles cannot be compared yet');
    }

    const largerTotal = Math.max(before.time, after.time);
    const time = (first: number | null, second: number | null): TimeChange => {
        const { difference } = change(first, second);
        const size = Math.abs(difference);
        const possibleNoise = size * 4 < Math.min(first ?? 0, second ?? 0) || size * 100 < largerTotal;
        return { before: first, after: second, difference, possibleNoise };
    };

    const old = side(before);
    const young = side(after);
    const keys = [...new Set([...young.found.keys(), ...old.found.keys()])];
    const indexOfKey = new Map(keys.map((name, index) => [name, index]));

    const callersOf = ({ rows }: Side, found: Found | undefined): Map<number | null, Call> =>
        new Map(
            (found?.row.callers ?? []).map((call) => [
                call.caller === null ? null : (indexOfKey.get(key(at(rows, call.caller))) as number),
                call,
            ]),
        );

    const functions = keys.map((name): FunctionChange => {
        const first = old.found.get(name);
        const second = young.found.get(name);
        const { row } = (second ?? first) as Found;
        const figure = (of: (row: FunctionRow) => number): Change =>
            change(first ? of(first.row) : null, second ? of(second.row) : null);
        const firstCallers = callersOf(old, first);
        const secondCallers = callersOf(young, second);
        return {
            name: row.name,
            file: row.file,
            status: status(first, second),
            lineBefore: first?.line ?? null,
            lineAfter: second?.line ?? null,
            groupedBefore: first?.grouped ?? 0,
            groupedAfter: second?.grouped ?? 0,
            calls: figure((found) => found.calls),
            selfTime: time(first?.row.self.time ?? null, second?.row.self.time ?? null),
            inclusiveTime: time(first?.row.inclusive.time ?? null, second?.row.inclusive.time ?? null),
            timePerCall: figure((found) => found.timePerCall),
            selfMemory: figure((found) => found.self.memory),
            selfPeak: figure((found) => found.self.peak),
            callers: [...new Set([...secondCallers.keys(), ...firstCallers.keys()])].map((caller) => {
                const was = firstCallers.get(caller);
                const is = secondCallers.get(caller);
                return {
                    caller,
                    status: status(was, is),
                    calls: change(was?.calls ?? null, is?.calls ?? null),
                    inclusiveTime: time(was?.inclusive.time ?? null, is?.inclusive.time ?? null),
                };
            }),
        };
    });

    const calls = ({ rows }: Side): number => rows.reduce((total, row) => total + row.calls, 0);
    const filed = ({ rows }: Side): boolean => rows.some((row) => row.file !== null);

    return {
        time: time(before.time, after.time),
        peakMemory: change(before.peakMemory, after.peakMemory),
        calls: change(calls(old), calls(young)),
        functionCount: change(old.rows.length, young.rows.length),
        functions,
        droppedCalls: { before: before.droppedCalls, after: after.droppedCalls },
        labelsDiffer: before.label !== after.label,
        versionsDiffer: before.runtimeVersion !== after.runtimeVersion,
        pathsDiffer: filed(old) && filed(young) && !functions.some((entry) => entry.status === 'both' && entry.file !== null),
    };
}
