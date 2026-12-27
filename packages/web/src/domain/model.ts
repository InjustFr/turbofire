export type Measure = 'time' | 'memory';

export interface Link {
    other: number | null;
    calls: number | null;
    time: number;
    memory: number | null;
}

export interface OwnLine {
    line: number;
    samples: number;
    outside: boolean;
    possible: { name: string; line: number } | null;
}

export interface Own {
    samples: number;
    lines: OwnLine[];
}

export interface Fn {
    name: string;
    file: string | null;
    line: number;
    calls: number | null;
    timePerCall: number | null;
    selfTime: number;
    totalTime: number;
    selfMemory: number | null;
    peak: number | null;
    memory: number | null;
    totalMemory: number | null;
    own: Own | null;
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
    memory: number | null;
    caller: Named | null | undefined;
    otherCallers: number;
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
    memory: number | null;
    calls: number | null;
    droppedCalls: number;
    droppedSamples: number;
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
    inlined: { possible: string | null } | null;
}

export interface FlameBlock {
    level: number;
    start: number;
    width: number;
    id: number | null;
    grouped: number;
    value: number;
    calls: number | null;
    parent: number;
    path: number;
    under: number;
    match?: boolean;
    kept?: boolean;
}

export interface Flame {
    blocks: FlameBlock[];
    levels: number;
    drawn: number;
    capped: number;
    tooNarrow: number;
}

export interface NamedFlame extends Flame {
    names: Record<number, string>;
    marked: number | null;
    hotLevel: number | null;
    folded: [number, number][];
    spread: number | null;
}

export interface Overview {
    summary: Summary;
    sentence: Sentence;
    table: Page<Row>;
    inflated: string[];
    garbage: number | null;
    flame: NamedFlame | null;
}

export interface Graphed {
    summary: Summary;
    inflated: string[];
    measure: Measure;
    total: number;
}

export type PathSortKey = 'call' | 'name' | 'caller' | 'calls' | 'total' | 'self' | 'share';

export interface PathRow {
    path: number;
    fn: Named;
    caller: Named | null;
    calls: number | null;
    total: number;
    self: number;
    share: number;
}

export interface FlamePage extends Graphed {
    flame: NamedFlame | null;
    zoom: PathRow | null;
    callers: { path: number; name: string }[];
    skipped: number;
    rows: Page<PathRow>;
    found: { functions: number; paths: number } | null;
}

export type CallSortKey = 'call' | 'caller' | 'name' | 'calls' | 'value';

export interface More {
    key: string;
    count: number;
    calls: number | null;
    value: number;
}

export interface Box {
    key: string;
    kind: 'function' | 'fold' | 'top';
    id: number | null;
    name: string;
    level: number;
    column: number;
    parent: number | null;
    self: number;
    total: number;
    calls: number | null;
    selfCalls: number | null | undefined;
    others: number;
    onPath: boolean;
    marked: boolean;
    above: More | null;
    below: More | null;
    folded: number[];
}

export interface Line {
    from: number;
    to: number;
    calls: number | null;
    value: number;
    marked: boolean;
    under: boolean;
}

export interface CallDrawing {
    boxes: Box[];
    lines: Line[];
    others: Line[];
    top: More | null;
    full: boolean;
}

export interface CallRow {
    key: number;
    caller: Named | null;
    fn: Named;
    calls: number | null;
    value: number;
}

export interface CallsPage extends Graphed {
    drawing: CallDrawing | null;
    marked: number | null;
    chosen: Named | null;
    rows: Page<CallRow>;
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
        selfMemory: number | null;
        peak: number | null;
        own: Own | null;
    };
    inflated: boolean;
    slowest: boolean;
    stack: Named[];
    severalPaths: boolean;
    block: number | null;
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
    twin: boolean;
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
    file: string | null;
    twin: boolean;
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

export type FailureCode = 'unreachable' | 'missing' | 'invalid' | 'tooLarge' | 'tooManyFunctions' | 'incomparable' | 'noFunction' | 'crashed' | 'folder';

export interface Failure {
    code: FailureCode;
    reason: string;
}
