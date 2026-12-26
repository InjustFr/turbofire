import type { ComparisonFacts, ComparisonLine } from './compare.ts';
import type { Facts, Line, Ranking } from './report.ts';

const TITLES: Record<Ranking, string> = {
    selfTime: 'Hottest by self time',
    inclusiveTime: 'Hottest by inclusive time',
    memory: 'By memory (self peak growth: how much the function raised the peak)',
    calls: 'Most called',
};

const COLUMNS = ['Function', 'Calls', 'Time/call', 'Self', 'Inclusive', 'Self net memory', 'Self peak growth', 'Location', 'Main caller'];

export function code(text: string): string {
    const longest = Math.max(0, ...Array.from(text.matchAll(/`+/g), ([run]) => run.length));
    const fence = '`'.repeat(longest + 1);
    const pad = /^`|`$|^ .* $/.test(text) ? ' ' : '';
    return text === '' ? '(empty)' : `${fence}${pad}${text.replaceAll('|', '\\|')}${pad}${fence}`;
}

function scaled(value: number, step: number, units: [string, ...string[]]): string {
    let amount = value;
    let unit = 0;
    while (Math.abs(amount) >= step && unit < units.length - 1) {
        amount /= step;
        unit++;
    }
    return `${Number(amount.toFixed(Math.abs(amount) < 10 ? 2 : Math.abs(amount) < 100 ? 1 : 0))} ${units[unit] ?? units[0]}`;
}

const duration = (ns: number): string => scaled(ns, 1000, ['ns', 'µs', 'ms', 's']);
const size = (bytes: number): string => scaled(bytes, 1024, ['B', 'KB', 'MB']);

function row(cells: (string | number)[]): string {
    return `| ${cells.join(' | ')} |`;
}

function caller({ mainCaller, callsFromItself }: Line): string {
    const main = mainCaller ? `${mainCaller.name === null ? '(outside any function)' : code(mainCaller.name)} ×${mainCaller.calls}` : '';
    return [main, callsFromItself ? `itself ×${callsFromItself}` : ''].filter(Boolean).join(', ');
}

function cells(line: Line): (string | number)[] {
    return [
        code(line.name),
        line.calls,
        duration(line.timePerCallNs),
        duration(line.selfTimeNs),
        duration(line.inclusiveTimeNs),
        size(line.selfNetMemoryBytes),
        size(line.selfPeakGrowthBytes),
        line.file === null ? 'built in' : code(`${line.file}:${line.line}`),
        caller(line),
    ];
}

export function markdown(facts: Facts): string {
    const parts = [
        '# Turbofire profile',
        `${code(facts.label)}, ${code(facts.runtime)} ${code(facts.runtimeVersion)}, ${facts.date === 'unknown' ? 'date unknown' : facts.date}`,
        `Total time ${duration(facts.timeNs)}, peak memory ${size(facts.peakMemoryBytes)}, ${facts.calls} calls, ${facts.functionCount} functions.`,
        facts.note,
        ...facts.warnings.map((warning) => `Warning: ${warning}`),
    ];
    if (facts.functionCount === 0) parts.push('No function call was recorded.');
    for (const [name, lines] of Object.entries(facts.rankings) as [Ranking, Line[]][]) {
        if (lines.length === 0) continue;
        const table = [row(COLUMNS), row(COLUMNS.map(() => '---')), ...lines.map((line) => row(cells(line)))];
        parts.push(`## ${TITLES[name]}`, `${lines.length} of ${facts.functionCount} functions.`, table.join('\n'));
    }
    return `${parts.join('\n\n')}\n`;
}

const DIFFERENCE_TITLES: Record<Ranking, string> = {
    selfTime: 'Self time differences',
    inclusiveTime: 'Inclusive time differences',
    memory: 'Memory differences (self peak growth)',
    calls: 'Call count differences',
};

const DIFFERENCE_COLUMNS = ['Function', 'Calls', 'Self', 'Inclusive', 'Time/call', 'Self net memory', 'Self peak growth', 'Location', 'Caller'];

type Format = (value: number) => string;

interface Shown {
    before: number | null;
    after: number | null;
    difference: number;
    possibleNoise?: boolean;
}

const count: Format = (value) => String(value);

function sides({ before, after, difference, possibleNoise }: Shown, format: Format): [string, string, string] {
    const signed = `${difference > 0 ? '+' : ''}${format(difference)}`;
    return [
        before === null ? '' : format(before),
        after === null ? '' : format(after),
        possibleNoise === true ? `${signed}, noise?` : signed,
    ];
}

function changed(change: Shown, format: Format): string {
    const [before, after, difference] = sides(change, format);
    return `${before} → ${after} (${difference})`;
}

function functionCell({ name, status, groupedBefore, groupedAfter }: ComparisonLine): string {
    const grouped = groupedBefore > 1 || groupedAfter > 1 ? `groups ${groupedBefore} → ${groupedAfter} functions` : '';
    const notes = [status === 'both' ? '' : status, grouped].filter(Boolean).join(', ');
    return notes === '' ? code(name) : `${code(name)} (${notes})`;
}

function callerCell({ caller, callsFromItself }: ComparisonLine): string {
    const parts: string[] = [];
    if (caller) {
        const name = caller.name === null ? '(outside any function)' : code(caller.name);
        const status = caller.status === 'both' ? '' : ` (${caller.status} caller)`;
        parts.push(`${name}${status}: calls ${changed(caller.calls, count)}, inclusive ${changed(caller.inclusiveTimeNs, duration)}`);
    }
    if (callsFromItself) parts.push(`itself: calls ${changed(callsFromItself, count)}`);
    return parts.join('; ');
}

function differenceCells(line: ComparisonLine): string[] {
    return [
        functionCell(line),
        changed(line.calls, count),
        changed(line.selfTimeNs, duration),
        changed(line.inclusiveTimeNs, duration),
        changed(line.timePerCallNs, duration),
        changed(line.selfNetMemoryBytes, size),
        changed(line.selfPeakGrowthBytes, size),
        line.file === null ? 'built in' : code(`${line.file}:${line.line}`),
        callerCell(line),
    ];
}

export function comparisonMarkdown(facts: ComparisonFacts): string {
    const totals: [string, Shown, Format][] = [
        ['Total time', facts.timeNs, duration],
        ['Peak memory', facts.peakMemoryBytes, size],
        ['Total calls', facts.calls, count],
        ['Functions', facts.functionCount, count],
    ];
    const sideLine = (name: string, { label, runtime, runtimeVersion, date }: ComparisonFacts['before']): string =>
        `- ${name}: ${code(label)}, ${code(runtime)} ${code(runtimeVersion)}, ${date === 'unknown' ? 'date unknown' : date}`;
    const parts = [
        '# Turbofire comparison',
        [sideLine('Before', facts.before), sideLine('After', facts.after)].join('\n'),
        [
            row(['', 'Before', 'After', 'Difference']),
            row(['---', '---', '---', '---']),
            ...totals.map(([name, change, format]) => row([name, ...sides(change, format)])),
        ].join('\n'),
        `New functions: ${facts.newFunctions}. Gone functions: ${facts.goneFunctions}.`,
        ...facts.warnings.map((warning) => `Warning: ${warning}`),
        ...facts.notes,
    ];
    for (const [name, { differing, leftOutAsNoise, lines }] of Object.entries(facts.rankings) as [
        Ranking,
        ComparisonFacts['rankings'][Ranking],
    ][]) {
        parts.push(`## ${DIFFERENCE_TITLES[name]}`);
        if (differing === 0) {
            parts.push('No function differs.');
            continue;
        }
        const leftOut =
            leftOutAsNoise === 0 ? '' : ` ${leftOutAsNoise} left out: their difference is small and may be noise.`;
        parts.push(`${lines.length} of ${differing} functions that differ are shown.${leftOut}`);
        if (lines.length === 0) continue;
        const table = [
            row(DIFFERENCE_COLUMNS),
            row(DIFFERENCE_COLUMNS.map(() => '---')),
            ...lines.map((line) => row(differenceCells(line))),
        ];
        parts.push(table.join('\n'));
    }
    return `${parts.join('\n\n')}\n`;
}
