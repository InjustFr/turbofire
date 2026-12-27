import { existsSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';

const AGENT = new URL('.', import.meta.url).href;
const AGENT_PATH = fileURLToPath(AGENT);
const LINE_BREAK = /\r\n|[\n\r\u2028\u2029]/g;
const LINES_KEPT = 5;
const TYPESCRIPT = /\.[cm]?ts$/;
const RESUMABLE = /^(async\b|\*|function(?:\s|\/\*[^*]*\*+(?:[^/*][^*]*\*+)*\/|\/\/.*[\n\r\u2028\u2029])*\*)/;

const isAgent = (url) => url.startsWith(AGENT) || url.startsWith(AGENT_PATH);

const withoutQuery = (path) => (existsSync(path) ? path : path.replace(/[?#].*$/s, ''));

function filePath(url) {
    if (url.startsWith('node:') || isAbsolute(url)) return withoutQuery(url);
    if (!url.startsWith('file:')) return null;
    try {
        const parsed = new URL(url);
        parsed.search = '';
        parsed.hash = '';
        return withoutQuery(fileURLToPath(parsed));
    } catch {
        return null;
    }
}

function createTree() {
    const nodes = [];
    const frames = new Map();
    const children = new Map();
    return {
        nodes,
        child(parent, frame) {
            const fn = `${frame.scriptId} ${frame.lineNumber} ${frame.columnNumber} ${frame.functionName}`;
            frames.set(fn, frame);
            const key = `${parent} ${fn}`;
            let index = children.get(key);
            if (index === undefined) {
                index = nodes.push({ parent, fn, time: 0, memory: 0 }) - 1;
                children.set(key, index);
            }
            return index;
        },
        frame: (fn) => frames.get(fn),
    };
}

function bySight(roots, childrenOf) {
    const found = [];
    const pending = roots.map((node) => [node, null]);
    while (pending.length > 0) {
        const [node, parent] = pending.pop();
        if (isAgent(node.callFrame.url)) continue;
        found.push([node, parent]);
        for (const child of childrenOf(node)) pending.push([child, node]);
    }
    return found.sort(([a], [b]) => a.id - b.id);
}

function addTicks(ticks, fn, { hitCount = 0, positionTicks }) {
    const own = ticks.get(fn) ?? { samples: 0, lines: new Map() };
    own.samples += hitCount;
    for (const { line, ticks: count } of positionTicks) own.lines.set(line, (own.lines.get(line) ?? 0) + count);
    ticks.set(fn, own);
}

function addTimes(tree, { nodes, samples = [], timeDeltas = [], startTime, endTime }) {
    const self = new Map();
    let sampled = 0;
    samples.forEach((id, index) => {
        const delta = Math.max(0, timeDeltas[index] ?? 0);
        sampled += delta;
        self.set(id, (self.get(id) ?? 0) + delta);
    });
    const byId = new Map(nodes.map((node) => [node.id, node]));
    const totals = { idle: 0, outside: Math.max(0, endTime - startTime - sampled) * 1000 };
    const childrenOf = (node) => (node.children ?? []).map((id) => byId.get(id));
    const roots = nodes[0] ? childrenOf(nodes[0]) : [];
    const indexOf = new Map();
    const ticks = new Map();
    for (const [node, caller] of bySight(roots, childrenOf)) {
        const { callFrame } = node;
        const time = (self.get(node.id) ?? 0) * 1000;
        if (caller === null && callFrame.functionName === '(idle)') totals.idle += time;
        else if (caller === null && callFrame.functionName === '(program)') totals.outside += time;
        else {
            const index = tree.child(caller === null ? -1 : indexOf.get(caller), callFrame);
            tree.nodes[index].time += time;
            indexOf.set(node, index);
            if (node.positionTicks) addTicks(ticks, tree.nodes[index].fn, node);
        }
    }
    return { ...totals, ticks };
}

function addMemory(tree, head) {
    let outside = Math.round(head.selfSize);
    const indexOf = new Map();
    for (const [node, caller] of bySight(head.children, (node) => node.children)) {
        const { callFrame } = node;
        const native = callFrame.scriptId === '0' && /^(\(.*\))?$/.test(callFrame.functionName);
        if (caller === null && native && node.children.length === 0) {
            outside += Math.round(node.selfSize);
            continue;
        }
        const index = tree.child(caller === null ? -1 : indexOf.get(caller), callFrame);
        tree.nodes[index].memory += Math.round(node.selfSize);
        indexOf.set(node, index);
    }
    return outside;
}

function prune(nodes) {
    const kept = nodes.map(({ time, memory }) => time > 0 || memory > 0);
    for (let index = nodes.length - 1; index >= 0; index--) {
        const { parent } = nodes[index];
        if (kept[index] && parent !== -1) kept[parent] = true;
    }
    return kept;
}

function lineStarts(text) {
    return [0, ...Array.from(text.matchAll(LINE_BREAK), (found) => found.index + found[0].length)];
}

function lineAt(starts, offset) {
    let low = 0;
    let high = starts.length;
    while (high - low > 1) {
        const middle = (low + high) >> 1;
        if (starts[middle] <= offset) low = middle;
        else high = middle;
    }
    return low + 1;
}

function readScripts(coverage, source) {
    const scripts = new Map();
    for (const { scriptId, url, functions } of coverage) {
        if (url.startsWith('node:') || url.startsWith('wasm:') || isAgent(url)) continue;
        const text = source(scriptId);
        if (text === null) continue;
        const ranges = functions.map(({ functionName, ranges: [range] }, index) => {
            const topLevel = index === 0 && functionName === '' && range.startOffset === 0;
            const resumable = RESUMABLE.test(text.slice(range.startOffset, range.endOffset));
            const synthetic = functionName.startsWith('<');
            return {
                name: functionName,
                start: range.startOffset,
                end: range.endOffset,
                calls: topLevel || resumable || synthetic || range.count < 1 ? null : range.count,
                entries: [],
            };
        });
        scripts.set(scriptId, { file: filePath(url), starts: lineStarts(text), ranges });
    }
    return scripts;
}

function innermost(ranges, offset) {
    let found;
    for (const range of ranges) {
        if (range.start <= offset && offset < range.end && (!found || range.end - range.start < found.end - found.start)) {
            found = range;
        }
    }
    return found;
}

function displayName(name, file, line, topLevel) {
    if (name !== '') return name;
    if (topLevel) return file === null ? '{main}' : `module ${file}`;
    return file === null ? '{closure}' : `{closure:${file}:${line}}`;
}

export function listFunctions(listed, coverage) {
    for (const { scriptId, url, functions } of coverage) {
        if (url.startsWith('wasm:') || isAgent(url) || filePath(url) === null) continue;
        const known = listed.get(scriptId) ?? { url, ranges: new Map() };
        functions.forEach(({ functionName: name, ranges: [{ startOffset: start, endOffset: end }] }, index) => {
            const topLevel = index === 0 && name === '' && start === 0;
            if (topLevel) known.length = end;
            else if (!name.startsWith('<')) known.ranges.set(`${start} ${end}`, { name, start, end });
        });
        listed.set(scriptId, known);
    }
}

function readText(text) {
    if (text === null) return { starts: null, length: null };
    const starts = lineStarts(text);
    return { starts, length: starts.length - (starts.at(-1) === text.length ? 1 : 0) };
}

function compiledFrom(script, file, text) {
    const added = (script?.length ?? text.length) - text.length;
    if (added === 0) return true;
    return added > 0 && TYPESCRIPT.test(file) && added % `\n\n//# sourceURL=${script.url}`.length === 0;
}

function readScript(scriptId, file, frames, { source, listed, lastLine }) {
    const text = source(scriptId, file);
    const script = listed.get(scriptId);
    const ranges = [...(script?.ranges.values() ?? [])];
    const read = readText(text);
    const same =
        text !== null &&
        compiledFrom(script, file, text) &&
        ranges.every(({ end }) => end <= text.length) &&
        frames.every(({ lineNumber }) => lineNumber < Number(read.length));
    const { starts, length } = same ? read : readText(null);
    const known = starts === null ? [] : ranges.map((range) => ({ ...range, line: lineAt(starts, range.start), last: lineAt(starts, range.end - 1) }));
    const declared = [...known];
    const ends = new Map();
    for (const { functionName: name, lineNumber, columnNumber } of frames) {
        if (lineNumber < 0 || (lineNumber === 0 && columnNumber === 0 && name === '')) continue;
        const range = starts === null ? undefined : innermost(known, starts[lineNumber] + columnNumber);
        const matched = range?.name === name ? range : undefined;
        const last = matched ? matched.last : lastLine(scriptId, lineNumber, columnNumber);
        ends.set(`${lineNumber} ${columnNumber} ${name}`, last);
        if (!matched) declared.push({ name, line: lineNumber + 1, last });
    }
    return { length, declared, ends };
}

function possibleAt(declared, file, line) {
    const around = declared.filter((entry) => entry.line <= line && (entry.last === null || entry.last >= line));
    const nearest = around.reduce((most, entry) => Math.max(most, entry.line), 0);
    const found = around.filter((entry) => entry.line === nearest);
    return found.length === 1 ? [displayName(found[0].name, file, nearest, false), nearest] : null;
}

function ownLines(ticks, tree, functions, indexOfFunction, readers) {
    const framesOf = new Map();
    for (const fn of indexOfFunction.keys()) {
        const frame = tree.frame(fn);
        const frames = framesOf.get(frame.scriptId) ?? [];
        frames.push(frame);
        framesOf.set(frame.scriptId, frames);
    }
    const scripts = new Map();
    const found = [];
    for (const [fn, index] of indexOfFunction) {
        const own = ticks.get(fn);
        const file = functions[index][1];
        if (!own || file === null) continue;
        const { scriptId, functionName, lineNumber, columnNumber } = tree.frame(fn);
        let script = scripts.get(scriptId);
        if (!script) {
            script = readScript(scriptId, file, framesOf.get(scriptId), readers);
            scripts.set(scriptId, script);
        }
        const first = lineNumber + 1;
        const last = script.ends.get(`${lineNumber} ${columnNumber} ${functionName}`) ?? script.length ?? Infinity;
        const sorted = [...own.lines].sort(([a, most], [b, count]) => count - most || a - b);
        const samples = Math.max(own.samples, sorted.reduce((total, [, count]) => total + count, 0));
        const lines = sorted.slice(0, LINES_KEPT).map(([line, count]) => {
            const outside = line < first || line > last;
            const inFile = script.length === null || line <= script.length;
            return [line, count, outside, outside && inFile ? possibleAt(script.declared, file, line) : null];
        });
        if (lines.length > 0) found.push([index, samples, lines]);
    }
    return found;
}

export function buildProfile({ cpu, heap, coverage, source, listed = new Map(), lastLine = () => null }) {
    const tree = createTree();
    const { idle, outside, ticks } = addTimes(tree, cpu);
    const outsideMemory = addMemory(tree, heap.head);
    const scripts = coverage === null ? new Map() : readScripts(coverage, source);

    const functions = [];
    const indexOfFunction = new Map();
    const intern = (fn) => {
        let index = indexOfFunction.get(fn);
        if (index !== undefined) return index;
        const { functionName, scriptId, url, lineNumber, columnNumber } = tree.frame(fn);
        const file = filePath(url);
        const line = lineNumber + 1;
        const topLevel = lineNumber === 0 && columnNumber === 0 && functionName === '';
        const entry = [displayName(functionName, file, line, topLevel), file, Math.max(0, line), null];
        index = functions.push(entry) - 1;
        indexOfFunction.set(fn, index);
        const script = scripts.get(scriptId);
        const start = script?.starts[lineNumber];
        if (script && start !== undefined && !topLevel) {
            const range = innermost(script.ranges, start + columnNumber);
            if (range && range.name === functionName) range.entries.push(entry);
        }
        return index;
    };

    const kept = prune(tree.nodes);
    const indexOfNode = [];
    const nodes = [];
    let time = outside;
    tree.nodes.forEach((node, index) => {
        if (!kept[index]) return;
        const parent = node.parent === -1 ? -1 : indexOfNode[node.parent];
        indexOfNode[index] = nodes.push([parent, intern(node.fn), node.time, node.memory]) - 1;
        time += node.time;
    });

    for (const { file, starts, ranges } of scripts.values()) {
        for (const { name, start, calls, entries } of ranges) {
            if (calls === null) continue;
            if (entries.length === 1) entries[0][3] = calls;
            if (entries.length === 0) {
                const line = lineAt(starts, start);
                functions.push([displayName(name, file, line, false), file, line, calls]);
            }
        }
    }

    const lines = ownLines(ticks, tree, functions, indexOfFunction, { source, listed, lastLine });

    return { time, idle, outside: [outside, outsideMemory], functions, nodes, lines };
}
