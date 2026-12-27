import type { Difference, DifferenceKey, Direction, Fn, Only, Page, SortKey, Summary } from './model.ts';

export const PAGE_SIZE = 100;

export function page<T>(all: ArrayLike<T>, wanted: number, size = PAGE_SIZE): Page<T> {
    const pages = Math.max(1, Math.ceil(all.length / size));
    const current = Number.isInteger(wanted) ? Math.min(Math.max(1, wanted), pages) : 1;
    const rows = Array.from({ length: Math.min(size, all.length - (current - 1) * size) }, (_, index) => all[(current - 1) * size + index] as T);
    return { rows, total: all.length, page: current, pages };
}

type Key = number | string | null;

function ranks(keys: Key[]): { of: (key: number | string) => number; count: number } {
    const known = keys.filter((key) => key !== null);
    if (typeof known[0] !== 'number') {
        const found = new Map([...new Set(known)].sort().map((key, rank) => [key, rank]));
        return { of: (key) => found.get(key) as number, count: found.size };
    }
    const sorted = Float64Array.from(known as number[]).sort();
    const of = (key: number | string): number => {
        let low = 0;
        let high = sorted.length;
        while (low < high) {
            const middle = (low + high) >> 1;
            if ((sorted[middle] as number) < (key as number)) low = middle + 1;
            else high = middle;
        }
        return low;
    };
    return { of, count: sorted.length };
}

export function order(count: number, key: (id: number) => Key, direction: Direction): Int32Array {
    const keys = Array.from({ length: count }, (_, id) => key(id));
    if (direction === 'asc' && keys.every((value, id) => typeof value === 'number' && (id === 0 || value >= (keys[id - 1] as number)))) {
        return new Int32Array(count).map((_, id) => id);
    }
    const { of, count: distinct } = ranks(keys);
    const buckets = keys.map((value) => (value === null ? distinct : direction === 'asc' ? of(value) : distinct - 1 - of(value)));
    const starts = new Int32Array(distinct + 2);
    for (const bucket of buckets) starts[bucket + 1] = (starts[bucket + 1] as number) + 1;
    for (let bucket = 1; bucket < starts.length; bucket++) starts[bucket] = (starts[bucket] as number) + (starts[bucket - 1] as number);
    const ids = new Int32Array(count);
    buckets.forEach((bucket, id) => {
        const at = starts[bucket] as number;
        ids[at] = id;
        starts[bucket] = at + 1;
    });
    return ids;
}

export const sortOf = ({ memory }: Summary, key: SortKey): SortKey => (memory === null && ['memory', 'calls', 'timePerCall'].includes(key) ? 'call' : key);

export function sortKey(functions: Fn[], key: SortKey, caller: (id: number) => string | null): (id: number) => number | string | null {
    return (id) => {
        const fn = functions[id] as Fn;
        if (key === 'call') return id;
        if (key === 'name') return fn.name.toLowerCase();
        if (key === 'caller') return caller(id)?.toLowerCase() ?? null;
        if (key === 'memory') return fn.peak ?? fn.selfMemory;
        return fn[key];
    };
}

export function matcher(search: string): (entry: { name: string; file: string | null }) => boolean {
    const wanted = search.toLowerCase();
    return ({ name, file }) => name.toLowerCase().includes(wanted) || (file?.toLowerCase().includes(wanted) ?? false);
}

export function differs(entry: Difference): boolean {
    return (
        entry.status !== 'both' ||
        [entry.calls, entry.selfTime, entry.totalTime, entry.timePerCall, entry.selfMemory, entry.peak].some(({ difference }) => difference !== 0)
    );
}

export function differences(all: Difference[], key: DifferenceKey, direction: Direction, only: Only): Difference[] {
    const sign = direction === 'asc' ? 1 : -1;
    const figure = (entry: Difference) => (key === 'name' ? entry.calls : key === 'memory' ? entry.peak : entry[key]);
    const kept = all.filter((entry) => differs(entry) && (only === 'all' || entry.status === only));
    if (key === 'name') return kept.sort((a, b) => sign * a.name.localeCompare(b.name));
    return kept.sort(
        (a, b) =>
            Number(figure(a).possibleNoise ?? false) - Number(figure(b).possibleNoise ?? false) ||
            sign * (Math.abs(figure(a).difference) - Math.abs(figure(b).difference)) ||
            Math.abs(b.totalTime.difference) - Math.abs(a.totalTime.difference) ||
            Math.abs(b.calls.difference) - Math.abs(a.calls.difference) ||
            a.name.localeCompare(b.name),
    );
}
