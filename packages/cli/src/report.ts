import { readFileSync, statSync } from 'node:fs';
import { analyze, ProfileError, readProfile, type Call, type FunctionRow, type Profile, type ProfileFunction, type TraceProfile } from '@turbofire/profile';
import { code, markdown } from './markdown.ts';
import { sampleFacts, sampleMarkdown } from './sample.ts';
import { shorten, visible } from './text.ts';

const LARGEST_FILE = 128 * 1024 * 1024;
const MANY_CALLS = 100_000;
const SHORT_CALL_NS = 1000;

export interface Line {
    name: string;
    file: string | null;
    line: number;
    calls: number;
    timePerCallNs: number;
    selfTimeNs: number;
    inclusiveTimeNs: number;
    selfNetMemoryBytes: number;
    selfPeakGrowthBytes: number;
    mainCaller: { name: string | null; calls: number } | null;
    callsFromItself: number;
}

const RANKINGS = {
    selfTime: (row: FunctionRow) => row.self.time,
    inclusiveTime: (row: FunctionRow) => row.inclusive.time,
    memory: (row: FunctionRow) => row.self.peak,
    calls: (row: FunctionRow) => row.calls,
};

export type Ranking = keyof typeof RANKINGS;
export type Facts = ReturnType<typeof facts>;

export function order<T extends string | number>(a: T, b: T): number {
    return a < b ? -1 : a > b ? 1 : 0;
}

function mainCaller(callers: Call[], self: number): Call | undefined {
    return callers
        .filter((call) => call.caller !== self)
        .sort((a, b) => b.calls - a.calls || b.inclusive.time - a.inclusive.time || order(a.caller ?? -1, b.caller ?? -1))[0];
}

function lineOf(functions: FunctionRow[], index: number): Line {
    const row = functions[index] as FunctionRow;
    const main = mainCaller(row.callers, index);
    const caller = main?.caller ?? null;
    return {
        name: shorten(row.name, 'ends'),
        file: row.file === null ? null : shorten(row.file, 'end'),
        line: row.line,
        calls: row.calls,
        timePerCallNs: row.timePerCall,
        selfTimeNs: row.self.time,
        inclusiveTimeNs: row.inclusive.time,
        selfNetMemoryBytes: row.self.memory,
        selfPeakGrowthBytes: row.self.peak,
        mainCaller: main ? { name: caller === null ? null : shorten((functions[caller] as FunctionRow).name, 'ends'), calls: main.calls } : null,
        callsFromItself: row.callers.find((call) => call.caller === index)?.calls ?? 0,
    };
}

export function inflated(calls: number, time: number): boolean {
    return calls >= MANY_CALLS && time / calls < SHORT_CALL_NS;
}

export function inflatedWarning(names: string[]): string {
    return `Tracing inflates the measured time of these very short, very frequent functions, so their real share is lower: ${names.map(code).join(', ')}.`;
}

export function isoDate(createdAt: number): string {
    const date = new Date(createdAt);
    return Number.isNaN(date.getTime()) ? 'unknown' : date.toISOString();
}

export function byFunction(a: ProfileFunction, b: ProfileFunction): number {
    return order(a.name, b.name) || order(a.file ?? '', b.file ?? '') || a.line - b.line;
}

export function top<T>(rows: T[], figure: (row: T) => number, ties: (a: T, b: T) => number, limit: number): number[] {
    return rows
        .map((row, index) => ({ row, index }))
        .filter(({ row }) => figure(row) > 0)
        .sort(({ row: a }, { row: b }) => figure(b) - figure(a) || ties(a, b))
        .slice(0, limit)
        .map(({ index }) => index);
}

export function origin({ label, runtime, runtimeVersion, createdAt }: Profile) {
    return {
        label: shorten(label, 'ends'),
        runtime: shorten(runtime, 'ends'),
        runtimeVersion: shorten(runtimeVersion, 'ends'),
        createdAtUnixMs: createdAt,
        date: isoDate(createdAt),
    };
}

export function facts(profile: TraceProfile, limit: number) {
    const { functions } = analyze(profile);
    const listed = new Set<number>();
    const rank = (figure: (row: FunctionRow) => number): Line[] =>
        top(functions, figure, (a, b) => b.inclusive.time - a.inclusive.time || b.calls - a.calls || byFunction(a, b), limit).map((index) => {
            listed.add(index);
            return lineOf(functions, index);
        });
    const rankings = Object.fromEntries(Object.entries(RANKINGS).map(([name, figure]) => [name, rank(figure)])) as Record<Ranking, Line[]>;
    const calls = functions.reduce((total, row) => total + row.calls, 0);

    const warnings: string[] = [];
    if (inflated(calls, profile.time)) {
        warnings.push('The calls of this profile are so many and so short that tracing inflates its total time: the real time is lower.');
    }
    const names = [...listed]
        .map((index) => functions[index] as FunctionRow)
        .filter((row) => inflated(row.calls, row.self.time))
        .map((row) => shorten(row.name, 'ends'));
    if (names.length > 0) {
        warnings.push(inflatedWarning(names));
    }
    const counts =
        profile.droppedCalls > 0
            ? `${profile.droppedCalls} calls were dropped (limit turbofire.max_nodes), so the call counts are incomplete.`
            : 'Call counts are exact.';

    return {
        ...origin(profile),
        timeNs: profile.time,
        peakMemoryBytes: profile.peakMemory,
        calls,
        functionCount: functions.length,
        droppedCalls: profile.droppedCalls,
        note: `${counts} Times come from tracing, which adds a small cost to each call.`,
        warnings,
        rankings,
    };
}

export function load(path: string): Profile {
    const stats = statSync(path);
    if (stats.isDirectory()) throw new ProfileError('it is a folder');
    if (!stats.isFile()) throw new ProfileError('it is not a file');
    if (stats.size > LARGEST_FILE) throw new ProfileError('the file is too large to load (over 128 MB)');
    return readProfile(readFileSync(path, 'utf8'));
}

const REASONS: Partial<Record<string, string>> = { ENOENT: 'no such file', EACCES: 'permission denied' };

export function unreadable(path: string, error: unknown): number {
    const { code, message } = error as NodeJS.ErrnoException;
    process.stderr.write(`turbofire: cannot read ${visible(path)}: ${visible(REASONS[code ?? ''] ?? code ?? message)}\n`);
    return 1;
}

function rendered(profile: Profile, limit: number, json: boolean): string {
    if (profile.mode === 'sample') {
        const summary = sampleFacts(profile, limit);
        return json ? `${JSON.stringify(summary)}\n` : sampleMarkdown(summary);
    }
    const summary = facts(profile, limit);
    return json ? `${JSON.stringify(summary)}\n` : markdown(summary);
}

export function report(path: string, limit: number, json: boolean): number {
    try {
        process.stdout.write(rendered(load(path), limit, json));
        return 0;
    } catch (error) {
        return unreadable(path, error);
    }
}
