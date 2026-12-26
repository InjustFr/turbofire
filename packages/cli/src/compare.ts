import { compare, type FunctionChange, type Profile, type TimeChange } from '@turbofire/profile';
import { code, comparisonMarkdown } from './markdown.ts';
import { inflated, inflatedWarning, isoDate, load, order, unreadable, type Ranking } from './report.ts';
import { shorten, visible } from './text.ts';

const RANKINGS: Record<Ranking, (entry: FunctionChange) => FunctionChange['calls'] | TimeChange> = {
    selfTime: (entry) => entry.selfTime,
    inclusiveTime: (entry) => entry.inclusiveTime,
    memory: (entry) => entry.selfPeak,
    calls: (entry) => entry.calls,
};

export type ComparisonFacts = ReturnType<typeof comparisonFacts>;
export type ComparisonLine = ReturnType<typeof lineOf>;

function byName(a: FunctionChange, b: FunctionChange): number {
    return order(a.name, b.name) || order(a.file ?? '', b.file ?? '') || Number(a.file !== null) - Number(b.file !== null);
}

function callerOf(functions: FunctionChange[], index: number) {
    const nameOrder = (a: number | null, b: number | null): number =>
        a === null || b === null
            ? Number(a !== null) - Number(b !== null)
            : byName(functions[a] as FunctionChange, functions[b] as FunctionChange);
    const [main] = (functions[index] as FunctionChange).callers
        .filter((call) => call.caller !== index)
        .sort(
            (a, b) =>
                Math.abs(b.calls.difference) - Math.abs(a.calls.difference) ||
                (b.calls.after ?? 0) - (a.calls.after ?? 0) ||
                (b.inclusiveTime.after ?? 0) - (a.inclusiveTime.after ?? 0) ||
                nameOrder(a.caller, b.caller),
        );
    if (!main) return null;
    return {
        name: main.caller === null ? null : shorten((functions[main.caller] as FunctionChange).name, 'ends'),
        status: main.status,
        calls: main.calls,
        inclusiveTimeNs: main.inclusiveTime,
    };
}

function lineOf(functions: FunctionChange[], index: number) {
    const entry = functions[index] as FunctionChange;
    const itself = entry.callers.find((call) => call.caller === index)?.calls;
    return {
        name: shorten(entry.name, 'ends'),
        file: entry.file === null ? null : shorten(entry.file, 'end'),
        status: entry.status,
        line: (entry.lineAfter ?? entry.lineBefore) as number,
        lineBefore: entry.lineBefore,
        lineAfter: entry.lineAfter,
        groupedBefore: entry.groupedBefore,
        groupedAfter: entry.groupedAfter,
        calls: entry.calls,
        selfTimeNs: entry.selfTime,
        inclusiveTimeNs: entry.inclusiveTime,
        timePerCallNs: entry.timePerCall,
        selfNetMemoryBytes: entry.selfMemory,
        selfPeakGrowthBytes: entry.selfPeak,
        caller: callerOf(functions, index),
        callsFromItself: itself
            ? {
                  before: entry.status === 'new' ? null : (itself.before ?? 0),
                  after: entry.status === 'gone' ? null : (itself.after ?? 0),
                  difference: itself.difference,
              }
            : null,
    };
}

export function comparisonFacts(before: Profile, after: Profile, limit: number) {
    const comparison = compare(before, after);
    const { functions, droppedCalls } = comparison;
    const listed = new Set<number>();
    const rank = (figure: (typeof RANKINGS)[Ranking]) => {
        const differing = functions
            .map((entry, index) => ({ entry, index, figure: figure(entry) }))
            .filter((found) => found.figure.difference !== 0);
        const clear = differing.filter((found) => !('possibleNoise' in found.figure && found.figure.possibleNoise));
        const lines = clear
            .sort(
                (a, b) =>
                    Math.abs(b.figure.difference) - Math.abs(a.figure.difference) ||
                    Math.abs(b.entry.inclusiveTime.difference) - Math.abs(a.entry.inclusiveTime.difference) ||
                    Math.abs(b.entry.calls.difference) - Math.abs(a.entry.calls.difference) ||
                    byName(a.entry, b.entry),
            )
            .slice(0, limit)
            .map(({ index }) => {
                listed.add(index);
                return lineOf(functions, index);
            });
        return { differing: differing.length, leftOutAsNoise: differing.length - clear.length, lines };
    };
    const rankings = Object.fromEntries(Object.entries(RANKINGS).map(([name, figure]) => [name, rank(figure)])) as Record<
        Ranking,
        ReturnType<typeof rank>
    >;

    const sideOf = (profile: Profile, dropped: number) => ({
        label: shorten(profile.label, 'ends'),
        runtime: shorten(profile.runtime, 'ends'),
        runtimeVersion: shorten(profile.runtimeVersion, 'ends'),
        createdAtUnixMs: profile.createdAt,
        date: isoDate(profile.createdAt),
        droppedCalls: dropped,
    });
    const first = sideOf(before, droppedCalls.before);
    const second = sideOf(after, droppedCalls.after);

    const warnings: string[] = [];
    for (const [name, dropped] of Object.entries(droppedCalls)) {
        if (dropped === 0) continue;
        warnings.push(
            `The ${name} profile dropped ${dropped} calls (limit turbofire.max_nodes), so the counts are incomplete, and a function said to be new or gone may only have been dropped.`,
        );
    }
    if (comparison.labelsDiffer) {
        warnings.push(
            `The labels differ, so this may be another script or request: ${code(first.label)} before, ${code(second.label)} after.`,
        );
    }
    if (comparison.versionsDiffer) {
        warnings.push(
            `The runtime versions differ: ${code(first.runtimeVersion)} before, ${code(second.runtimeVersion)} after. Another PHP version can rename closures and change built-in functions.`,
        );
    }
    if (comparison.pathsDiffer) {
        warnings.push(
            'No function with a file is in both profiles: the paths probably differ (another folder, or a container), so do not believe that everything shown as new or gone really is.',
        );
    }
    const names = [...listed]
        .map((index) => functions[index] as FunctionChange)
        .filter(
            ({ calls, selfTime }) =>
                inflated(calls.before ?? 0, selfTime.before ?? 0) || inflated(calls.after ?? 0, selfTime.after ?? 0),
        )
        .map((entry) => shorten(entry.name, 'ends'));
    if (names.length > 0) warnings.push(inflatedWarning(names));

    const exact = droppedCalls.before === 0 && droppedCalls.after === 0;
    return {
        before: first,
        after: second,
        timeNs: comparison.time,
        peakMemoryBytes: comparison.peakMemory,
        calls: comparison.calls,
        functionCount: comparison.functionCount,
        newFunctions: functions.filter((entry) => entry.status === 'new').length,
        goneFunctions: functions.filter((entry) => entry.status === 'gone').length,
        notes: [
            ...Object.entries({ before: comparison.functionCount.before, after: comparison.functionCount.after })
                .filter(([, count]) => count === 0)
                .map(([name]) => `No function call was recorded in the ${name} profile.`),
            ...(exact ? ['Neither profile dropped calls, so call count differences are exact.'] : []),
            'Times come from two single runs: differences between them can be noise, so run each version several times before concluding. Tracing adds a small cost to each call.',
            'A time difference marked "noise?" is under a quarter of the smaller value or under a hundredth of the larger total time.',
        ],
        warnings,
        rankings,
    };
}

export function reportComparison(beforePath: string, afterPath: string, limit: number, json: boolean): number {
    const profiles: Profile[] = [];
    for (const path of [beforePath, afterPath]) {
        try {
            profiles.push(load(path));
        } catch (error) {
            return unreadable(path, error);
        }
    }
    const [before, after] = profiles as [Profile, Profile];
    try {
        const facts = comparisonFacts(before, after, limit);
        process.stdout.write(json ? `${JSON.stringify(facts)}\n` : comparisonMarkdown(facts));
        return 0;
    } catch (error) {
        const reason = shorten((error as Error).message, 'ends');
        process.stderr.write(`turbofire: cannot compare ${visible(beforePath)} and ${visible(afterPath)}: ${reason}\n`);
        return 1;
    }
}
