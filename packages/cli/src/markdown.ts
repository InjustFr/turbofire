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
