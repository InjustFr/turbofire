import type { Branch, Fn, Route, Station } from './model.ts';

const BRANCH_SHARE = 0.1;
const MOST_BRANCHES = 2;
const MOST_STATIONS = 6;

export interface Tree {
    parents: Int32Array;
    rows: Int32Array;
    times: Float64Array;
}

export function path({ parents, rows, times }: Tree, target: number, caller: number | null | undefined): number[] {
    const under = new Uint8Array(parents.length);
    let best = -1;
    let score = -1;
    for (let node = 0; node < parents.length; node++) {
        const parent = parents[node] as number;
        if (parent !== -1) under[node] = (under[parent] as number) | Number(rows[parent] === target);
        if (rows[node] !== target) continue;
        const from = parent === -1 ? null : (rows[parent] as number);
        const rank = (caller === undefined || from === caller ? 2 : 0) + (under[node] ? 0 : 1);
        const time = times[node] as number;
        if (rank > score || (rank === score && time > (times[best] as number))) {
            best = node;
            score = rank;
        }
    }
    const up: number[] = [];
    for (let node = best; node !== -1; node = parents[node] as number) up.push(rows[node] as number);
    const stations: number[] = [];
    const seen = new Map<number, number>();
    for (let index = up.length - 1; index >= 0; index--) {
        const id = up[index] as number;
        const first = seen.get(id);
        if (first === undefined) {
            seen.set(id, stations.length);
            stations.push(id);
        } else {
            for (const dropped of stations.splice(first + 1)) seen.delete(dropped);
        }
        if (id === target) break;
    }
    return stations;
}

export function route(functions: Fn[], ids: number[], origin: string, total: number): Route {
    const entry = ids[0] === undefined ? undefined : (functions[ids[0]] as Fn).name;
    const stations: Station[] = entry === origin ? [] : [{ id: null, name: origin, time: total, calls: null, into: total }];
    ids.forEach((id, index) => {
        const { name, totalTime, calls, callers } = functions[id] as Fn;
        const from = index === 0 ? null : (ids[index - 1] as number);
        const into = callers.find((link) => link.other === from)?.time ?? totalTime;
        stations.push({ id, name, time: totalTime, calls, into });
    });
    const shown = new Set(ids);
    const leaving = new Map<number, { from: number | null; time: number; calls: number | null }>();
    for (const from of ids) {
        for (const { other, time, calls } of (functions[from] as Fn).callees) {
            if (other === null || shown.has(other) || time <= (leaving.get(other)?.time ?? 0)) continue;
            leaving.set(other, { from, time, calls });
        }
    }
    if (stations[0]?.id === null) {
        functions.forEach(({ callers }, id) => {
            const link = callers.find((call) => call.other === null);
            if (!link || shown.has(id) || link.time <= (leaving.get(id)?.time ?? 0)) return;
            leaving.set(id, { from: null, time: link.time, calls: link.calls });
        });
    }
    const branches: Branch[] = [...leaving]
        .filter(([, { time }]) => time >= total * BRANCH_SHARE)
        .sort(([, a], [, b]) => b.time - a.time)
        .slice(0, MOST_BRANCHES)
        .map(([id, { from, time, calls }]) => {
            const { name, totalTime, calls: all } = functions[id] as Fn;
            return { from, id, name, time: totalTime, calls: all ?? calls, into: time };
        });
    return { stations, branches, others: leaving.size - branches.length };
}

export function fold<T>(stations: T[]): { head: T[]; folded: T[]; tail: T[] } {
    if (stations.length <= MOST_STATIONS) return { head: stations, folded: [], tail: [] };
    return { head: stations.slice(0, 2), folded: stations.slice(2, -3), tail: stations.slice(-3) };
}
