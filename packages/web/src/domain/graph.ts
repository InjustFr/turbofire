import { FIRST_ROWS } from './flame.ts';
import type { Box, CallDrawing, Fn, Line, Link, Measure, More } from './model.ts';
import { selfOf, totalOf } from './sentence.ts';

export const LEAST_SHARE = 0.1;
export const FIRST_FUNCTIONS = 60;
export const MOST_FUNCTIONS = 300;
export const MOST_OTHERS = 20;
const OPENED = 20;

export interface Wanted {
    functions: Fn[];
    measure: Measure;
    total: number;
    marked: number | null;
    path: number[];
    entry: number | null;
    opened: string[];
    last?: number | null;
}

const weight = (link: Link, measure: Measure): number => link[measure] ?? 0;

function sum(links: Link[], measure: Measure): { calls: number | null; value: number } {
    let calls: number | null = 0;
    let value = 0;
    for (const link of links) {
        calls = calls === null || link.calls === null ? null : calls + link.calls;
        value += weight(link, measure);
    }
    return { calls, value };
}

function most<T>(all: T[], size: number, value: (entry: T) => number): T[] {
    const best: T[] = [];
    for (const entry of all) {
        const own = value(entry);
        if (best.length === size && value(best[size - 1] as T) >= own) continue;
        let at = best.length;
        while (at > 0 && value(best[at - 1] as T) < own) at--;
        best.splice(at, 0, entry);
        if (best.length > size) best.pop();
    }
    return best;
}

function figuresOf({ functions, measure, marked, path }: Wanted, id: number) {
    const fn = functions[id] as Fn;
    const own = fn.callers.find((link) => link.other === id);
    return {
        kind: 'function' as const,
        id,
        name: fn.name,
        self: selfOf(fn, measure),
        total: totalOf(fn, measure),
        calls: fn.calls,
        selfCalls: own ? own.calls : undefined,
        others: 0,
        onPath: path.includes(id),
        marked: id === marked,
        above: null,
        below: null,
        folded: [],
    };
}

const BLANK = { id: null, name: '', self: 0, total: 0, calls: null, selfCalls: undefined, others: 0, onPath: false, marked: false, above: null, below: null, folded: [] };

function moreOf(key: string, measure: Measure, links: Link[]): More | null {
    if (links.length === 0) return null;
    const { calls, value } = sum(links, measure);
    return { key, count: links.length, calls, value };
}

const onPathPair = ({ path }: Wanted, from: number | null, to: number | null): boolean => from !== null && to !== null && path.indexOf(to) > 0 && path[path.indexOf(to) - 1] === from;

function otherCallers(wanted: Wanted, boxes: Box[], boxOf: Map<number, number>, to: number, placed: number | null): Line[] {
    const { functions, measure } = wanted;
    const box = boxes[to] as Box;
    const id = box.id as number;
    const links = (functions[id] as Fn).callers.filter((link) => link.other !== id && link.other !== placed);
    box.others = links.length;
    const drawn = links.filter((link) => link.other !== null && boxes[boxOf.get(link.other) ?? -1]?.kind === 'function' && !onPathPair(wanted, link.other, id));
    return most(drawn, MOST_OTHERS, (link) => weight(link, measure)).map((link) => ({
        from: boxOf.get(link.other as number) as number,
        to,
        calls: link.calls,
        value: weight(link, measure),
        marked: false,
        under: false,
    }));
}

function folding({ entry, marked, path, last }: Wanted, parents: Map<number, number | null>, children: Map<number | null, number[]>, revealed: number[]): Map<number, number[]> {
    const safe = new Set([entry, marked, marked === null ? null : path[path.indexOf(marked) - 1], last, ...revealed]);
    const foldable = (id: number): boolean => {
        const up = parents.get(id);
        return up !== null && up !== undefined && children.get(up)?.length === 1 && !safe.has(id);
    };
    const runs: number[][] = [];
    const leaves: { chain: Set<number>; length: number }[] = [];
    for (const [id, up] of parents) {
        if (!children.has(id)) {
            const chain = new Set<number>();
            for (let at: number | null | undefined = id; at !== null && at !== undefined; at = parents.get(at)) chain.add(at);
            leaves.push({ chain, length: chain.size });
        }
        if (!foldable(id) || foldable(up as number)) continue;
        const run: number[] = [];
        for (let at: number | undefined = id; at !== undefined && foldable(at); at = children.get(at)?.[0]) run.push(at);
        if (run.length > 1) runs.push(run);
    }
    const folds = new Map<number, number[]>();
    for (const run of runs.sort((a, b) => b.length - a.length)) {
        const first = run[0] as number;
        const under = leaves.filter((leaf) => leaf.chain.has(first));
        if (!under.some((leaf) => leaf.length > FIRST_ROWS)) continue;
        folds.set(first, run);
        for (const leaf of under) leaf.length -= run.length - 1;
    }
    return folds;
}

export function callGraph(wanted: Wanted): CallDrawing {
    const { functions, measure, total, entry, opened } = wanted;
    const parents = new Map<number, number | null>();
    const fn = (id: number): Fn => functions[id] as Fn;
    let full = false;

    const drawnCaller = (id: number): number | null =>
        fn(id).callers.find((link) => link.other !== null && link.other !== id && parents.has(link.other))?.other ?? null;
    const place = (id: number, up: number | null): void => {
        if (parents.size >= MOST_FUNCTIONS) full = true;
        else parents.set(id, up !== null && parents.has(up) ? up : null);
    };
    const connect = (id: number): void => {
        const chain = new Map<number, number | null>();
        for (let at: number | null = id; at !== null && !parents.has(at) && !chain.has(at); ) {
            const drawn = drawnCaller(at);
            const up: number | null = drawn ?? fn(at).callers[0]?.other ?? null;
            chain.set(at, up);
            at = drawn === null ? up : null;
        }
        for (const [at, up] of [...chain].reverse()) place(at, up);
    };

    if (entry !== null) parents.set(entry, null);
    const path = wanted.path.length > MOST_FUNCTIONS - 1 ? [wanted.path[0] as number, ...wanted.path.slice(2 - MOST_FUNCTIONS)] : wanted.path;
    path.forEach((id, at) => {
        if (!parents.has(id)) parents.set(id, at === 0 ? null : (path[at - 1] as number));
    });
    const costly: number[] = [];
    for (let id = 0; id < functions.length; id++) {
        const own = totalOf(fn(id), measure);
        if (own > 0 && own >= total * LEAST_SHARE && fn(id).callers.length > 0) costly.push(id);
    }
    let pending = most(costly, FIRST_FUNCTIONS, (each) => totalOf(fn(each), measure)).sort((a, b) => a - b);
    while (pending.length > 0) {
        const waiting = pending.filter((id) => {
            if (parents.has(id)) return false;
            const up = drawnCaller(id);
            if (up === null) return true;
            place(id, up);
            return false;
        });
        if (waiting.length === pending.length) connect(waiting.shift() as number);
        pending = waiting;
    }

    const isTop = (id: number): boolean => fn(id).callers[0]?.other === null;
    const hiddenTops = (): number[] => {
        const found: number[] = [];
        for (let id = 0; id < functions.length; id++) if (!parents.has(id) && isTop(id)) found.push(id);
        return found;
    };
    const hidden = (id: number): Link[] => fn(id).callees.filter(({ other }) => other !== null && !parents.has(other));

    const revealed: number[] = [];
    for (const key of opened) {
        const from = key === 'top' ? null : Number(key);
        if (from !== null && !parents.has(from)) continue;
        const behind =
            from === null
                ? hiddenTops().map((id) => ({ id, value: totalOf(fn(id), measure) }))
                : hidden(from).map((link) => ({ id: link.other as number, value: weight(link, measure) }));
        const joining = most(behind, OPENED, (each) => each.value).map((each) => each.id);
        for (const id of joining.sort((a, b) => a - b)) {
            if (parents.size >= MOST_FUNCTIONS) {
                full = true;
                break;
            }
            const first = fn(id).callers[0]?.other ?? null;
            parents.set(id, first !== null && first !== id && parents.has(first) ? first : from);
            revealed.push(id);
        }
    }

    const children = new Map<number | null, number[]>();
    for (const [id, up] of parents) children.set(up, [...(children.get(up) ?? []), id]);
    for (const [up, list] of children) {
        if (up === null) list.sort((a, b) => Number(b === entry) - Number(a === entry) || a - b);
        else {
            const place = new Map(fn(up).callees.map(({ other }, at) => [other, at]));
            list.sort((a, b) => (place.get(a) ?? functions.length) - (place.get(b) ?? functions.length) || a - b);
        }
    }

    const folds = folding(wanted, parents, children, revealed);
    const boxes: Box[] = [];
    const boxOf = new Map<number, number>();
    let column = 0;
    type Item = { id: number; level: number; parent: number | null };
    const items = (id: number | null, level: number, parent: number | null): Item[] => (children.get(id) ?? []).map((child) => ({ id: child, level, parent }));
    const stack = items(null, 0, null).reverse();
    for (let item = stack.pop(); item; item = stack.pop()) {
        const { id, level, parent } = item;
        const index = boxes.length;
        const run = opened.includes(`fold ${id}`) ? undefined : folds.get(id);
        boxOf.set(id, index);
        if (run) boxes.push({ ...BLANK, kind: 'fold', key: `fold ${id}`, folded: run, onPath: run.some((each) => wanted.path.includes(each)), level, column, parent });
        else boxes.push({ ...figuresOf(wanted, id), below: moreOf(String(id), measure, hidden(id)), key: String(id), level, column, parent });
        const below = items(run ? (run.at(-1) as number) : id, level + 1, index);
        if (below.length === 0) column++;
        for (let at = below.length - 1; at >= 0; at--) stack.push(below[at] as Item);
    }
    const lines: Line[] = [];
    const others: Line[] = [];
    boxes.forEach((box, from) => {
        const id = box.kind === 'fold' ? (box.folded.at(-1) as number) : (box.id as number);
        for (const link of fn(id).callees) {
            const to = link.other === null || link.other === id ? undefined : boxOf.get(link.other);
            if (to === undefined) continue;
            const under = boxes[to]?.parent === from;
            const marked = onPathPair(wanted, id, link.other);
            if (under || marked) lines.push({ from, to, calls: link.calls, value: weight(link, measure), marked, under });
        }
        if (box.kind === 'function') others.push(...otherCallers(wanted, boxes, boxOf, from, parents.get(id) ?? null));
    });
    const top = moreOf(
        'top',
        measure,
        hiddenTops().map((id) => ({ ...(fn(id).callers[0] as Link), other: id })),
    );
    full ||= parents.size >= MOST_FUNCTIONS && (top !== null || boxes.some((box) => box.below !== null));
    return { boxes, lines, others, top, full };
}

export function around(wanted: Wanted, chosen: number): CallDrawing {
    const { functions, measure, opened } = wanted;
    const fn = functions[chosen] as Fn;
    const boxes: Box[] = [];
    const lines: Line[] = [];

    const side = (key: 'callers' | 'callees') => {
        const links = fn[key].filter((link) => link.other !== chosen);
        const costly = links.filter((link) => weight(link, measure) > 0 && weight(link, measure) >= totalOf(fn, measure) * LEAST_SHARE);
        const shown = new Set(most(costly, FIRST_FUNCTIONS, (link) => weight(link, measure)));
        for (const link of links) {
            const [from, to] = key === 'callers' ? [link.other, chosen] : [chosen, link.other];
            if (onPathPair(wanted, from, to)) shown.add(link);
        }
        return { key, links, shown };
    };
    const sides = [side('callers'), side('callees')] as const;
    let room = MOST_FUNCTIONS - 1 - sides[0].shown.size - sides[1].shown.size;
    for (const key of opened) {
        const each = sides.find((found) => found.key === key);
        if (!each || room <= 0) continue;
        const behind = each.links.filter((link) => !each.shown.has(link));
        for (const link of most(behind, Math.min(OPENED, room), (entry) => weight(entry, measure))) {
            each.shown.add(link);
            room--;
        }
    }
    const [callers, callees] = sides.map(({ links, shown }) => ({ drawn: links.filter((link) => shown.has(link)), behind: links.filter((link) => !shown.has(link)) })) as [
        { drawn: Link[]; behind: Link[] },
        { drawn: Link[]; behind: Link[] },
    ];
    const full = room <= 0 && callers.behind.length + callees.behind.length > 0;
    const level = callers.drawn.length > 0 ? 1 : 0;
    const above = moreOf('callers', measure, callers.behind);
    const below = moreOf('callees', measure, callees.behind);
    boxes.push({ ...figuresOf(wanted, chosen), above, below, key: String(chosen), level, column: 0, parent: null });
    const boxOf = new Map([[chosen, 0]]);
    const add = (key: 'callers' | 'callees', drawn: Link[]) => {
        const over = key === 'callers';
        drawn.forEach((link, column) => {
            const index = boxes.length;
            const place = { level: over ? 0 : level + 1, column, parent: over ? null : 0 };
            if (link.other === null) boxes.push({ ...BLANK, kind: 'top', key: 'top', ...place });
            else {
                boxes.push({ ...figuresOf(wanted, link.other), key: `${key} ${link.other}`, ...place });
                if (!boxOf.has(link.other)) boxOf.set(link.other, index);
            }
            lines.push({
                from: over ? index : 0,
                to: over ? 0 : index,
                calls: link.calls,
                value: weight(link, measure),
                marked: over ? onPathPair(wanted, link.other, chosen) : onPathPair(wanted, chosen, link.other),
                under: !over,
            });
        });
    };
    add('callers', callers.drawn);
    add('callees', callees.drawn);
    wanted.path.forEach((to, at) => {
        const from = wanted.path[at - 1];
        if (from === undefined || from === chosen || to === chosen) return;
        const [start, end] = [boxOf.get(from), boxOf.get(to)];
        const link = (functions[from] as Fn).callees.find((each) => each.other === to);
        if (start !== undefined && end !== undefined && link) lines.push({ from: start, to: end, calls: link.calls, value: weight(link, measure), marked: true, under: false });
    });
    const others = boxes.flatMap((box, index) => (box.parent === 0 && box.id !== null ? otherCallers(wanted, boxes, boxOf, index, chosen) : []));
    return { boxes, lines, others, top: null, full };
}
