import { existsSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';

const AGENT = new URL('.', import.meta.url).href;
const AGENT_PATH = fileURLToPath(AGENT);
const LINE_BREAK = /\r\n|[\n\r\u2028\u2029]/g;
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
    for (const [node, caller] of bySight(roots, childrenOf)) {
        const { callFrame } = node;
        const time = (self.get(node.id) ?? 0) * 1000;
        if (caller === null && callFrame.functionName === '(idle)') totals.idle += time;
        else if (caller === null && callFrame.functionName === '(program)') totals.outside += time;
        else {
            const index = tree.child(caller === null ? -1 : indexOf.get(caller), callFrame);
            tree.nodes[index].time += time;
            indexOf.set(node, index);
        }
    }
    return totals;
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

export function buildProfile({ cpu, heap, coverage, source }) {
    const tree = createTree();
    const { idle, outside } = addTimes(tree, cpu);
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

    return { time, idle, outside: [outside, outsideMemory], functions, nodes };
}
