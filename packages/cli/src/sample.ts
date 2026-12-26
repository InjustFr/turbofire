import { analyze, type SampleCall, type SampleFunctionRow, type SampleProfile } from '@turbofire/profile';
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
    estimatedSelfMemoryBytes: number;
    mainCaller: { name: string | null; estimatedInclusiveTimeNs: number } | null;
}

const isGarbageCollection = ({ name, file, line }: SampleFunctionRow): boolean =>
    name === '(garbage collector)' && file === null && line === 0;

const isNodeOwn = ({ file }: SampleFunctionRow): boolean => file === null || file.startsWith('node:');

function ties(a: SampleFunctionRow, b: SampleFunctionRow): number {
    return (
        b.inclusive.estimatedTime - a.inclusive.estimatedTime ||
        b.self.estimatedTime - a.self.estimatedTime ||
        b.inclusive.estimatedMemory - a.inclusive.estimatedMemory ||
        b.self.estimatedMemory - a.self.estimatedMemory ||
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
                b.inclusive.estimatedMemory - a.inclusive.estimatedMemory ||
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
    const leftOut = (entry: SampleFunctionRow): boolean => isNodeOwn(entry) && entry.self.estimatedTime === 0;
    const leftOutCount = ranked.filter((entry) => leftOut(entry) && entry.inclusive.estimatedTime > 0).length;
    const uncounted = profile.counts ? ranked.filter((entry) => entry.calls === null).length : null;

    const notes = [
        `Times and memory are estimates from sampling: a time sample every ${duration(profile.timeInterval)}, and a memory sample every ${size(profile.memoryInterval)} allocated on average. A function shown at 0 was not caught by a sample, which does not mean it cost nothing.`,
        uncounted === null
            ? 'Calls were not counted: set TURBOFIRE_COUNTS=1 to count them.'
            : `Call counts are exact, per function and not per caller. ${uncounted} of ${ranked.length} functions have no count.`,
    ];
    if (leftOutCount > 0) {
        notes.push(`Node's own and native functions with no self time are left out of the inclusive ranking: ${leftOutCount} here.`);
    }

    return {
        mode: 'sample',
        ...origin(profile),
        estimatedTimeNs: profile.estimatedTime + profile.estimatedIdle,
        estimatedFunctionTimeNs: profile.estimatedTime - profile.outside.estimatedTime - garbage,
        estimatedGarbageCollectionTimeNs: garbage,
        estimatedOutsideTimeNs: profile.outside.estimatedTime,
        estimatedIdleTimeNs: profile.estimatedIdle,
        estimatedMemoryBytes: functions.reduce((total, entry) => total + entry.self.estimatedMemory, profile.outside.estimatedMemory),
        estimatedOutsideMemoryBytes: profile.outside.estimatedMemory,
        timeIntervalNs: profile.timeInterval,
        memoryIntervalBytes: profile.memoryInterval,
        functionCount: ranked.length,
        uncountedFunctionCount: uncounted,
        leftOutOfInclusiveTimeCount: leftOutCount,
        notes,
        warnings: profile.counts ? ['Times are inflated: with counting on, V8 runs the program unoptimised.'] : [],
        rankings: {
            selfTime: rank((entry) => entry.self.estimatedTime),
            inclusiveTime: rank((entry) => (leftOut(entry) ? 0 : entry.inclusive.estimatedTime)),
            memory: rank((entry) => entry.self.estimatedMemory),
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

export function cells({ name, file, line, calls, mainCaller: main, ...figures }: SampleLine): (string | number)[] {
    return [
        code(name),
        calls ?? 'not counted',
        time(figures.estimatedSelfTimeNs),
        time(figures.estimatedInclusiveTimeNs),
        memory(figures.estimatedSelfMemoryBytes),
        location(file, line),
        main ? `${main.name === null ? '(outside any function)' : code(main.name)} ${time(main.estimatedInclusiveTimeNs)}` : '',
    ];
}

export function sampleMarkdown(facts: SampleFacts): string {
    const { selfTime, inclusiveTime, memory: allocated } = facts.rankings;
    const parts = [
        '# Turbofire profile',
        identity(facts),
        `Recording length ${time(facts.estimatedTimeNs)}: ${time(facts.estimatedFunctionTimeNs)} in functions, ${time(facts.estimatedGarbageCollectionTimeNs)} of garbage collection, ${time(facts.estimatedOutsideTimeNs)} outside any function, ${time(facts.estimatedIdleTimeNs)} idle.`,
        `Memory allocated on the JavaScript heap ${memory(facts.estimatedMemoryBytes)}, ${memory(facts.estimatedOutsideMemoryBytes)} of it outside any function. Memory outside that heap (\`Buffer\` contents) is not included.`,
        `${facts.functionCount} functions.`,
        ...facts.notes,
        ...facts.warnings.map((warning) => `Warning: ${warning}`),
    ];
    if (selfTime.length + inclusiveTime.length + allocated.length === 0) parts.push('No sample landed in a function.');
    for (const [name, lines] of Object.entries(facts.rankings) as [keyof typeof TITLES, SampleLine[] | null][]) {
        if (lines === null || lines.length === 0) continue;
        parts.push(`## ${TITLES[name]}`, `${lines.length} of ${facts.functionCount} functions.`, table(COLUMNS, lines.map(cells)));
    }
    return `${parts.join('\n\n')}\n`;
}
