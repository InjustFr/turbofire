import type { Call, SampleCall } from './analyze.ts';

const MANY_CALLS = 100_000;
const SHORT_CALL_NS = 1000;
const UNPRINTABLE = /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/gu;
const NAMED: Partial<Record<string, string>> = { '\n': '\\n', '\r': '\\r', '\t': '\\t' };

function escape(character: string): string {
    const code = character.codePointAt(0) ?? 0;
    const hex = code.toString(16);
    return NAMED[character] ?? (code < 256 ? `\\x${hex.padStart(2, '0')}` : `\\u{${hex}}`);
}

export function visible(text: string): string {
    return text.replace(UNPRINTABLE, escape);
}

export function isGarbageCollection({ name, file, line }: { name: string; file: string | null; line: number }): boolean {
    return name === '(garbage collector)' && file === null && line === 0;
}

export function inflated(calls: number, time: number): boolean {
    return calls >= MANY_CALLS && time / calls < SHORT_CALL_NS;
}

function weight(call: Call | SampleCall): [number, number] {
    return 'calls' in call ? [call.calls, call.inclusive.time] : [0, call.inclusive.estimatedTime];
}

export function mainCaller<C extends Call | SampleCall>(callers: C[], self: number): C | undefined {
    let main: C | undefined;
    for (const call of callers) {
        if (call.caller === self) continue;
        if (main === undefined) {
            main = call;
            continue;
        }
        const [calls, time] = weight(call);
        const [mostCalls, mostTime] = weight(main);
        if ((calls - mostCalls || time - mostTime || (main.caller ?? -1) - (call.caller ?? -1)) > 0) main = call;
    }
    return main;
}
