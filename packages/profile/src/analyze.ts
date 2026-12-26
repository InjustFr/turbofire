import type { Figures, Profile, ProfileFunction } from './read.ts';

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

function at<T>(list: ArrayLike<T>, index: number): T {
    return list[index] as T;
}

function bump(counters: Int32Array, index: number, by: number): number {
    const before = at(counters, index);
    counters[index] = before + by;
    return before;
}

function zero(): Figures {
    return { time: 0, memory: 0, peak: 0 };
}

function add(total: Figures, figures: Figures): void {
    total.time += figures.time;
    total.memory += figures.memory;
    total.peak += figures.peak;
}

function mergeFunctions({ functions, nodes }: Profile): { rows: FunctionRow[]; rowOfNode: Int32Array } {
    const rows: FunctionRow[] = [];
    const rowOfKey = new Map<string, number>();
    const rowOfEntry = new Int32Array(functions.length).fill(-1);
    const rowOfNode = new Int32Array(nodes.length);
    nodes.forEach((node, index) => {
        let row = at(rowOfEntry, node.function);
        if (row === -1) {
            const { name, file, line } = at(functions, node.function);
            const key = JSON.stringify([name, file, line]);
            row = rowOfKey.get(key) ?? rows.length;
            if (row === rows.length) {
                rowOfKey.set(key, row);
                rows.push({ name, file, line, calls: 0, self: zero(), inclusive: zero(), timePerCall: 0, callers: [], callees: [] });
            }
            rowOfEntry[node.function] = row;
        }
        rowOfNode[index] = row;
    });
    return { rows, rowOfNode };
}

export function analyze(profile: Profile): Analysis {
    const { nodes } = profile;
    const { rows, rowOfNode } = mergeFunctions(profile);
    const inclusive = nodes.map(({ time, memory, peak }) => ({ time, memory, peak }));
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

    const calls: Call[] = [];
    const callOfPair = new Map<number, number>();
    const callOfNode = new Int32Array(nodes.length);
    const openFunctions = new Int32Array(rows.length);
    const openCalls = new Int32Array(nodes.length);

    const enter = (index: number): void => {
        const node = at(nodes, index);
        const callee = at(rowOfNode, index);
        const caller = node.parent === -1 ? null : at(rowOfNode, node.parent);
        const row = at(rows, callee);
        const pair = (caller === null ? 0 : caller + 1) * rows.length + callee;
        let id = callOfPair.get(pair);
        if (id === undefined) {
            id = calls.length;
            callOfPair.set(pair, id);
            const created = { caller, callee, calls: 0, inclusive: zero() };
            calls.push(created);
            row.callers.push(created);
            if (caller !== null) at(rows, caller).callees.push(created);
        }
        const call = at(calls, id);
        callOfNode[index] = id;
        row.calls += node.calls;
        call.calls += node.calls;
        add(row.self, node);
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

    for (const row of rows) row.timePerCall = row.inclusive.time / row.calls;
    return { nodes: inclusive, functions: rows };
}
