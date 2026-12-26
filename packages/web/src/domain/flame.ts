import type { Flame, FlameBlock } from './model.ts';
import type { Tree } from './stack.ts';

export const MOST_LEVELS = 200;
export const MOST_BLOCKS = 5000;

interface Paths {
    row: Int32Array;
    time: Float64Array;
    level: Int32Array;
    firstChild: Int32Array;
    nextSibling: Int32Array;
    firstTop: number;
    count: number;
}

function merge({ parents, rows, times }: Tree): Paths {
    const size = parents.length;
    const row = new Int32Array(size);
    const above = new Int32Array(size);
    const level = new Int32Array(size);
    const time = new Float64Array(size);
    const pathOfNode = new Int32Array(size);
    const found = new Map<number, number>();
    let count = 0;
    for (let node = 0; node < size; node++) {
        const parent = parents[node] as number;
        const up = parent === -1 ? -1 : (pathOfNode[parent] as number);
        const id = rows[node] as number;
        const key = (up + 1) * size + id;
        let path = found.get(key);
        if (path === undefined) {
            path = count++;
            found.set(key, path);
            row[path] = id;
            above[path] = up;
            level[path] = up === -1 ? 0 : (level[up] as number) + 1;
        }
        time[path] = (time[path] as number) + (times[node] as number);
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
    return { row, time, level, firstChild, nextSibling, firstTop, count };
}

interface Drawn {
    path: number;
    at: number;
    start: number;
}

export function flame(tree: Tree, total: number, least: number, hot: number | null): Flame {
    const { row, time, level, firstChild, nextSibling, firstTop, count } = merge(tree);
    const narrowest = total * least;
    let levels = 0;
    let tooNarrow = 0;
    let hotLevel: number | null = null;
    for (let path = 0; path < count; path++) {
        const depth = (level[path] as number) + 1;
        if (depth > levels) levels = depth;
        if ((time[path] as number) < narrowest) tooNarrow++;
        if (row[path] === hot && (hotLevel === null || depth < hotLevel)) hotLevel = depth;
    }

    const blocks: FlameBlock[] = [];
    let above: Drawn[] = [{ path: -1, at: -1, start: 0 }];
    let drawn = 0;
    let capped = false;
    while (above.length > 0) {
        const added: FlameBlock[] = [];
        const next: Drawn[] = [];
        for (const parent of above) {
            let start = parent.start;
            let narrowTime = 0;
            let narrow = 0;
            const first = parent.path === -1 ? firstTop : (firstChild[parent.path] as number);
            for (let path = first; path !== -1; path = nextSibling[path] as number) {
                const own = time[path] as number;
                if (own < narrowest) {
                    narrowTime += own;
                    narrow++;
                    continue;
                }
                const id = row[path] as number;
                next.push({ path, at: blocks.length + added.length, start });
                added.push({ level: drawn, start, width: own / total, id, grouped: 0, time: own, parent: parent.at });
                start += own / total;
            }
            if (narrow > 0 && narrowTime >= narrowest) {
                added.push({ level: drawn, start, width: narrowTime / total, id: null, grouped: narrow, time: narrowTime, parent: parent.at });
            }
        }
        if (added.length === 0) break;
        capped = drawn === MOST_LEVELS || blocks.length + added.length > MOST_BLOCKS;
        if (capped) break;
        blocks.push(...added);
        above = next;
        drawn++;
    }
    return { blocks, levels, drawn, capped, tooNarrow, hotLevel };
}
