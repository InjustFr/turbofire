import type { Flame, FlameBlock } from './model.ts';
import type { Tree } from './stack.ts';

export const MOST_LEVELS = 200;
export const MOST_BLOCKS = 5000;
export const FIRST_ROWS = 12;

export interface Paths {
    row: Int32Array;
    above: Int32Array;
    level: Int32Array;
    time: Float64Array;
    memory: Float64Array;
    calls: Float64Array | null;
    firstChild: Int32Array;
    nextSibling: Int32Array;
    firstTop: number;
    count: number;
}

export function merge({ parents, rows, times, memory, calls }: Tree): Paths {
    const size = parents.length;
    const row = new Int32Array(size);
    const above = new Int32Array(size);
    const level = new Int32Array(size);
    const time = new Float64Array(size);
    const grown = new Float64Array(size);
    const made = calls ? new Float64Array(size) : null;
    const pathOfNode = new Int32Array(size);
    let bits = 1;
    while (2 ** bits < size * 2) bits++;
    const slots = new Int32Array(2 ** bits);
    let count = 0;
    for (let node = 0; node < size; node++) {
        const parent = parents[node] as number;
        const up = parent === -1 ? -1 : (pathOfNode[parent] as number);
        const id = rows[node] as number;
        let slot = Math.imul(Math.imul(up, 0x9e3779b1) + id, 0x9e3779b1) >>> (32 - bits);
        let path = (slots[slot] as number) - 1;
        while (path !== -1 && (row[path] !== id || above[path] !== up)) {
            slot = (slot + 1) % slots.length;
            path = (slots[slot] as number) - 1;
        }
        if (path === -1) {
            path = count++;
            slots[slot] = count;
            row[path] = id;
            above[path] = up;
            level[path] = up === -1 ? 0 : (level[up] as number) + 1;
        }
        time[path] = (time[path] as number) + (times[node] as number);
        grown[path] = (grown[path] as number) + (memory[node] as number);
        if (made && calls) made[path] = (made[path] as number) + (calls[node] as number);
        pathOfNode[node] = path;
    }
    const firstChild = new Int32Array(count).fill(-1);
    const nextSibling = new Int32Array(count);
    let firstTop = -1;
    for (let path = count - 1; path >= 0; path--) {
        const up = above[path] as number;
        if (up === -1) {
            nextSibling[path] = firstTop;
            firstTop = path;
        } else {
            nextSibling[path] = firstChild[up] as number;
            firstChild[up] = path;
        }
    }
    return { row, above, level, time, memory: grown, calls: made, firstChild, nextSibling, firstTop, count };
}

export function childrenOf({ firstChild, nextSibling, firstTop }: Paths, path: number): number[] {
    const found: number[] = [];
    for (let child = path === -1 ? firstTop : (firstChild[path] as number); child !== -1; child = nextSibling[child] as number) found.push(child);
    return found;
}

export function within({ above, count }: Paths, from: number): Uint8Array {
    const inside = new Uint8Array(count).fill(from === -1 ? 1 : 0);
    if (from !== -1) {
        inside[from] = 1;
        for (let path = from + 1; path < count; path++) {
            const up = above[path] as number;
            if (up !== -1 && inside[up]) inside[path] = 1;
        }
    }
    return inside;
}

export function chainTo({ above }: Paths, path: number): number[] {
    const chain: number[] = [];
    for (let at = path; at !== -1; at = above[at] as number) chain.push(at);
    return chain.reverse();
}

interface Wanted {
    values: Float64Array;
    total: number;
    least: number;
    from?: number;
    keep?: number[];
    folded?: [number, number][];
}

interface Drawn {
    path: number;
    at: number;
    start: number;
}

export function flame(paths: Paths, { values, total, least, from = -1, keep = [], folded = [] }: Wanted): Flame {
    const { row, level, calls, firstChild, nextSibling, firstTop, count } = paths;
    const scale = from === -1 ? total : (values[from] as number);
    const narrowest = scale * least;
    const inside = within(paths, from);
    const base = from === -1 ? 0 : (level[from] as number);
    let levels = 0;
    let tooNarrow = 0;
    for (let path = 0; path < count; path++) {
        if (!inside[path]) continue;
        const depth = (level[path] as number) - base + 1;
        if (depth > levels) levels = depth;
        if ((values[path] as number) < narrowest) tooNarrow++;
    }

    const blocks: FlameBlock[] = [];
    let above: Drawn[] = [{ path: -1, at: -1, start: 0 }];
    let drawn = 0;
    let limited = false;
    while (above.length > 0) {
        const added: FlameBlock[] = [];
        const next: Drawn[] = [];
        for (const parent of above) {
            let start = parent.start;
            let narrowValue = 0;
            let narrowCalls = 0;
            let narrow = 0;
            const root = parent.path === -1 && from !== -1;
            const first = root ? from : parent.path === -1 ? firstTop : (firstChild[parent.path] as number);
            for (let path = first; path !== -1; path = root ? -1 : (nextSibling[path] as number)) {
                const own = values[path] as number;
                if ((own < narrowest || own === 0) && path !== keep[drawn] && path !== from) {
                    narrowValue += own;
                    narrowCalls += calls?.[path] ?? 0;
                    narrow++;
                    continue;
                }
                const width = scale > 0 ? own / scale : Number(path === from);
                next.push({ path, at: blocks.length + added.length, start });
                added.push({ level: drawn, start, width, id: row[path] as number, grouped: 0, value: own, calls: calls?.[path] ?? null, parent: parent.at, path, under: parent.path });
                start += width;
            }
            if (narrow > 0 && narrowValue > 0 && narrowValue >= narrowest) {
                added.push({ level: drawn, start, width: narrowValue / scale, id: null, grouped: narrow, value: narrowValue, calls: calls ? narrowCalls : null, parent: parent.at, path: -1, under: parent.path });
            }
        }
        limited = drawn === MOST_LEVELS || blocks.length + added.length > MOST_BLOCKS;
        if (limited || added.length === 0) break;
        blocks.push(...added);
        above = next;
        drawn++;
    }

    const full = drawn;
    let beyond = 0;
    if (limited && keep.length > full) {
        let at = full === 0 ? -1 : blocks.findIndex((block) => block.path === keep[full - 1]);
        let start = blocks[at]?.start ?? 0;
        for (let depth = full; depth < keep.length; depth++) {
            const path = keep[depth] as number;
            const up = depth === 0 ? -1 : (keep[depth - 1] as number);
            for (let each = up === -1 ? firstTop : (firstChild[up] as number); each !== path; each = nextSibling[each] as number) {
                const own = values[each] as number;
                if (own > 0 && own >= narrowest) start += own / scale;
            }
            if (folded.some(([first, last]) => depth >= first && depth <= last)) continue;
            const own = values[path] as number;
            const width = scale > 0 ? own / scale : 0;
            blocks.push({ level: depth, start, width, id: row[path] as number, grouped: 0, value: own, calls: calls?.[path] ?? null, parent: at, path, under: up });
            at = blocks.length - 1;
            drawn = depth + 1;
            beyond++;
        }
    }
    return { blocks, levels, drawn, capped: limited ? levels - full - beyond : 0, tooNarrow };
}

export interface Unfolded {
    chain: number[];
    folded: [number, number][];
    level: number | null;
    spread: number | null;
}

export function unfold(paths: Paths, values: Float64Array, total: number, least: number, marked: number | null): Unfolded {
    const { row, level, count } = paths;
    const narrowest = total * least;
    let target = -1;
    let shallow: number | null = null;
    let reached = 0;
    for (let path = 0; path < count; path++) {
        if (row[path] !== marked) continue;
        const value = values[path] as number;
        if (value > 0) reached++;
        const depth = level[path] as number;
        if (value >= narrowest && (shallow === null || depth < shallow)) shallow = depth;
        if (target === -1 || value > (values[target] as number)) target = path;
    }
    if (target === -1) return { chain: [], folded: [], level: null, spread: null };
    if (shallow !== null && shallow < FIRST_ROWS) return { chain: [], folded: [], level: shallow + 1, spread: null };

    const chain = chainTo(paths, target);
    const deep = chain.length - 1;
    const folded = new Uint8Array(deep + 1);
    let rows = deep + 1;
    const hide = (at: number): void => {
        if (folded[at]) return;
        rows -= (folded[at - 1] as number) + (folded[at + 1] as number);
        folded[at] = 1;
    };
    const single = (at: number): boolean => {
        let other = 0;
        for (const child of childrenOf(paths, chain[at - 1] as number)) if (child !== chain[at]) other += values[child] as number;
        return other === 0 || other < narrowest;
    };
    const runs: number[][] = [];
    for (let at = 1; at < deep; at++) {
        if (!single(at)) continue;
        const run = runs.at(-1);
        if (run && run.at(-1) === at - 1) run.push(at);
        else runs.push([at]);
    }
    for (const run of runs.filter((each) => each.length > 1).sort((a, b) => b.length - a.length)) {
        for (const at of run) {
            if (rows <= FIRST_ROWS) break;
            hide(at);
        }
    }
    const middle = Array.from({ length: Math.max(0, deep - 1) }, (_, index) => index + 1).sort((a, b) => Math.abs(a - deep / 2) - Math.abs(b - deep / 2) || a - b);
    for (const at of middle) {
        if (rows <= FIRST_ROWS) break;
        hide(at);
    }
    const ranges: [number, number][] = [];
    for (let at = 1; at < deep; at++) {
        if (!folded[at]) continue;
        const last = ranges.at(-1);
        if (last && last[1] === at - 1) last[1] = at;
        else ranges.push([at, at]);
    }
    return { chain, folded: ranges, level: deep + 1, spread: (values[target] as number) < narrowest ? reached : null };
}
