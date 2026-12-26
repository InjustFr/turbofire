import type { Box, CallDrawing, Fn, Line, Link, Measure } from './model.ts';
import { selfOf, totalOf } from './sentence.ts';

export const LEAST_SHARE = 0.01;
export const FIRST_FUNCTIONS = 60;
export const MOST_FUNCTIONS = 300;
export const MOST_LINES = 150;
const OPENED = 20;

export interface Wanted {
    functions: Fn[];
    measure: Measure;
    total: number;
    marked: number | null;
    path: number[];
    entry: number | null;
    opened: string[];
}

function sum(links: Link[], measure: Measure): { calls: number | null; value: number } {
    let calls: number | null = 0;
    let value = 0;
    for (const link of links) {
        calls = calls === null || link.calls === null ? null : calls + link.calls;
        value += link[measure];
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

function figuresOf({ functions, measure, marked, path }: Wanted, id: number, onPath = path.includes(id)) {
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
        grouped: 0,
        onPath,
        marked: id === marked,
    };
}

function groupOf(measure: Measure, links: Link[]) {
    const { calls, value } = sum(links, measure);
    return { kind: 'group' as const, id: null, name: '', self: 0, total: value, calls, selfCalls: undefined, grouped: links.length, onPath: false, marked: false };
}

const onPathPair = ({ path }: Wanted, from: number | null, to: number | null): boolean => from !== null && to !== null && path.indexOf(to) > 0 && path[path.indexOf(to) - 1] === from;

function limit(lines: Line[]): { lines: Line[]; leftOut: number } {
    const rank = (line: Line): number => (line.marked ? 2 : line.under ? 1 : 0);
    const counted = lines.filter((line) => line.counted).sort((a, b) => rank(b) - rank(a) || b.value - a.value);
    const kept = new Set(counted.slice(0, MOST_LINES));
    return { lines: lines.filter((line) => !line.counted || kept.has(line)), leftOut: counted.length - kept.size };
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

    for (const key of opened) {
        const from = key === 'top' ? null : Number(key);
        if (from !== null && !parents.has(from)) continue;
        const behind =
            from === null
                ? hiddenTops().map((id) => ({ id, value: totalOf(fn(id), measure) }))
                : hidden(from).map((link) => ({ id: link.other as number, value: link[measure] }));
        const joining = most(behind, OPENED, (each) => each.value).map((each) => each.id);
        for (const id of joining.sort((a, b) => a - b)) {
            if (parents.size >= MOST_FUNCTIONS) {
                full = true;
                break;
            }
            const first = fn(id).callers[0]?.other ?? null;
            parents.set(id, first !== null && first !== id && parents.has(first) ? first : from);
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

    const boxes: Box[] = [];
    const boxOf = new Map<number, number>();
    const lines: Line[] = [];
    let column = 0;
    type Item = { id: number | null; group: Link[] | null; level: number; parent: number | null };
    const items = (id: number | null, level: number, parent: number | null): Item[] => {
        const found: Item[] = (children.get(id) ?? []).map((child) => ({ id: child, group: null, level, parent }));
        const behind: Link[] =
            id === null ? hiddenTops().map((each) => ({ ...(fn(each).callers[0] as Link), other: each })) : hidden(id);
        if (behind.length > 0) found.push({ id, group: behind, level, parent });
        return found;
    };
    const stack = items(null, 0, null).reverse();
    for (let item = stack.pop(); item; item = stack.pop()) {
        const { id, group, level, parent } = item;
        const index = boxes.length;
        if (group) {
            const figures = groupOf(measure, group);
            boxes.push({ ...figures, key: `group ${id ?? 'top'}`, level, column, parent });
            if (parent !== null) lines.push({ from: parent, to: index, calls: figures.calls, value: figures.total, marked: false, under: true, counted: false });
            column++;
            continue;
        }
        boxes.push({ ...figuresOf(wanted, id as number), key: String(id), level, column, parent });
        boxOf.set(id as number, index);
        const below = items(id, level + 1, index);
        if (below.length === 0) column++;
        for (let at = below.length - 1; at >= 0; at--) stack.push(below[at] as Item);
    }
    for (const [id, from] of boxOf) {
        for (const link of fn(id).callees) {
            const to = link.other === null || link.other === id ? undefined : boxOf.get(link.other);
            if (to === undefined) continue;
            lines.push({ from, to, calls: link.calls, value: link[measure], marked: onPathPair(wanted, id, link.other), under: boxes[to]?.parent === from, counted: true });
        }
    }
    full ||= parents.size >= MOST_FUNCTIONS && boxes.some((box) => box.kind === 'group');
    return { boxes, ...limit(lines), full };
}

export function around(wanted: Wanted, chosen: number): CallDrawing {
    const { functions, measure, total, opened } = wanted;
    const fn = functions[chosen] as Fn;
    const boxes: Box[] = [];
    const lines: Line[] = [];

    const side = (key: 'callers' | 'callees') => {
        const links = fn[key].filter((link) => link.other !== chosen);
        const costly = links.filter((link) => link[measure] > 0 && link[measure] >= total * LEAST_SHARE);
        const shown = new Set(most(costly, FIRST_FUNCTIONS, (link) => link[measure]));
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
        for (const link of most(behind, Math.min(OPENED, room), (entry) => entry[measure])) {
            each.shown.add(link);
            room--;
        }
    }
    const [callers, callees] = sides.map(({ links, shown }) => ({ drawn: links.filter((link) => shown.has(link)), behind: links.filter((link) => !shown.has(link)) })) as [
        { drawn: Link[]; behind: Link[] },
        { drawn: Link[]; behind: Link[] },
    ];
    const full = room <= 0 && callers.behind.length + callees.behind.length > 0;
    const level = callers.drawn.length + callers.behind.length > 0 ? 1 : 0;
    boxes.push({ ...figuresOf(wanted, chosen), key: String(chosen), level, column: 0, parent: null });
    const add = (key: 'callers' | 'callees', { drawn, behind }: { drawn: Link[]; behind: Link[] }) => {
        const above = key === 'callers';
        const at = above ? 0 : level + 1;
        drawn.forEach((link, column) => {
            const index = boxes.length;
            const place = { level: at, column, parent: above ? null : 0 };
            if (link.other === null) {
                boxes.push({ kind: 'top', key: 'top', id: null, name: '', self: 0, total: 0, calls: null, selfCalls: undefined, grouped: 0, onPath: false, marked: false, ...place });
            } else boxes.push({ ...figuresOf(wanted, link.other), key: `${key} ${link.other}`, ...place });
            lines.push({
                from: above ? index : 0,
                to: above ? 0 : index,
                calls: link.calls,
                value: link[measure],
                marked: above ? onPathPair(wanted, link.other, chosen) : onPathPair(wanted, chosen, link.other),
                under: !above,
                counted: true,
            });
        });
        if (behind.length === 0) return;
        const index = boxes.length;
        const figures = groupOf(measure, behind);
        boxes.push({ ...figures, key, level: at, column: drawn.length, parent: above ? null : 0 });
        lines.push({ from: above ? index : 0, to: above ? 0 : index, calls: figures.calls, value: figures.total, marked: false, under: !above, counted: false });
    };
    add('callers', callers);
    add('callees', callees);
    if (level === 1) (boxes[0] as Box).parent = boxes.findIndex((box) => box.level === 0);
    return { boxes, ...limit(lines), full };
}
