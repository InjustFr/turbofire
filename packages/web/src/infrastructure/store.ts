import {
    analyze,
    compare,
    inflated,
    isGarbageCollection,
    LINE_NUMBERS,
    mainCaller,
    nodeRows,
    readProfile,
    visible,
    type Analysis,
    type Comparison,
    type Profile,
    type SampleAnalysis,
    type SampleCall,
    type Call,
    type Estimate,
    type Figures,
    type OwnLines,
} from '@turbofire/profile';
import type {
    CallerDifference,
    ComparisonDetail,
    ComparisonSummary,
    Detail,
    Difference,
    DifferenceKey,
    Direction,
    Fn,
    Link,
    NamedFlame,
    Only,
    Overview,
    Page,
    Row,
    SortKey,
    Summary,
} from '../domain/model.ts';
import type { LinkOrder } from './protocol.ts';
import { flame, merge, unfold, type Paths } from '../domain/flame.ts';
import { entryName } from '../domain/format.ts';
import { hottest, named, sentence } from '../domain/sentence.ts';
import { lift, path, type Tree } from '../domain/stack.ts';
import { verdict } from '../domain/verdict.ts';
import { differences, differs, matcher, order, page, sortKey } from '../domain/table.ts';

const SHOWN = 10;

export interface Loaded {
    summary: Summary;
    functions: Fn[];
    tree: Tree;
    mains: (Link | undefined)[];
    collector: number | null;
    slowest: number | null;
    hungriest: number | null;
    entry: number | null;
    orders: Map<string, Int32Array>;
    flames: Map<number, NamedFlame>;
    paths?: Paths;
}

function linkOf(call: Call | SampleCall, other: number | null): Link {
    return 'calls' in call
        ? { other, calls: call.calls, time: call.inclusive.time, memory: call.inclusive.peak }
        : { other, calls: null, time: call.inclusive.estimatedTime, memory: call.inclusive.estimatedMemory };
}

function shownOwn({ samples, lines }: OwnLines): OwnLines {
    return {
        samples,
        lines: lines.map(({ possible, ...line }) => ({ ...line, possible: possible === null ? null : { name: visible(possible.name), line: possible.line } })),
    };
}

function functionsOf(analysis: Analysis | SampleAnalysis, sampled: boolean): { functions: Fn[]; mains: (Link | undefined)[]; times: Float64Array; memory: Float64Array } {
    const mains: (Link | undefined)[] = [];
    const functions = analysis.functions.map((row, id): Fn => {
        const main = mainCaller<Call | SampleCall>(row.callers, id);
        mains.push(main && linkOf(main, main.caller));
        const self = row.self;
        const total = row.inclusive;
        return {
            name: visible(row.name),
            file: row.file === null ? null : visible(row.file),
            line: row.line,
            calls: row.calls,
            timePerCall: 'timePerCall' in row ? row.timePerCall : null,
            selfTime: 'time' in self ? self.time : self.estimatedTime,
            totalTime: 'time' in total ? total.time : total.estimatedTime,
            selfMemory: 'memory' in self ? self.memory : self.estimatedMemory,
            peak: sampled || !('peak' in self) ? null : self.peak,
            memory: 'peak' in self ? self.peak : self.estimatedMemory,
            totalMemory: 'peak' in total ? total.peak : total.estimatedMemory,
            own: 'own' in row && row.own !== null ? shownOwn(row.own) : null,
            callers: row.callers.map((call) => linkOf(call, call.caller)),
            callees: row.callees.map((call) => linkOf(call, call.callee)),
        };
    });
    const nodes: (Figures | Estimate)[] = analysis.nodes;
    const times = Float64Array.from(nodes, (node) => ('time' in node ? node.time : node.estimatedTime));
    const memory = Float64Array.from(nodes, (node) => ('peak' in node ? node.peak : (node.estimatedMemory ?? 0)));
    return { functions, mains, times, memory };
}

export function load(text: string): Loaded {
    const profile: Profile = readProfile(text);
    const sampled = profile.mode === 'sample';
    const analysis = analyze(profile);
    const { functions, mains, times, memory } = functionsOf(analysis, sampled);
    const links: { parent: number }[] = profile.nodes;
    const parents = Int32Array.from(links, (node) => node.parent);
    const calls = functions.some((fn) => fn.calls === null) ? null : functions.reduce((total, fn) => total + (fn.calls ?? 0), 0);
    const header = {
        label: visible(profile.label),
        runtime: visible(profile.runtime),
        runtimeVersion: visible(profile.runtimeVersion),
        createdAt: profile.createdAt,
        functionCount: functions.length,
        memory:
            profile.mode === 'sample' && profile.memoryInterval === null
                ? null
                : functions.reduce((total, fn) => total + (fn.memory ?? 0), profile.mode === 'trace' ? profile.outside.peak : (profile.outside.estimatedMemory ?? 0)),
        calls,
    };
    const summary: Summary =
        profile.mode === 'trace'
            ? {
                  ...header,
                  sampled,
                  counts: false,
                  time: profile.time,
                  idle: null,
                  outside: profile.outside.time,
                  peakMemory: profile.peakMemory,
                  droppedCalls: profile.droppedCalls,
                  droppedSamples: 0,
                  inflatedTotal: inflated(calls ?? 0, profile.time),
              }
            : {
                  ...header,
                  sampled,
                  counts: profile.counts,
                  time: profile.estimatedTime,
                  idle: profile.estimatedIdle,
                  outside: profile.outside.estimatedTime,
                  peakMemory: null,
                  droppedCalls: 0,
                  droppedSamples: profile.droppedSamples ?? 0,
                  inflatedTotal: false,
              };
    const rows = nodeRows(profile);
    const made = profile.mode === 'trace' ? Float64Array.from(profile.nodes, (node) => node.calls) : null;
    const tree = { parents, rows, times, memory, calls: made };
    const entry = functions.findIndex((fn, id) => (sampled || id === rows[0]) && entryName(fn.name, fn.file, summary.label) !== fn.name);
    const script = functions[entry];
    if (script) {
        script.name = entryName(script.name, script.file, summary.label);
        if (sampled) lift(tree, entry);
    }
    const found = analysis.functions.findIndex(isGarbageCollection);
    const collector = found === -1 ? null : found;
    const hungriest = hottest(functions, collector, 'memory');
    return {
        summary,
        functions,
        tree,
        mains,
        collector,
        slowest: hottest(functions, collector),
        hungriest: hungriest !== null && ((functions[hungriest] as Fn).memory ?? 0) > 0 ? hungriest : null,
        entry: script ? entry : null,
        orders: new Map(),
        flames: new Map(),
    };
}

function rowOf({ functions }: Loaded, id: number): Row {
    const fn = functions[id] as Fn;
    const first = fn.callers[0];
    return {
        ...named(functions, id),
        calls: fn.calls,
        timePerCall: fn.timePerCall,
        selfTime: fn.selfTime,
        totalTime: fn.totalTime,
        memory: fn.peak ?? fn.selfMemory,
        caller: first === undefined ? undefined : first.other === null ? null : named(functions, first.other),
        otherCallers: fn.callers.slice(1).filter((link) => link.other !== id).length,
    };
}

function keyOf({ functions }: Loaded, key: SortKey): (id: number) => number | string | null {
    const caller = (id: number): string | null => {
        const other = (functions[id] as Fn).callers[0]?.other;
        return other === null || other === undefined ? null : (functions[other] as Fn).name;
    };
    return sortKey(functions, key, caller);
}

export function table(loaded: Loaded, key: SortKey, direction: Direction, search: string, wanted: number): Page<Row> {
    const { functions, orders } = loaded;
    const cached = `${key} ${direction}`;
    let ids = orders.get(cached);
    if (!ids) {
        ids = order(functions.length, keyOf(loaded, key), key === 'call' ? 'asc' : direction);
        orders.set(cached, ids);
    }
    if (search !== '') {
        const matches = matcher(search);
        ids = ids.filter((id) => matches(functions[id] as Fn));
    }
    const found = page(ids, wanted);
    return { ...found, rows: found.rows.map((id) => rowOf(loaded, id)) };
}

function telling(loaded: Loaded, key: SortKey, direction: Direction): Page<Row> {
    const { functions, entry, slowest, mains } = loaded;
    const picked = new Set<number>();
    if (functions.length > SHOWN) {
        for (const id of [entry, slowest, slowest === null ? null : mains[slowest]?.other]) if (typeof id === 'number') picked.add(id);
        const costly = order(functions.length, (id) => (functions[id] as Fn).selfTime, 'desc');
        for (let at = 0; picked.size < SHOWN; at++) picked.add(costly[at] as number);
    } else functions.forEach((_, id) => picked.add(id));
    let ids = [...picked].sort((a, b) => a - b);
    if (key !== 'call') {
        const of = keyOf(loaded, key);
        ids = Array.from(order(ids.length, (at) => of(ids[at] as number), direction), (at) => ids[at] as number);
    }
    return { rows: ids.map((id) => rowOf(loaded, id)), total: functions.length, page: 1, pages: 1 };
}

export function pathsOf(loaded: Loaded): Paths {
    loaded.paths ??= merge(loaded.tree);
    return loaded.paths;
}

export function namesOf(functions: Fn[], ids: (number | null)[]): Record<number, string> {
    const names: Record<number, string> = {};
    for (const id of ids) if (id !== null) names[id] = (functions[id] as Fn).name;
    return names;
}

function flameOf(loaded: Loaded, least: number): NamedFlame | null {
    const { summary, functions, flames, slowest } = loaded;
    if (summary.time === 0 || functions.length === 0) return null;
    let drawn = flames.get(least);
    if (!drawn) {
        const paths = pathsOf(loaded);
        const { chain, folded, level, spread } = unfold(paths, paths.time, summary.time, least, slowest);
        const blocks = flame(paths, { values: paths.time, total: summary.time, least, keep: chain, folded });
        for (const block of blocks.blocks) if (chain[block.level] === block.path) block.kept = true;
        const names = namesOf(functions, [...blocks.blocks.map((block) => block.id), slowest]);
        drawn = { ...blocks, names, marked: slowest, hotLevel: level, folded, spread };
        flames.set(least, drawn);
    }
    return drawn;
}

export function inflatedNames({ summary, functions }: Loaded): string[] {
    if (summary.sampled) return [];
    return functions
        .filter((fn) => inflated(fn.calls ?? 0, fn.selfTime))
        .sort((a, b) => (b.calls ?? 0) - (a.calls ?? 0))
        .slice(0, 10)
        .map((fn) => fn.name);
}

export function overview(loaded: Loaded, key: SortKey, direction: Direction, least: number): Overview {
    const { summary, functions, mains, collector } = loaded;
    const facts = sentence(functions, summary.time, summary.outside, (id) => mains[id], collector);
    const rows = telling(loaded, key, direction);
    const garbage = collector === null || summary.time === 0 ? null : (functions[collector] as Fn).selfTime / summary.time;
    return { summary, sentence: facts, table: rows, inflated: inflatedNames(loaded), garbage, flame: flameOf(loaded, least) };
}

export function detail(loaded: Loaded, id: number, callersOrder: LinkOrder, calleesOrder: LinkOrder): Detail | null {
    const { summary, functions, tree, mains, slowest } = loaded;
    const fn = functions[id];
    if (!fn) return null;
    const related = (links: Link[], { sort, dir, page: wanted }: LinkOrder) => {
        const rows = links.map(({ other, calls, time }) =>
            other === null
                ? { id: null, name: summary.label, file: null, line: 0, calls, time }
                : { ...named(functions, other), calls, time },
        );
        type Entry = (typeof rows)[number];
        if (sort === 'call') return page(rows, wanted);
        const key = (index: number) => (sort === 'name' ? (rows[index] as Entry).name.toLowerCase() : (rows[index] as Entry)[sort]);
        return page(Array.from(order(rows.length, key, dir), (index) => rows[index] as Entry), wanted);
    };
    const { callers, callees, ...figures } = fn;
    const found = path(tree, id, mains[id]?.other);
    const paths = pathsOf(loaded);
    let block: number | null = null;
    for (let each = 0; each < paths.count; each++) {
        if (paths.row[each] === id && (block === null || (paths.time[each] as number) > (paths.time[block] as number))) block = each;
    }
    return {
        block,
        summary,
        fn: { ...figures, id },
        inflated: !summary.sampled && inflated(fn.calls ?? 0, fn.selfTime),
        slowest: id === slowest,
        stack: found.ids.map((each) => named(functions, each)),
        severalPaths: found.several,
        callers: related(callers, callersOrder),
        callees: related(callees, calleesOrder) as Detail['callees'],
    };
}

export interface Compared {
    summary: ComparisonSummary;
    functions: Difference[];
    callers: Comparison['functions'][number]['callers'][];
}

export const MOST_COMPARED = 200_000;

export function comparison(beforeText: string, afterText: string): Compared | 'tooManyFunctions' {
    const before = readProfile(beforeText);
    const after = readProfile(afterText);
    if (before.functions.length > MOST_COMPARED || after.functions.length > MOST_COMPARED) return 'tooManyFunctions';
    const result = compare(before, after);
    const functions = result.functions.map((entry, id): Difference => {
        const { name, file, status, lineBefore, lineAfter, groupedBefore, groupedAfter, calls, selfTime, timePerCall, selfMemory } = entry;
        const names = { name: visible(name), file: file === null ? null : visible(file) };
        const figures = { calls, selfTime, totalTime: entry.inclusiveTime, timePerCall, selfMemory, peak: entry.selfPeak };
        return { id, ...names, status, lineBefore, lineAfter, groupedBefore, groupedAfter, twin: false, ...figures };
    });
    for (const profile of [before, after]) {
        const first = profile.nodes[0];
        const raw = first && profile.functions[first.function];
        if (!raw) continue;
        const name = visible(raw.name.replace(LINE_NUMBERS, ''));
        const file = raw.file === null ? null : visible(raw.file.replace(LINE_NUMBERS, ''));
        const entry = functions.find((each) => each.name === name && each.file === file);
        if (entry) entry.name = entryName(name, file, visible(profile.label));
    }
    const named = new Map<string, number>();
    for (const { name } of functions) named.set(name, (named.get(name) ?? 0) + 1);
    for (const entry of functions) entry.twin = (named.get(entry.name) as number) > 1;
    const differing = functions.filter(differs).length;
    const side = (profile: Profile, droppedCalls: number) => ({
        label: visible(profile.label),
        runtime: visible(profile.runtime),
        runtimeVersion: visible(profile.runtimeVersion),
        createdAt: profile.createdAt,
        droppedCalls,
        empty: profile.nodes.length === 0,
    });
    const summary: ComparisonSummary = {
        before: side(before, result.droppedCalls.before),
        after: side(after, result.droppedCalls.after),
        time: result.time,
        peakMemory: result.peakMemory,
        calls: result.calls,
        functionCount: result.functionCount,
        newFunctions: functions.filter((entry) => entry.status === 'new').length,
        goneFunctions: functions.filter((entry) => entry.status === 'gone').length,
        differing,
        verdict: verdict(result.time, functions, differing > 0),
        labelsDiffer: result.labelsDiffer,
        versionsDiffer: result.versionsDiffer,
        pathsDiffer: result.pathsDiffer,
        inflated: functions
            .filter(
                ({ calls, selfTime }) =>
                    (calls.difference !== 0 || selfTime.difference !== 0) &&
                    (inflated(calls.before ?? 0, selfTime.before ?? 0) || inflated(calls.after ?? 0, selfTime.after ?? 0)),
            )
            .slice(0, 10)
            .map((entry) => entry.name),
    };
    return { summary, functions, callers: result.functions.map((entry) => entry.callers) };
}

export function differencePage({ functions }: Compared, key: DifferenceKey, direction: Direction, only: Only, wanted: number): Page<Difference> {
    return page(differences(functions, key, direction, only), wanted);
}

export function differenceDetail({ functions, callers }: Compared, id: number, wanted: number): ComparisonDetail | null {
    const fn = functions[id];
    if (!fn) return null;
    const sorted = (callers[id] ?? []).toSorted((a, b) => Math.abs(b.calls.difference) - Math.abs(a.calls.difference));
    const found = page(sorted, wanted);
    const rows = found.rows.map(
        (call): CallerDifference => ({
            id: call.caller,
            name: call.caller === null ? null : (functions[call.caller] as Difference).name,
            file: call.caller === null ? null : (functions[call.caller] as Difference).file,
            twin: call.caller !== null && (functions[call.caller] as Difference).twin,
            status: call.status,
            calls: call.calls,
            totalTime: call.inclusiveTime,
        }),
    );
    return { fn, callers: { ...found, rows } };
}
