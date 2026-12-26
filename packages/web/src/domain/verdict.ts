import type { Difference, Figure, LargestChange, Verdict } from './model.ts';

function largest(functions: Difference[]): LargestChange | null {
    let time: Difference | undefined;
    let calls: Difference | undefined;
    for (const entry of functions) {
        const { difference, possibleNoise } = entry.selfTime;
        if (!possibleNoise && difference !== 0 && Math.abs(difference) > Math.abs(time?.selfTime.difference ?? 0)) time = entry;
        if (Math.abs(entry.calls.difference) > Math.abs(calls?.calls.difference ?? 0)) calls = entry;
    }
    const entry = time ?? calls;
    if (!entry) return null;
    const figure = time ? entry.selfTime : entry.calls;
    return { id: entry.id, name: entry.name, status: entry.status, measure: time ? 'time' : 'calls', difference: figure.difference };
}

export function verdict(total: Figure, functions: Difference[], changed: boolean): Verdict {
    const { before, difference, possibleNoise } = total;
    const trend =
        !changed && difference === 0
            ? 'nothing'
            : possibleNoise
              ? 'noise'
              : difference === 0
                ? 'same'
                : difference < 0
                  ? 'faster'
                  : 'slower';
    const amount = Math.abs(difference);
    const percent = before === null || before === 0 ? null : amount / before;
    return { trend, amount, percent, largest: trend === 'nothing' ? null : largest(functions) };
}
