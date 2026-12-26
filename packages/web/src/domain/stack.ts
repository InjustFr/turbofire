const MOST_SHOWN = 12;
const HEAD = 3;
const TAIL = 6;

export interface Tree {
    parents: Int32Array;
    rows: Int32Array;
    times: Float64Array;
    memory: Float64Array;
    calls: Float64Array | null;
}

export function lift({ parents, rows, times, memory }: Tree, entry: number): void {
    const lifted = (node: number): boolean => rows[node] === entry;
    for (const values of [times, memory]) {
        const removed = new Float64Array(parents.length);
        for (let node = parents.length - 1; node >= 0; node--) {
            const whole = values[node] as number;
            values[node] = whole - (removed[node] as number);
            const parent = parents[node] as number;
            if (parent !== -1) removed[parent] = (removed[parent] as number) + (lifted(node) ? whole : (removed[node] as number));
        }
    }
    for (let node = 0; node < parents.length; node++) if (lifted(node)) parents[node] = -1;
}

export function path({ parents, rows, times }: Pick<Tree, 'parents' | 'rows' | 'times'>, target: number, caller: number | null | undefined): { ids: number[]; several: boolean } {
    const under = new Uint8Array(parents.length);
    let best = -1;
    let score = -1;
    let outermost = 0;
    for (let node = 0; node < parents.length; node++) {
        const parent = parents[node] as number;
        if (parent !== -1) under[node] = (under[parent] as number) | Number(rows[parent] === target);
        if (rows[node] !== target) continue;
        if (!under[node]) outermost++;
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
    const ids: number[] = [];
    const seen = new Map<number, number>();
    for (let index = up.length - 1; index >= 0; index--) {
        const id = up[index] as number;
        const first = seen.get(id);
        if (first === undefined) {
            seen.set(id, ids.length);
            ids.push(id);
        } else {
            for (const dropped of ids.splice(first + 1)) seen.delete(dropped);
        }
        if (id === target) break;
    }
    return { ids, several: outermost > 1 };
}

export function fold<T>(stack: T[]): { head: T[]; folded: T[]; tail: T[] } {
    if (stack.length <= MOST_SHOWN) return { head: stack, folded: [], tail: [] };
    return { head: stack.slice(0, HEAD), folded: stack.slice(HEAD, -TAIL), tail: stack.slice(-TAIL) };
}
