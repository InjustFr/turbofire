import {
    analyze,
    compare,
    inflated,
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
    Only,
    Overview,
    Page,
    Row,
    SortKey,
    Summary,
} from '../domain/model.ts';
import { path, route, type Tree } from '../domain/route.ts';
import { named, sentence } from '../domain/sentence.ts';
import { differences, differs, matcher, order, page, PAGE_SIZE, sortKey } from '../domain/table.ts';

export interface Loaded {
    summary: Summary;
    functions: Fn[];
    tree: Tree;
    mains: (Link | undefined)[];
    orders: Map<string, Int32Array>;
}

function linkOf(call: Call | SampleCall, other: number | null): Link {
    return 'calls' in call
        ? { other, calls: call.calls, time: call.inclusive.time }
        : { other, calls: null, time: call.inclusive.estimatedTime };
}

function functionsOf(analysis: Analysis | SampleAnalysis, sampled: boolean): { functions: Fn[]; mains: (Link | undefined)[]; times: Float64Array } {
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
            callers: row.callers.map((call) => linkOf(call, call.caller)),
            callees: row.callees.map((call) => linkOf(call, call.callee)),
        };
    });
    const nodes: (Figures | Estimate)[] = analysis.nodes;
    const times = Float64Array.from(nodes, (node) => ('time' in node ? node.time : node.estimatedTime));
    return { functions, mains, times };
}

export function load(text: string): Loaded {
    const profile: Profile = readProfile(text);
    const sampled = profile.mode === 'sample';
    const analysis = analyze(profile);
    const { functions, mains, times } = functionsOf(analysis, sampled);
    const links: { parent: number }[] = profile.nodes;
    const parents = Int32Array.from(links, (node) => node.parent);
    const calls = functions.some((fn) => fn.calls === null) ? null : functions.reduce((total, fn) => total + (fn.calls ?? 0), 0);
    const header = {
        label: visible(profile.label),
        runtime: visible(profile.runtime),
        runtimeVersion: visible(profile.runtimeVersion),
        createdAt: profile.createdAt,
        functionCount: functions.length,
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
                  inflatedTotal: false,
              };
    return { summary, functions, tree: { parents, rows: nodeRows(profile), times }, mains, orders: new Map() };
}

function rowOf({ functions, mains }: Loaded, id: number): Row {
    const fn = functions[id] as Fn;
    const main = mains[id];
    return {
        ...named(functions, id),
        calls: fn.calls,
        timePerCall: fn.timePerCall,
        selfTime: fn.selfTime,
        totalTime: fn.totalTime,
        memory: fn.peak ?? fn.selfMemory,
        mainCaller: main === undefined ? undefined : main.other === null ? null : named(functions, main.other),
        mainCallerCalls: main?.calls ?? null,
    };
}

export function table(loaded: Loaded, key: SortKey, direction: Direction, search: string, wanted: number, size = PAGE_SIZE): Page<Row> {
    const { functions, mains, orders } = loaded;
    const cached = `${key} ${direction}`;
    let ids = orders.get(cached);
    if (!ids) {
        const caller = (id: number): string | null => {
            const other = mains[id]?.other;
            return other === null || other === undefined ? null : (functions[other] as Fn).name;
        };
        ids = order(functions.length, sortKey(functions, key, caller), direction);
        orders.set(cached, ids);
    }
    if (search !== '') {
        const matches = matcher(search);
        ids = ids.filter((id) => matches(functions[id] as Fn));
    }
    const found = page(ids, wanted, size);
    return { ...found, rows: found.rows.map((id) => rowOf(loaded, id)) };
}

function routeTo(loaded: Loaded, target: number | null) {
    const { functions, tree, mains, summary } = loaded;
    const ids = target === null ? [] : path(tree, target, mains[target]?.other);
    return route(functions, ids, summary.label, summary.time);
}

export function overview(loaded: Loaded, key: SortKey, direction: Direction): Overview {
    const { summary, functions, mains } = loaded;
    const facts = sentence(functions, summary.time, summary.outside, (id) => mains[id]);
    const rows = table(loaded, key, direction, '', 1, 10);
    const listed = new Set([...rows.rows.map((row) => row.id), ...(facts.target ? [facts.target.id] : [])]);
    const names = summary.sampled
        ? []
        : [...listed].map((id) => functions[id] as Fn).filter((fn) => inflated(fn.calls ?? 0, fn.selfTime)).map((fn) => fn.name);
    return { summary, sentence: facts, route: routeTo(loaded, facts.target?.id ?? null), table: rows, inflated: names };
}

export function detail(loaded: Loaded, id: number, callersPage: number, calleesPage: number): Detail | null {
    const { summary, functions } = loaded;
    const fn = functions[id];
    if (!fn) return null;
    const related = (links: Link[], wanted: number) => {
        const found = page(links.toSorted((a, b) => b.time - a.time), wanted);
        return {
            ...found,
            rows: found.rows.map(({ other, calls, time }) =>
                other === null
                    ? { id: null, name: summary.label, file: null, line: 0, calls, time }
                    : { ...named(functions, other), calls, time },
            ),
        };
    };
    const { callers, callees, ...figures } = fn;
    return {
        summary,
        fn: { ...figures, id },
        inflated: !summary.sampled && inflated(fn.calls ?? 0, fn.selfTime),
        route: routeTo(loaded, id),
        callers: related(callers, callersPage),
        callees: related(callees, calleesPage) as Detail['callees'],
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
        return { id, ...names, status, lineBefore, lineAfter, groupedBefore, groupedAfter, ...figures };
    });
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
        differing: functions.filter(differs).length,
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
            status: call.status,
            calls: call.calls,
            totalTime: call.inclusiveTime,
        }),
    );
    return { fn, callers: { ...found, rows } };
}
