import type { Fn, Link, Measure, Sentence, Named } from './model.ts';

const STANDS_OUT_SHARE = 0.2;
const MANY_CALLS = 1000;
const FAST_CALL_NS = 100_000;

export const selfOf = (fn: Fn, measure: Measure): number => (measure === 'time' ? fn.selfTime : (fn.memory ?? 0));
export const totalOf = (fn: Fn, measure: Measure): number => (measure === 'time' ? fn.totalTime : (fn.totalMemory ?? 0));

export function hottest(functions: Fn[], skip: number | null, measure: Measure = 'time'): number | null {
    let best: number | null = null;
    let most: Fn | undefined;
    for (let id = 0; id < functions.length; id++) {
        if (id === skip) continue;
        const fn = functions[id] as Fn;
        const difference = most
            ? selfOf(fn, measure) - selfOf(most, measure) ||
              totalOf(fn, measure) - totalOf(most, measure) ||
              (fn.calls ?? 0) - (most.calls ?? 0) ||
              Number(most.name > fn.name) - Number(most.name < fn.name)
            : 1;
        if (difference > 0) {
            best = id;
            most = fn;
        }
    }
    return best;
}

export function named(functions: Fn[], id: number): Named {
    const { name, file, line } = functions[id] as Fn;
    return { id, name, file, line };
}

function inlinedIn({ own }: Fn): Sentence['inlined'] {
    if (own === null) return null;
    const outside = own.lines.filter((line) => line.outside);
    if (outside.reduce((total, line) => total + line.samples, 0) * 2 <= own.samples) return null;
    return { possible: outside[0]?.possible?.name ?? null };
}

export function sentence(functions: Fn[], total: number, outside: number, main: (id: number) => Link | undefined, skip: number | null): Sentence {
    const id = hottest(functions, skip);
    if (id === null) {
        return { target: null, standsOut: false, share: 0, calls: null, fast: false, caller: undefined, callerCalls: null, outsideLarger: outside > 0, inlined: null };
    }
    const fn = functions[id] as Fn;
    const link = main(id);
    const share = total > 0 ? fn.selfTime / total : 0;
    return {
        target: named(functions, id),
        standsOut: total > 0 && fn.selfTime >= total * STANDS_OUT_SHARE,
        share,
        calls: fn.calls,
        fast: fn.calls !== null && fn.calls >= MANY_CALLS && fn.timePerCall !== null && fn.timePerCall < FAST_CALL_NS,
        caller: link === undefined ? undefined : link.other === null ? null : named(functions, link.other),
        callerCalls: link?.calls ?? null,
        outsideLarger: outside > fn.selfTime,
        inlined: inlinedIn(fn),
    };
}
