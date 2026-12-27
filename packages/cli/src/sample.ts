import { analyze, type SampleCall, type SampleFunctionRow, type SampleProfile, isGarbageCollection } from '@turbofire/profile';
import { code, duration, identity, location, size, table } from './markdown.ts';
import { byFunction, origin, top } from './report.ts';
import { shorten } from './text.ts';

interface SampleLine {
    name: string;
    file: string | null;
    line: number;
    calls: number | null;
    estimatedSelfTimeNs: number;
    estimatedInclusiveTimeNs: number;
    estimatedSelfMemoryBytes: number | null;
    mainCaller: { name: string | null; estimatedInclusiveTimeNs: number } | null;
    lines?: ShownLine[];
}

interface ShownLine {
    line: number;
    estimatedSelfTimeShare: number;
    outsideFunction: boolean;
    possibleFunction: { name: string; line: number } | null;
}

function linesOf({ own }: SampleFunctionRow): ShownLine[] {
    if (own === null) return [];
    return own.lines.map(({ line, samples, outside, possible }) => ({
        line,
        estimatedSelfTimeShare: samples / own.samples,
        outsideFunction: outside,
        possibleFunction: possible === null ? null : { name: shorten(possible.name, 'ends'), line: possible.line },
    }));
}

const share = (part: number): string => (part < 0.01 ? '~<1%' : `~${Math.round(part * 100)}%`);

function inlined({ outsideFunction, possibleFunction: possible }: ShownLine): string {
    if (!outsideFunction) return '';
    const named = possible === null ? '' : `, possibly ${code(possible.name)} (declared on line ${possible.line})`;
    return `outside the function: this time is in code V8 inlined into it${named}`;
}

function linesTable(title: string, lines: ShownLine[]): string[] {
    const anyOutside = lines.some((entry) => entry.outsideFunction);
    return [
        `Lines of the self time of ${title}, with their estimated share of it:`,
        table(
            ['Line', 'Share', ...(anyOutside ? ['Inlined code'] : [])],
            lines.map((entry) => [entry.line, share(entry.estimatedSelfTimeShare), ...(anyOutside ? [inlined(entry)] : [])]),
        ),
    ];
}

export function linesMarkdown(functions: SampleFunctionRow[], index: number): string[] {
    const row = functions[index] as SampleFunctionRow;
    const lines = linesOf(row);
    return lines.length === 0 ? [] : linesTable(code(shorten(row.name, 'ends')), lines);
}

const isNodeOwn = ({ file }: SampleFunctionRow): boolean => file === null || file.startsWith('node:');

function ties(a: SampleFunctionRow, b: SampleFunctionRow): number {
    return (
        b.inclusive.estimatedTime - a.inclusive.estimatedTime ||
        b.self.estimatedTime - a.self.estimatedTime ||
        (b.inclusive.estimatedMemory ?? 0) - (a.inclusive.estimatedMemory ?? 0) ||
        (b.self.estimatedMemory ?? 0) - (a.self.estimatedMemory ?? 0) ||
        (b.calls ?? 0) - (a.calls ?? 0) ||
        byFunction(a, b)
    );
}

export function callersInOrder(functions: SampleFunctionRow[], callers: SampleCall[], self: number): SampleCall[] {
    const of = (call: SampleCall): SampleFunctionRow => functions[call.caller ?? -1] ?? ({ name: '', file: null, line: -1 } as SampleFunctionRow);
    return callers
        .filter((call) => call.caller !== self)
        .sort(
            (a, b) =>
                b.inclusive.estimatedTime - a.inclusive.estimatedTime ||
                (b.inclusive.estimatedMemory ?? 0) - (a.inclusive.estimatedMemory ?? 0) ||
                byFunction(of(a), of(b)),
        );
}

function mainCaller(functions: SampleFunctionRow[], callers: SampleCall[], self: number): SampleLine['mainCaller'] {
    const [main] = callersInOrder(functions, callers, self);
    if (!main) return null;
    return {
        name: main.caller === null ? null : shorten((functions[main.caller] as SampleFunctionRow).name, 'ends'),
        estimatedInclusiveTimeNs: main.inclusive.estimatedTime,
    };
}

export function lineOf(functions: SampleFunctionRow[], index: number): SampleLine {
    const { name, file, line, calls, self, inclusive, callers } = functions[index] as SampleFunctionRow;
    return {
        name: shorten(name, 'ends'),
        file: file === null ? null : shorten(file, 'end'),
        line,
        calls,
        estimatedSelfTimeNs: self.estimatedTime,
        estimatedInclusiveTimeNs: inclusive.estimatedTime,
        estimatedSelfMemoryBytes: self.estimatedMemory,
        mainCaller: mainCaller(functions, callers, index),
    };
}

export function sampleFacts(profile: SampleProfile, limit: number, functions = analyze(profile).functions) {
    const ranked = functions.filter((entry) => !isGarbageCollection(entry));
    const garbage = functions.find(isGarbageCollection)?.self.estimatedTime ?? 0;
    const rank = (figure: (entry: SampleFunctionRow) => number): SampleLine[] =>
        top(functions, (entry) => (isGarbageCollection(entry) ? 0 : figure(entry)), ties, limit).map((index) => lineOf(functions, index));
    const rankWithLines = (): SampleLine[] =>
        top(functions, (entry) => (isGarbageCollection(entry) ? 0 : entry.self.estimatedTime), ties, limit).map((index) => {
            const lines = linesOf(functions[index] as SampleFunctionRow);
            return { ...lineOf(functions, index), ...(lines.length === 0 ? {} : { lines }) };
        });
    const leftOut = (entry: SampleFunctionRow): boolean => isNodeOwn(entry) && entry.self.estimatedTime === 0;
    const leftOutCount = ranked.filter((entry) => leftOut(entry) && entry.inclusive.estimatedTime > 0).length;
    const php = profile.runtime === 'php';
    const allocated = profile.outside.estimatedMemory;
    const uncounted = profile.counts ? ranked.filter((entry) => entry.calls === null).length : null;

    const notes = [
        `${profile.memoryInterval === null ? 'Times are estimates' : 'Times and memory are estimates'} from sampling: a time sample every ${duration(profile.timeInterval)}${profile.memoryInterval === null ? '; memory is not measured' : `, and a memory sample every ${size(profile.memoryInterval)} allocated on average`}. A function shown at 0 was not caught by a sample, which does not mean it cost nothing.`,
        uncounted === null
            ? `Calls were not counted: ${php ? 'record a trace instead of a sample' : 'set TURBOFIRE_COUNTS=1'} to count them.`
            : `Call counts are exact, per function and not per caller. ${uncounted} of ${ranked.length} functions have no count.`,
    ];
    if (leftOutCount > 0) {
        notes.push(`${php ? 'Built-in functions' : "Node's own and native functions"} with no self time are left out of the inclusive ranking: ${leftOutCount} here.`);
    }

    return {
        mode: 'sample',
        ...origin(profile),
        estimatedTimeNs: profile.estimatedTime + (profile.estimatedIdle ?? 0),
        estimatedFunctionTimeNs: profile.estimatedTime - profile.outside.estimatedTime - garbage,
        estimatedGarbageCollectionTimeNs: garbage,
        estimatedOutsideTimeNs: profile.outside.estimatedTime,
        estimatedIdleTimeNs: profile.estimatedIdle,
        estimatedMemoryBytes: allocated === null ? null : functions.reduce((total, entry) => total + (entry.self.estimatedMemory ?? 0), allocated),
        estimatedOutsideMemoryBytes: allocated,
        timeIntervalNs: profile.timeInterval,
        memoryIntervalBytes: profile.memoryInterval,
        functionCount: ranked.length,
        uncountedFunctionCount: uncounted,
        leftOutOfInclusiveTimeCount: leftOutCount,
        notes,
        warnings: [
            ...(profile.counts ? ['Times are inflated: with counting on, V8 runs the program unoptimised.'] : []),
            ...(profile.droppedSamples ? [`${profile.droppedSamples} samples did not fit (limit turbofire.max_nodes): their time is counted in the closest caller that did.`] : []),
        ],
        rankings: {
            selfTime: rankWithLines(),
            inclusiveTime: rank((entry) => (leftOut(entry) ? 0 : entry.inclusive.estimatedTime)),
            memory: allocated === null ? null : rank((entry) => entry.self.estimatedMemory ?? 0),
            calls: profile.counts ? rank((entry) => entry.calls ?? 0) : null,
        },
    };
}

type SampleFacts = ReturnType<typeof sampleFacts>;

const TITLES: Record<keyof SampleFacts['rankings'], string> = {
    selfTime: 'Hottest by self time',
    inclusiveTime: 'Hottest by inclusive time',
    memory: 'By memory (allocated by the function itself)',
    calls: 'Most called',
};

export const COLUMNS = ['Function', 'Calls', 'Self', 'Inclusive', 'Allocated memory', 'Location', 'Main caller'];

export const time = (ns: number): string => `~${duration(ns)}`;
const memory = (bytes: number): string => `~${size(bytes)}`;

export function cells({ name, file, line, calls, mainCaller: main, ...figures }: Omit<SampleLine, 'lines'>): (string | number)[] {
    return [
        code(name),
        calls ?? 'not counted',
        time(figures.estimatedSelfTimeNs),
        time(figures.estimatedInclusiveTimeNs),
        figures.estimatedSelfMemoryBytes === null ? 'not measured' : memory(figures.estimatedSelfMemoryBytes),
        location(file, line),
        main ? `${main.name === null ? '(outside any function)' : code(main.name)} ${time(main.estimatedInclusiveTimeNs)}` : '',
    ];
}

export function sampleMarkdown(facts: SampleFacts): string {
    const { selfTime, inclusiveTime, memory: allocated } = facts.rankings;
    const { estimatedGarbageCollectionTimeNs: garbage, estimatedIdleTimeNs: idle, estimatedMemoryBytes: bytes, estimatedOutsideMemoryBytes: outside } = facts;
    const split = [
        `${time(facts.estimatedFunctionTimeNs)} in functions`,
        ...(idle === null ? [] : [`${time(garbage)} of garbage collection`]),
        `${time(facts.estimatedOutsideTimeNs)} outside any function`,
        ...(idle === null ? [] : [`${time(idle)} idle`]),
    ];
    const parts = [
        '# Turbofire profile',
        identity(facts),
        `Recording length ${time(facts.estimatedTimeNs)}: ${split.join(', ')}.`,
        ...(bytes === null || outside === null
            ? []
            : [`Memory allocated on the JavaScript heap ${memory(bytes)}, ${memory(outside)} of it outside any function. Memory outside that heap (\`Buffer\` contents) is not included.`]),
        `${facts.functionCount} functions.`,
        ...facts.notes,
        ...facts.warnings.map((warning) => `Warning: ${warning}`),
    ];
    if (selfTime.length + inclusiveTime.length + (allocated?.length ?? 0) === 0) parts.push('No sample landed in a function.');
    for (const [name, lines] of Object.entries(facts.rankings) as [keyof typeof TITLES, SampleLine[] | null][]) {
        if (lines === null || lines.length === 0) continue;
        parts.push(`## ${TITLES[name]}`, `${lines.length} of ${facts.functionCount} functions.`, table(COLUMNS, lines.map(cells)));
        lines.forEach((entry, at) => {
            if (entry.lines !== undefined) parts.push(...linesTable(`${code(entry.name)} (row ${at + 1} of the table above)`, entry.lines));
        });
    }
    return `${parts.join('\n\n')}\n`;
}
