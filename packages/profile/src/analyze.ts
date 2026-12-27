import type { Estimate, Figures, OwnLine, OwnLines, Profile, ProfileFunction, SampleProfile, TraceProfile } from './read.ts';

const LINES_KEPT = 5;

export interface Call {
    caller: number | null;
    callee: number;
    calls: number;
    inclusive: Figures;
}

export interface FunctionRow extends ProfileFunction {
    calls: number;
    self: Figures;
    inclusive: Figures;
    timePerCall: number;
    callers: Call[];
    callees: Call[];
}

export interface Analysis {
    nodes: Figures[];
    functions: FunctionRow[];
}

export interface SampleCall {
    caller: number | null;
    callee: number;
    inclusive: Estimate;
}

export interface SampleFunctionRow extends ProfileFunction {
    calls: number | null;
    self: Estimate;
    inclusive: Estimate;
    callers: SampleCall[];
    callees: SampleCall[];
    own: OwnLines | null;
}

export interface SampleAnalysis {
    nodes: Estimate[];
    functions: SampleFunctionRow[];
}

function at<T>(list: ArrayLike<T>, index: number): T {
    return list[index] as T;
}

function bump(counters: Int32Array, index: number, by: number): number {
    const before = at(counters, index);
    counters[index] = before + by;
    return before;
}

interface Link {
    parent: number;
    function: number;
}

interface Edge<F> {
    caller: number | null;
    callee: number;
    inclusive: F;
}

interface Row<F, C> extends ProfileFunction {
    self: F;
    inclusive: F;
    callers: C[];
    callees: C[];
}

interface Sums<F> {
    zero: () => F;
    add: (total: F, figures: F) => void;
}

const measured: Sums<Figures> = {
    zero: () => ({ time: 0, memory: 0, peak: 0 }),
    add(total, figures) {
        total.time += figures.time;
        total.memory += figures.memory;
        total.peak += figures.peak;
    },
};

function estimated(measured: boolean): Sums<Estimate> {
    return {
        zero: () => ({ estimatedTime: 0, estimatedMemory: measured ? 0 : null }),
        add(total, figures) {
            total.estimatedTime += figures.estimatedTime;
            if (total.estimatedMemory !== null) total.estimatedMemory += figures.estimatedMemory ?? 0;
        },
    };
}

function mergeFunctions<E extends ProfileFunction, R extends ProfileFunction>(
    functions: E[],
    nodes: Link[],
    create: (entry: E) => R,
): { rows: R[]; rowOfNode: Int32Array; rowOf: (entry: number) => number } {
    const rows: R[] = [];
    const rowOfKey = new Map<string, number>();
    const rowOfEntry = new Int32Array(functions.length).fill(-1);
    const rowOf = (entry: number): number => {
        let row = at(rowOfEntry, entry);
        if (row === -1) {
            const found = at(functions, entry);
            const key = JSON.stringify([found.name, found.file, found.line]);
            row = rowOfKey.get(key) ?? rows.length;
            if (row === rows.length) {
                rowOfKey.set(key, row);
                rows.push(create(found));
            }
            rowOfEntry[entry] = row;
        }
        return row;
    };
    const rowOfNode = new Int32Array(nodes.length);
    nodes.forEach((node, index) => {
        rowOfNode[index] = rowOf(node.function);
    });
    return { rows, rowOfNode, rowOf };
}

function walk<F, C extends Edge<F>>(
    nodes: Link[],
    rows: Row<F, C>[],
    rowOfNode: Int32Array,
    { zero, add }: Sums<F>,
    figures: (index: number) => F,
    createCall: (caller: number | null, callee: number) => C,
    visit: (index: number, row: Row<F, C>, call: C) => void,
): F[] {
    const inclusive = nodes.map((_, index) => {
        const own = zero();
        add(own, figures(index));
        return own;
    });
    const firstChild = new Int32Array(nodes.length).fill(-1);
    const nextSibling = new Int32Array(nodes.length);
    let firstTop = -1;
    for (let index = nodes.length - 1; index >= 0; index--) {
        const { parent } = at(nodes, index);
        if (parent === -1) {
            nextSibling[index] = firstTop;
            firstTop = index;
        } else {
            add(at(inclusive, parent), at(inclusive, index));
            nextSibling[index] = at(firstChild, parent);
            firstChild[parent] = index;
        }
    }

    const calls: C[] = [];
    const callOfPair = new Map<number, number>();
    const callOfNode = new Int32Array(nodes.length);
    const openFunctions = new Int32Array(rows.length);
    const openCalls = new Int32Array(nodes.length);

    const enter = (index: number): void => {
        const { parent } = at(nodes, index);
        const callee = at(rowOfNode, index);
        const caller = parent === -1 ? null : at(rowOfNode, parent);
        const row = at(rows, callee);
        const pair = (caller === null ? 0 : caller + 1) * rows.length + callee;
        let id = callOfPair.get(pair);
        if (id === undefined) {
            id = calls.length;
            callOfPair.set(pair, id);
            const created = createCall(caller, callee);
            calls.push(created);
        }
        const call = at(calls, id);
        callOfNode[index] = id;
        visit(index, row, call);
        add(row.self, figures(index));
        if (bump(openFunctions, callee, 1) === 0) add(row.inclusive, at(inclusive, index));
        if (bump(openCalls, id, 1) === 0) add(call.inclusive, at(inclusive, index));
    };

    const leave = (index: number): void => {
        bump(openFunctions, at(rowOfNode, index), -1);
        bump(openCalls, at(callOfNode, index), -1);
    };

    let index = firstTop;
    while (index !== -1) {
        enter(index);
        if (at(firstChild, index) !== -1) {
            index = at(firstChild, index);
            continue;
        }
        while (index !== -1) {
            leave(index);
            if (at(nextSibling, index) !== -1) {
                index = at(nextSibling, index);
                break;
            }
            index = at(nodes, index).parent;
        }
    }

    const listed = new Uint8Array(calls.length);
    for (const id of callOfNode) {
        if (listed[id]) continue;
        listed[id] = 1;
        const call = at(calls, id);
        at(rows, call.callee).callers.push(call);
        if (call.caller !== null) at(rows, call.caller).callees.push(call);
    }

    return inclusive;
}

function analyzeTrace({ functions, nodes }: TraceProfile): Analysis {
    const { rows, rowOfNode } = mergeFunctions(functions, nodes, ({ name, file, line }): FunctionRow => {
        const figures = { self: measured.zero(), inclusive: measured.zero(), callers: [], callees: [] };
        return { name, file, line, calls: 0, timePerCall: 0, ...figures };
    });
    const inclusive = walk<Figures, Call>(
        nodes,
        rows,
        rowOfNode,
        measured,
        (index) => at(nodes, index),
        (caller, callee) => ({ caller, callee, calls: 0, inclusive: measured.zero() }),
        (index, row, call) => {
            const { calls } = at(nodes, index);
            (row as FunctionRow).calls += calls;
            call.calls += calls;
        },
    );
    for (const row of rows) row.timePerCall = row.inclusive.time / row.calls;
    return { nodes: inclusive, functions: rows };
}

function mergeLines(before: OwnLines | null, { samples, lines }: OwnLines): OwnLines {
    const byLine = new Map<number, OwnLine>();
    for (const line of [...(before?.lines ?? []), ...lines]) {
        const same = byLine.get(line.line);
        byLine.set(line.line, same ? { ...same, samples: same.samples + line.samples } : line);
    }
    const sorted = [...byLine.values()].sort((a, b) => b.samples - a.samples || a.line - b.line);
    return { samples: (before?.samples ?? 0) + samples, lines: sorted.slice(0, LINES_KEPT) };
}

function analyzeSample({ functions, nodes, memoryInterval, lines }: SampleProfile): SampleAnalysis {
    const sums = estimated(memoryInterval !== null);
    const { rows, rowOfNode, rowOf } = mergeFunctions(functions, nodes, ({ name, file, line }): SampleFunctionRow => {
        const figures = { self: sums.zero(), inclusive: sums.zero(), callers: [], callees: [] };
        return { name, file, line, calls: 0, own: null, ...figures };
    });
    functions.forEach(({ calls }, entry) => {
        const row = at(rows, rowOf(entry));
        row.calls = row.calls === null || calls === null ? null : row.calls + calls;
    });
    for (const entry of lines) {
        const row = at(rows, rowOf(entry.function));
        row.own = mergeLines(row.own, entry);
    }
    const inclusive = walk<Estimate, SampleCall>(
        nodes,
        rows,
        rowOfNode,
        sums,
        (index) => at(nodes, index),
        (caller, callee) => ({ caller, callee, inclusive: sums.zero() }),
        () => undefined,
    );
    return { nodes: inclusive, functions: rows };
}

export function nodeRows({ functions, nodes }: Profile): Int32Array {
    return mergeFunctions<ProfileFunction, ProfileFunction>(functions, nodes, (entry) => entry).rowOfNode;
}

export function analyze(profile: TraceProfile): Analysis;
export function analyze(profile: SampleProfile): SampleAnalysis;
export function analyze(profile: Profile): Analysis | SampleAnalysis;
export function analyze(profile: Profile): Analysis | SampleAnalysis {
    return profile.mode === 'trace' ? analyzeTrace(profile) : analyzeSample(profile);
}
