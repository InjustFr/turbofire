import { chainTo, childrenOf, flame, within, type Paths } from '../domain/flame.ts';
import { around, callGraph } from '../domain/graph.ts';
import type { CallRow, CallSortKey, CallsPage, Direction, Fn, Link, Measure, PathRow, PathSortKey, FlamePage } from '../domain/model.ts';
import { named, totalOf } from '../domain/sentence.ts';
import { path } from '../domain/stack.ts';
import { matcher, order, page } from '../domain/table.ts';
import { inflatedNames, namesOf, pathsOf, type Loaded } from './store.ts';

const MOST_CALLERS = 500;

interface Calls {
    caller: Int32Array;
    callee: Int32Array;
    links: Link[];
}

interface Kept {
    calls?: Calls;
    orders: Map<string, Int32Array>;
    paths: Map<Measure, number[]>;
    selves: Map<Measure, Float64Array>;
}

const kept = new WeakMap<Loaded, Kept>();

function keep(loaded: Loaded): Kept {
    let found = kept.get(loaded);
    if (!found) {
        found = { orders: new Map(), paths: new Map(), selves: new Map() };
        kept.set(loaded, found);
    }
    return found;
}

function facts(loaded: Loaded, wanted: Measure) {
    const { summary, slowest, hungriest } = loaded;
    const measure = summary.memory === null ? 'time' : wanted;
    const total = measure === 'time' ? summary.time : (summary.memory ?? 0);
    const drawable = loaded.functions.some((fn) => totalOf(fn, measure) > 0);
    const marked = !drawable ? null : measure === 'time' ? slowest : hungriest;
    return { drawable, facts: { summary, inflated: inflatedNames(loaded), measure, total, marked } };
}

function markedPath(loaded: Loaded, measure: Measure, marked: number | null): number[] {
    if (marked === null) return [];
    const { paths } = keep(loaded);
    let found = paths.get(measure);
    if (!found) {
        const { parents, rows, times, memory } = loaded.tree;
        found = path({ parents, rows, times: measure === 'time' ? times : memory }, marked, loaded.mains[marked]?.other).ids;
        paths.set(measure, found);
    }
    return found;
}

function callsOf(loaded: Loaded): Calls {
    const cache = keep(loaded);
    if (cache.calls) return cache.calls;
    const { functions, tree } = loaded;
    const size = functions.length;
    const pair = (caller: number, callee: number): number => (caller + 1) * size + callee;
    const seen = new Map<number, number>();
    const first = new Int32Array(size).fill(-1);
    tree.rows.forEach((callee, node) => {
        const parent = tree.parents[node] as number;
        const key = pair(parent === -1 ? -1 : (tree.rows[parent] as number), callee);
        if ((functions[callee] as Fn).callers.length > 1 && !seen.has(key)) seen.set(key, node);
        if (first[callee] === -1) first[callee] = node;
    });
    const caller: number[] = [];
    const callee: number[] = [];
    const links: Link[] = [];
    const at: number[] = [];
    functions.forEach((fn, id) => {
        for (const link of fn.callers) {
            caller.push(link.other ?? -1);
            callee.push(id);
            links.push(link);
            at.push(seen.get(pair(link.other ?? -1, id)) ?? (first[id] as number));
        }
    });
    const inOrder = order(links.length, (index) => at[index] as number, 'asc');
    cache.calls = {
        caller: inOrder.map((index) => caller[index] as number),
        callee: inOrder.map((index) => callee[index] as number),
        links: Array.from(inOrder, (index) => links[index] as Link),
    };
    return cache.calls;
}

function callRows(loaded: Loaded, measure: Measure, chosen: number | null, sort: CallSortKey, dir: Direction, wanted: number) {
    const { functions } = loaded;
    const { caller, callee, links } = callsOf(loaded);
    const { orders } = keep(loaded);
    const cached = `${sort} ${dir} ${sort === 'value' ? measure : ''}`;
    let ids = orders.get(cached);
    if (!ids) {
        const nameOf = (id: number): string | null => (id === -1 ? null : (functions[id] as Fn).name.toLowerCase());
        const key = (index: number): number | string | null => {
            if (sort === 'caller') return nameOf(caller[index] as number);
            if (sort === 'name') return nameOf(callee[index] as number);
            if (sort === 'calls') return (links[index] as Link).calls;
            return sort === 'value' ? (links[index] as Link)[measure] : index;
        };
        ids = order(links.length, key, sort === 'call' ? 'asc' : dir);
        orders.set(cached, ids);
    }
    if (chosen !== null) ids = ids.filter((index) => caller[index] === chosen || callee[index] === chosen);
    const found = page(ids, wanted);
    const rows = found.rows.map((index): CallRow => {
        const from = caller[index] as number;
        const link = links[index] as Link;
        return { key: index, caller: from === -1 ? null : named(functions, from), fn: named(functions, callee[index] as number), calls: link.calls, value: link[measure] ?? 0 };
    });
    return { ...found, rows };
}

export interface CallsWanted {
    measure: Measure;
    fn: number | null;
    opened: string[];
    last?: number | null;
    sort: CallSortKey;
    dir: Direction;
    page: number;
}

export function callsPage(loaded: Loaded, { measure: asked, fn, opened, last, sort, dir, page: wanted }: CallsWanted): CallsPage | null {
    const { functions, entry } = loaded;
    if (fn !== null && !functions[fn]) return null;
    const { drawable, facts: known } = facts(loaded, asked);
    const { measure, total, marked } = known;
    const chosen = fn === null ? null : named(functions, fn);
    if (!drawable) return { ...known, chosen, drawing: null, rows: page<CallRow>([], 1) };
    const graph = { functions, measure, total, marked, path: markedPath(loaded, measure, marked), entry, opened, last: last ?? null };
    const drawing = fn === null ? callGraph(graph) : around(graph, fn);
    return { ...known, chosen, drawing, rows: callRows(loaded, measure, fn, sort, dir, wanted) };
}

function selvesOf(loaded: Loaded, measure: Measure, paths: Paths): Float64Array {
    const { selves } = keep(loaded);
    let found = selves.get(measure);
    if (!found) {
        const values = paths[measure];
        found = values.slice();
        for (let each = 0; each < paths.count; each++) {
            const up = paths.above[each] as number;
            if (up !== -1) found[up] = (found[up] as number) - (values[each] as number);
        }
        selves.set(measure, found);
    }
    return found;
}

export interface FlameWanted {
    measure: Measure;
    zoom: number | null;
    find: string;
    group: number | null;
    sort: PathSortKey;
    dir: Direction;
    page: number;
    least: number;
}

export function flamePage(loaded: Loaded, { measure: asked, zoom, find, group, sort, dir, page: wanted, least }: FlameWanted): FlamePage {
    const { functions } = loaded;
    const { drawable, facts: known } = facts(loaded, asked);
    const { measure, total, marked } = known;
    const empty = { ...known, flame: null, zoom: null, callers: [], skipped: 0, rows: page<PathRow>([], 1), found: null };
    if (!drawable) return empty;

    const paths = pathsOf(loaded);
    const values = paths[measure];
    const selves = selvesOf(loaded, measure, paths);
    const from = zoom !== null && zoom >= 0 && zoom < paths.count ? zoom : -1;
    const scale = from === -1 ? total : (values[from] as number);
    const hits = new Uint8Array(find === '' ? 0 : functions.length);
    if (find !== '') {
        const matches = matcher(find);
        functions.forEach((fn, id) => (hits[id] = Number(matches(fn))));
    }
    const idOf = (each: number): number => paths.row[each] as number;
    const rowOf = (each: number): PathRow => {
        const up = paths.above[each] as number;
        return {
            path: each,
            fn: named(functions, idOf(each)),
            caller: up === -1 ? null : named(functions, idOf(up)),
            calls: paths.calls?.[each] ?? null,
            total: values[each] as number,
            self: selves[each] as number,
            share: (values[each] as number) / total,
        };
    };

    const drawn = flame(paths, { values, total, least, from });
    for (const block of drawn.blocks) if (find !== '' && block.id !== null) block.match = hits[block.id] === 1;
    const names = namesOf(functions, [...drawn.blocks.map((block) => block.id), marked]);

    let listed: number[] = [];
    let found: FlamePage['found'] = null;
    if (find !== '') {
        const inside = within(paths, from);
        const matched = new Set<number>();
        for (let each = 0; each < paths.count; each++) {
            if (!inside[each] || !hits[idOf(each)]) continue;
            listed.push(each);
            matched.add(idOf(each));
        }
        found = { functions: matched.size, paths: listed.length };
    }
    if (group !== null && group >= -1 && group < paths.count) {
        listed = childrenOf(paths, group).filter((each) => (values[each] as number) < scale * least || values[each] === 0);
    } else if (find === '') listed = childrenOf(paths, from);

    const key = (index: number): number | string | null => {
        const each = listed[index] as number;
        if (sort === 'name') return (functions[idOf(each)] as Fn).name.toLowerCase();
        if (sort === 'caller') return paths.above[each] === -1 ? null : (functions[idOf(paths.above[each] as number)] as Fn).name.toLowerCase();
        if (sort === 'calls') return paths.calls?.[each] ?? null;
        if (sort === 'self') return selves[each] as number;
        return sort === 'call' ? index : (values[each] as number);
    };
    const rows = page(order(listed.length, key, sort === 'call' ? 'asc' : dir), wanted);

    const above = from === -1 ? [] : chainTo(paths, from).slice(0, -1);
    const callers = above.length > MOST_CALLERS ? [...above.slice(0, 3), ...above.slice(3 - MOST_CALLERS)] : above;
    return {
        ...known,
        flame: { ...drawn, names, marked, hotLevel: null, folded: [], spread: null },
        zoom: from === -1 ? null : rowOf(from),
        callers: callers.map((each) => ({ path: each, name: (functions[idOf(each)] as Fn).name })),
        skipped: above.length - callers.length,
        rows: { ...rows, rows: rows.rows.map((index) => rowOf(listed[index] as number)) },
        found,
    };
}
