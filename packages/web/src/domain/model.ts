export interface Link {
    other: number | null;
    calls: number | null;
    time: number;
}

export interface Fn {
    name: string;
    file: string | null;
    line: number;
    calls: number | null;
    timePerCall: number | null;
    selfTime: number;
    totalTime: number;
    selfMemory: number;
    peak: number | null;
    callers: Link[];
    callees: Link[];
}

export interface Named {
    id: number;
    name: string;
    file: string | null;
    line: number;
}

export interface Row extends Named {
    calls: number | null;
    timePerCall: number | null;
    selfTime: number;
    totalTime: number;
    memory: number;
    mainCaller: Named | null | undefined;
    mainCallerCalls: number | null;
}

export interface Summary {
    label: string;
    runtime: string;
    runtimeVersion: string;
    createdAt: number;
    sampled: boolean;
    counts: boolean;
    time: number;
    idle: number | null;
    outside: number;
    peakMemory: number | null;
    calls: number | null;
    droppedCalls: number;
    functionCount: number;
    inflatedTotal: boolean;
}

export type SortKey = 'call' | 'name' | 'caller' | 'calls' | 'timePerCall' | 'selfTime' | 'totalTime' | 'memory';
export type LinkSortKey = 'call' | 'name' | 'calls' | 'time';
export type Direction = 'asc' | 'desc';

export interface Page<T> {
    rows: T[];
    total: number;
    page: number;
    pages: number;
}

export interface Sentence {
    target: Named | null;
    standsOut: boolean;
    share: number;
    calls: number | null;
    fast: boolean;
    caller: Named | null | undefined;
    callerCalls: number | null;
    outsideLarger: boolean;
}

export interface FlameBlock {
    level: number;
    start: number;
    width: number;
    id: number | null;
    grouped: number;
    time: number;
    parent: number;
}

export interface Flame {
    blocks: FlameBlock[];
    levels: number;
    drawn: number;
    capped: boolean;
    tooNarrow: number;
    hotLevel: number | null;
}

export interface Overview {
    summary: Summary;
    sentence: Sentence;
    table: Page<Row>;
    inflated: string[];
    garbage: number | null;
    flame: (Flame & { names: Record<number, string> }) | null;
}

export interface Related extends Named {
    calls: number | null;
    time: number;
}

export interface Detail {
    summary: Summary;
    fn: Named & {
        calls: number | null;
        timePerCall: number | null;
        selfTime: number;
        totalTime: number;
        selfMemory: number;
        peak: number | null;
    };
    inflated: boolean;
    slowest: boolean;
    stack: Named[];
    severalPaths: boolean;
    callers: Page<Related | (Omit<Related, 'id'> & { id: null })>;
    callees: Page<Related>;
}

export interface Figure {
    before: number | null;
    after: number | null;
    difference: number;
    possibleNoise?: boolean;
}

export type Status = 'new' | 'gone' | 'both';

export interface Difference {
    id: number;
    name: string;
    file: string | null;
    status: Status;
    lineBefore: number | null;
    lineAfter: number | null;
    groupedBefore: number;
    groupedAfter: number;
    calls: Figure;
    selfTime: Figure;
    totalTime: Figure;
    timePerCall: Figure;
    selfMemory: Figure;
    peak: Figure;
}

export type DifferenceKey = 'name' | 'calls' | 'selfTime' | 'totalTime' | 'timePerCall' | 'memory';
export type Only = 'all' | 'new' | 'gone';

export interface SideFacts {
    label: string;
    runtime: string;
    runtimeVersion: string;
    createdAt: number;
    droppedCalls: number;
    empty: boolean;
}

export interface LargestChange {
    id: number;
    name: string;
    status: Status;
    measure: 'time' | 'calls';
    difference: number;
}

export interface Verdict {
    trend: 'faster' | 'slower' | 'noise' | 'same' | 'nothing';
    amount: number;
    percent: number | null;
    largest: LargestChange | null;
}

export interface ComparisonSummary {
    verdict: Verdict;
    before: SideFacts;
    after: SideFacts;
    time: Figure;
    peakMemory: Figure;
    calls: Figure;
    functionCount: Figure;
    newFunctions: number;
    goneFunctions: number;
    differing: number;
    labelsDiffer: boolean;
    versionsDiffer: boolean;
    pathsDiffer: boolean;
    inflated: string[];
}

export interface CallerDifference {
    id: number | null;
    name: string | null;
    status: Status;
    calls: Figure;
    totalTime: Figure;
}

export interface ComparisonDetail {
    fn: Difference;
    callers: Page<CallerDifference>;
}

export interface Listed {
    name: string;
    file: string;
    label?: string;
    runtime?: string;
    createdAt?: number;
    time?: number;
    estimated?: boolean;
    error?: string;
}

export interface Listing {
    total: number;
    profiles: Listed[];
}

export type FailureCode = 'unreachable' | 'missing' | 'invalid' | 'tooLarge' | 'tooManyFunctions' | 'incomparable' | 'noFunction' | 'crashed';

export interface Failure {
    code: FailureCode;
    reason: string;
}
