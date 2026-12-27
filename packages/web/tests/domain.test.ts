import { describe, expect, it } from 'vitest';
import { flame, merge, unfold } from '../src/domain/flame.ts';
import { around, callGraph } from '../src/domain/graph.ts';
import { entryName, keepEnd, scale, shortName } from '../src/domain/format.ts';
import type { Box, Difference, Fn, Link, Status } from '../src/domain/model.ts';
import { hottest, sentence } from '../src/domain/sentence.ts';
import { fold, path } from '../src/domain/stack.ts';
import { verdict } from '../src/domain/verdict.ts';
import { order, page } from '../src/domain/table.ts';

function fn(name: string, figures: Partial<Fn> = {}): Fn {
    const base = { name, file: null, line: 0, calls: 1, timePerCall: 1, selfTime: 0, totalTime: 0 };
    return { ...base, selfMemory: 0, peak: 0, memory: 0, totalMemory: 0, own: null, callers: [], callees: [], ...figures };
}

const by = (other: number | null, calls: number | null = 1, time = 1, memory = 0): Link => ({ other, calls, time, memory });

describe('the sentence', () => {
    const say = (figures: Partial<Fn>, total: number, main?: Link, outside = 0) =>
        sentence([fn('caller'), fn('f', figures)], total, outside, () => main, null);

    it.each([
        [20, true],
        [19, false],
    ])('stands out from 20%% of the total: %i of 100', (selfTime, standsOut) => {
        expect(say({ selfTime }, 100)).toMatchObject({ standsOut, share: selfTime / 100, target: { name: 'f' } });
    });

    it.each([
        [1000, 99_999, true],
        [999, 99_999, false],
        [1000, 100_000, false],
        [null, null, false],
    ])('says %s calls of %s ns are fast: %s', (calls, timePerCall, fast) => {
        expect(say({ selfTime: 50, calls, timePerCall }, 100)).toMatchObject({ fast, calls });
    });

    it('names the main caller, or the script, and how many calls it makes', () => {
        expect(say({ selfTime: 50, calls: 10 }, 100, by(0, 8))).toMatchObject({ caller: { name: 'caller' }, callerCalls: 8 });
        expect(say({ selfTime: 50 }, 100, by(null))).toMatchObject({ caller: null });
        expect(say({ selfTime: 50 }, 100)).toMatchObject({ caller: undefined });
    });

    const line = (at: number, samples: number, outside: boolean, name?: string) => ({ line: at, samples, outside, possible: name === undefined ? null : { name, line: at } });

    it.each([
        [[line(3, 4, true, 'primes'), line(9, 2, true, 'other'), line(7, 4, false)], { possible: 'primes' }],
        [[line(530, 6, true)], { possible: null }],
        [[line(3, 5, true, 'primes'), line(7, 4, false)], null],
        [[line(7, 6, false)], null],
    ])('says most of the self time is inlined code only above half: %j', (lines, inlined) => {
        expect(say({ selfTime: 50, own: { samples: 10, lines } }, 100).inlined).toEqual(inlined);
    });

    it('says when more time is outside any function, and copes with nothing and with no time', () => {
        expect(say({ selfTime: 30 }, 100, undefined, 31).outsideLarger).toBe(true);
        expect(say({ selfTime: 0 }, 0)).toMatchObject({ standsOut: false, share: 0 });
        expect(sentence([], 0, 0, () => undefined, null)).toMatchObject({ target: null, share: 0 });
    });
});

const tree = (nodes: [number, number, number][]) => ({
    parents: Int32Array.from(nodes, ([parent]) => parent),
    rows: Int32Array.from(nodes, ([, row]) => row),
    times: Float64Array.from(nodes, ([, , time]) => time),
    memory: Float64Array.from(nodes, ([, , time]) => time),
    calls: new Float64Array(nodes.length).fill(1),
});

const draw = (nodes: ReturnType<typeof tree>, total: number, least: number, from = -1) => {
    const paths = merge(nodes);
    return flame(paths, { values: paths.time, total, least, from });
};

function program(calls: [number | null, number, number][], totals: number[]): Fn[] {
    const functions = totals.map((total, id) => fn(`f${id}`, { totalTime: total, selfTime: total }));
    for (const [caller, callee, time] of calls) {
        functions[callee]?.callers.push(by(caller, 2, time));
        if (caller !== null) functions[caller]?.callees.push(by(callee, 2, time));
    }
    return functions;
}

describe('the call stack', () => {
    it('takes the heaviest path under the main caller, and says when there are several', () => {
        const nodes = tree([[-1, 0, 9], [0, 1, 4], [1, 3, 4], [0, 2, 5], [3, 3, 5]]);
        expect(path(nodes, 3, 1)).toEqual({ ids: [0, 1, 3], several: true });
        expect(path(nodes, 3, undefined).ids).toEqual([0, 2, 3]);
    });

    it('keeps a recursive function once', () => {
        expect(path(tree([[-1, 0, 9], [0, 1, 8], [1, 2, 7], [2, 1, 6], [3, 3, 5]]), 3, 1).ids).toEqual([0, 1, 3]);
        expect(path(tree([[-1, 0, 9], [0, 0, 8]]), 0, null)).toEqual({ ids: [0], several: false });
    });

    it('folds the middle of more than twelve functions', () => {
        const stack = Array.from({ length: 13 }, (_, index) => index);
        expect(fold(stack.slice(1)).folded).toEqual([]);
        expect(fold(stack)).toEqual({ head: [0, 1, 2], folded: [3, 4, 5, 6], tail: [7, 8, 9, 10, 11, 12] });
    });
});

describe('the flame graph', () => {
    it('merges the same call path, keeps call order and leaves time outside empty', () => {
        const nodes = tree([[-1, 0, 80], [0, 2, 10], [0, 1, 30], [0, 2, 20], [-1, 3, 10], [3, 4, 20]]);
        const { blocks, levels, tooNarrow } = draw(nodes, 100, 0.005);
        expect(blocks.map(({ level, id, start, width, calls }) => [level, id, start, width, calls])).toEqual([
            [0, 0, 0, 0.8, 1],
            [0, 3, 0.8, 0.1, 1],
            [1, 2, 0, 0.3, 2],
            [1, 1, 0.3, 0.3, 1],
            [2, 4, 0, 0.2, 1],
        ]);
        expect([levels, tooNarrow]).toEqual([3, 0]);
    });

    it('zooms on a block, to its own scale', () => {
        const nodes = tree([[-1, 0, 1000], [0, 1, 4], [1, 2, 2], [0, 3, 900]]);
        expect(draw(nodes, 1000, 0.01).blocks.map((block) => block.id)).toEqual([0, 3]);
        expect(draw(nodes, 1000, 0.01, 1).blocks.map(({ level, id, width }) => [level, id, width])).toEqual([[0, 1, 1], [1, 2, 0.5]]);
    });

    it('groups narrow siblings and counts those too narrow to draw', () => {
        const nodes = tree([[-1, 0, 1000], ...Array.from({ length: 4 }, (_, index): [number, number, number] => [0, index + 1, 3]), [0, 5, 500], [5, 6, 1]]);
        const { blocks, tooNarrow } = draw(nodes, 1000, 0.01);
        expect(blocks.map(({ id, grouped, level }) => [level, id, grouped])).toEqual([[0, 0, 0], [1, 5, 0], [1, null, 4]]);
        expect(tooNarrow).toBe(5);
        expect(draw(nodes, 1000, 0.02).blocks).toHaveLength(2);
    });

    it('draws at most 200 levels and 5,000 blocks', () => {
        const chain = tree(Array.from({ length: 300 }, (_, index) => [index - 1, index, 100]));
        expect(draw(chain, 100, 0.005)).toMatchObject({ levels: 300, drawn: 200, capped: 100 });
        const wide = tree(Array.from({ length: 6000 }, (_, index) => [index < 100 ? index - 1 : (index % 100) + Math.max(0, index - 200), index, 1]));
        expect(draw(wide, 1, 0).blocks.length).toBeLessThanOrEqual(5000);
    });

    const deep = (length: number, extra: [number, number, number][] = []) =>
        merge(tree([...Array.from({ length }, (_, index): [number, number, number] => [index - 1, index, 100]), ...extra]));
    const rows = (paths: ReturnType<typeof deep>, folded: [number, number][], level: number) =>
        level - folded.reduce((saved, [from, to]) => saved + to - from, 0);

    it('folds the levels where a single wide block leads to the slowest function into 8 rows', () => {
        const paths = deep(30, [[1, 100, 50]]);
        const { folded, level, spread } = unfold(paths, paths.time, 100, 0.005, 29);
        expect([level, spread, folded[0]?.[0]]).toEqual([30, null, 3]);
        expect(rows(paths, folded, 30)).toBe(8);
    });

    it('draws past 200 levels only the rows of the slowest function that the fold leaves, however deep', () => {
        for (const length of [10_000, 1_000_000]) {
            const paths = merge({
                parents: Int32Array.from({ length }, (_, index) => index - 1),
                rows: Int32Array.from({ length }, (_, index) => Number(index === length - 1)),
                times: new Float64Array(length).fill(100),
                memory: new Float64Array(length),
                calls: null,
            });
            const started = Date.now();
            const { chain, folded } = unfold(paths, paths.time, 100, 0.005, 1);
            const { blocks, drawn, capped } = flame(paths, { values: paths.time, total: 100, least: 0.005, keep: chain, folded });
            expect(Date.now() - started).toBeLessThan(2000);
            expect(blocks.length).toBeLessThanOrEqual(212);
            expect([drawn, blocks.at(-1)?.id, blocks.at(-1)?.parent]).toEqual([length, 1, blocks.length - 2]);
            expect(capped).toBe(length - blocks.length);
        }
    }, 60_000);

    it('folds the middle of the path when branches leave it at every level', () => {
        const branches = Array.from({ length: 19 }, (_, index): [number, number, number] => [index, 100 + index, 50]);
        const paths = deep(20, branches);
        const { folded } = unfold(paths, paths.time, 100, 0.005, 19);
        expect(folded).toEqual([[3, 15]]);
        expect(rows(paths, folded, 20)).toBe(8);
    });

    it('shows a shallow slowest function as it is, and keeps a narrow one with its count of call paths', () => {
        const paths = merge(tree([[-1, 0, 1000], [0, 1, 1], [-1, 2, 1], [2, 1, 1]]));
        expect(unfold(paths, paths.time, 1000, 0.5, 0)).toMatchObject({ chain: [], folded: [], level: 1, spread: null });
        expect(unfold(paths, paths.time, 1000, 0.005, 1)).toMatchObject({ chain: [0, 1], spread: 2 });
        const twice = tree([...Array.from({ length: 19 }, (_, index): [number, number, number] => [index - 1, index, 200]), [18, 99, 200], [13, 99, 100]]);
        const both = merge(twice);
        expect(unfold(both, both.time, 200, 0.005, 99).level).toBe(20);
    });

    it('computes a million nodes in under 2 s, then redraws, zooms and folds in under 1 s', () => {
        const size = 1_000_000;
        const shapes = [
            { parents: (index: number) => index - 1, rows: () => 0 },
            { parents: (index: number) => (index === 0 ? -1 : (Math.imul(index, 0x9e3779b1) >>> 0) % index), rows: (index: number) => index % 500 },
            { parents: () => -1, rows: (index: number) => index },
        ];
        for (const { parents, rows: row } of shapes) {
            const nodes = {
                parents: Int32Array.from({ length: size }, (_, index) => parents(index)),
                rows: Int32Array.from({ length: size }, (_, index) => row(index)),
                times: new Float64Array(size).fill(1),
                memory: new Float64Array(size).fill(1),
                calls: new Float64Array(size).fill(1),
            };
            let started = Date.now();
            const paths = merge(nodes);
            flame(paths, { values: paths.time, total: size, least: 0.005 });
            expect(Date.now() - started).toBeLessThan(2000);
            started = Date.now();
            const { chain } = unfold(paths, paths.time, size, 0.005, 0);
            flame(paths, { values: paths.memory, total: size, least: 0.005, from: paths.count >> 1, keep: chain });
            expect(Date.now() - started).toBeLessThan(1000);
        }
    }, 60_000);
});

describe('the call graph', () => {
    const wanted = { measure: 'time' as const, total: 1000, marked: null, path: [], entry: 0, opened: [] };
    const names = (boxes: Box[]) => boxes.map((box) => (box.kind === 'fold' ? `~${box.folded.length}` : box.name));
    const functionsIn = (boxes: Box[]) => boxes.filter((box) => box.kind === 'function');

    it('puts each function once under its first caller, in call order, with a button for the cheap ones', () => {
        const functions = program(
            [[null, 0, 1000], [0, 1, 500], [1, 2, 400], [0, 3, 300], [3, 2, 100], [0, 4, 99], [null, 5, 150], [null, 6, 1]],
            [1000, 500, 500, 300, 99, 150, 1],
        );
        const { boxes, lines, others, top } = callGraph({ ...wanted, functions });
        expect(names(boxes)).toEqual(['f0', 'f1', 'f2', 'f3', 'f5']);
        expect(boxes.map((box) => [box.level, box.column, box.below?.count, box.others])).toEqual([
            [0, 0, 1, 0],
            [1, 0, undefined, 0],
            [2, 0, undefined, 1],
            [1, 1, undefined, 0],
            [0, 2, undefined, 0],
        ]);
        expect(lines.map((line) => [line.from, line.to, line.value, line.under])).toEqual([
            [0, 1, 500, true],
            [0, 3, 300, true],
            [1, 2, 400, true],
        ]);
        expect(others.map((line) => [line.from, line.to, line.value])).toEqual([[3, 2, 100]]);
        expect(top).toMatchObject({ key: 'top', count: 1 });
    });

    it('draws the path to the marked function however cheap, and opens a button 20 at a time', () => {
        const calls: [number | null, number, number][] = [[null, 0, 1000], [0, 1, 2], [1, 2, 2]];
        for (let id = 3; id < 33; id++) calls.push([0, id, id / 10]);
        const functions = program(calls, [1000, 2, 2, ...Array.from({ length: 30 }, (_, index) => (index + 3) / 10)]);
        const shown = callGraph({ ...wanted, functions, marked: 2, path: [0, 1, 2] });
        expect(names(shown.boxes)).toEqual(['f0', 'f1', 'f2']);
        expect(shown.boxes[0]?.below?.count).toBe(30);
        expect(shown.boxes.map((box) => box.onPath)).toEqual([true, true, true]);
        expect(shown.lines.filter((line) => line.marked)).toHaveLength(2);
        const opened = callGraph({ ...wanted, functions, opened: ['0'] });
        expect([opened.boxes.length, opened.boxes[0]?.below?.count]).toEqual([21, 11]);
        expect(callGraph({ ...wanted, functions, opened: ['0', '0'] }).boxes).toHaveLength(32);
    });

    it('places a function under any drawn caller before it draws a cheap one', () => {
        const functions = program(
            [[null, 0, 1000], [0, 1, 2], [1, 2, 2], [0, 3, 500], [3, 2, 400]],
            [1000, 2, 402, 500],
        );
        const { boxes } = callGraph({ ...wanted, functions });
        expect(names(boxes)).toEqual(['f0', 'f3', 'f2']);
        expect(boxes[0]?.below?.count).toBe(1);
    });

    const chain = (length: number) =>
        program(Array.from({ length }, (_, id): [number | null, number, number] => [id === 0 ? null : id - 1, id, 500]), new Array<number>(length).fill(500));

    it('folds runs past 8 levels, never around the marked function, and opens them', () => {
        const functions = chain(12);
        const path = Array.from({ length: 12 }, (_, id) => id);
        const folded = callGraph({ ...wanted, functions, marked: 11, path });
        expect(names(folded.boxes)).toEqual(['f0', '~9', 'f10', 'f11']);
        expect(folded.lines.map((line) => [line.from, line.to, line.marked])).toEqual([[0, 1, true], [1, 2, true], [2, 3, true]]);
        expect(callGraph({ ...wanted, functions, marked: 5, path: path.slice(0, 6) }).boxes.map((box) => box.id)).toEqual([0, 1, 2, 3, 4, 5, null]);
        expect(callGraph({ ...wanted, functions, last: 6 }).boxes.map((box) => box.id)).toContain(6);
        expect(callGraph({ ...wanted, functions, opened: ['fold 1'] }).boxes).toHaveLength(12);
        expect(callGraph({ ...wanted, functions: chain(8) }).boxes).toHaveLength(8);
    });

    it('folds runs that end on a fork or a leaf, but never a function a button revealed', () => {
        const calls: [number | null, number, number][] = [[null, 0, 1000]];
        for (let fork = 0; fork < 16; fork += 4) calls.push([fork, fork + 1, 500], [fork + 1, fork + 2, 400], [fork + 2, fork + 3, 300], [fork + 2, fork + 4, 300]);
        const forks = callGraph({ ...wanted, functions: program(calls, new Array<number>(17).fill(500)) });
        expect(names(forks.boxes).filter((name) => name === '~2')).toHaveLength(4);
        const leaf = program([...Array.from({ length: 10 }, (_, id): [number | null, number, number] => [id === 0 ? null : id - 1, id, id === 9 ? 1 : 500])], [...new Array<number>(9).fill(500), 1]);
        expect(callGraph({ ...wanted, functions: leaf, opened: ['8'] }).boxes.at(-1)?.id).toBe(9);
    });

    it('draws the path between two boxes around a chosen function', () => {
        const functions = program([[null, 0, 1000], [0, 1, 900], [1, 2, 400], [1, 3, 500], [2, 3, 300]], [1000, 900, 400, 800]);
        const { boxes, lines } = around({ ...wanted, functions, marked: 3, path: [0, 1, 3] }, 2);
        expect(lines.filter((line) => line.marked).map((line) => [boxes[line.from]?.id, boxes[line.to]?.id, line.under])).toEqual([[1, 3, false]]);
    });

    it('never removes a drawn function around a chosen one when a button is opened', () => {
        const callees = Array.from({ length: 420 }, (_, index): [number, number, number] => [0, index + 1, index / 1000]);
        const functions = program([[null, 0, 1000], ...callees], [1000, ...callees.map((call) => call[2])]);
        let before: number[] = [];
        for (let times = 0; times <= 20; times++) {
            const shown = around({ ...wanted, functions, opened: new Array<string>(times).fill('callees') }, 0);
            const ids = functionsIn(shown.boxes).map((box) => box.id as number);
            expect(ids).toEqual(expect.arrayContaining(before));
            expect(shown.full).toBe(times >= 15);
            before = ids;
        }
        expect(before).toHaveLength(299);
    });

    it('draws a loop once, counts calls to itself, and bounds functions and the lines of the other callers', () => {
        const loop = program([[null, 0, 1000], [0, 1, 900], [1, 1, 800], [1, 0, 700]], [1000, 900]);
        const { boxes } = callGraph({ ...wanted, functions: loop });
        expect(boxes.map((box) => [box.name, box.selfCalls])).toEqual([['f0', undefined], ['f1', 2]]);
        const dense: [number | null, number, number][] = [[null, 0, 1000]];
        for (let from = 0; from < 40; from++) for (let to = from + 1; to < 40; to++) dense.push([from, to, 200]);
        const shown = callGraph({ ...wanted, functions: program(dense, new Array<number>(40).fill(900)) });
        expect(shown.others.filter((line) => line.to === 39)).toHaveLength(20);
        expect(shown.boxes.find((box) => box.id === 39)?.others).toBe(38);
        const many = program([[null, 0, 1000], ...Array.from({ length: 400 }, (_, index): [number, number, number] => [0, index + 1, 200])], new Array<number>(401).fill(900));
        const full = callGraph({ ...wanted, functions: many, opened: new Array<string>(30).fill('0') });
        expect([full.full, functionsIn(full.boxes).length]).toEqual([true, 300]);
    });

    it('shows the callers above a chosen function and its callees that hold a tenth of it below', () => {
        const functions = program([[null, 0, 1000], [0, 1, 500], [null, 1, 100], [1, 2, 400], [1, 3, 59]], [1000, 600, 400, 59]);
        const { boxes, lines } = around({ ...wanted, functions }, 1);
        expect(boxes.map((box) => [box.kind, box.level, box.id])).toEqual([
            ['function', 1, 1],
            ['function', 0, 0],
            ['top', 0, null],
            ['function', 2, 2],
        ]);
        expect(boxes[0]?.below).toMatchObject({ key: 'callees', count: 1, value: 59 });
        expect(lines.map((line) => [line.from, line.to, line.value])).toEqual([[1, 0, 500], [2, 0, 100], [0, 3, 400]]);
    });
});

describe('the verdict of a comparison', () => {
    const entry = (name: string, self: number, calls: number, extra: { noise?: boolean; status?: Status } = {}): Difference => {
        const figure = (difference: number) => ({ before: 0, after: difference, difference, possibleNoise: extra.noise ?? false });
        return {
            id: name.length,
            name,
            file: null,
            status: extra.status ?? 'both',
            lineBefore: 1,
            lineAfter: 1,
            groupedBefore: 1,
            groupedAfter: 1,
            twin: false,
            calls: figure(calls),
            selfTime: figure(self),
            totalTime: figure(self),
            timePerCall: figure(0),
            selfMemory: figure(0),
            peak: figure(0),
        };
    };
    const total = (difference: number, possibleNoise = false, before = 1000) => ({ before, after: before + difference, difference, possibleNoise });

    it('says faster or slower, by how much, and names the largest real time change', () => {
        const functions = [entry('a', -100, 0), entry('noisy', -900, 0, { noise: true }), entry('b', 20, 5)];
        expect(verdict(total(-250), functions, true)).toMatchObject({ trend: 'faster', amount: 250, percent: 0.25, largest: { name: 'a', measure: 'time' } });
        expect(verdict(total(250), functions, true).trend).toBe('slower');
    });

    it('falls back to calls when the time may be noise', () => {
        const noisy = [entry('a', 5, 2, { noise: true }), entry('b', 1, -7, { noise: true })];
        expect(verdict(total(5, true), noisy, true)).toMatchObject({ trend: 'noise', largest: { name: 'b', measure: 'calls', difference: -7 } });
        expect(verdict(total(5, true), [entry('a', 5, 0, { noise: true })], true)).toMatchObject({ trend: 'noise', largest: null });
    });

    it('says nothing changed, names new and gone functions, and gives no percent of 0', () => {
        expect(verdict(total(0), [], false)).toEqual({ trend: 'nothing', amount: 0, percent: 0, largest: null });
        expect(verdict(total(50), [entry('added', 50, 1, { status: 'new' })], true).largest).toMatchObject({ status: 'new' });
        expect(verdict(total(-50), [entry('removed', -50, -1, { status: 'gone' })], true).largest).toMatchObject({ status: 'gone' });
        expect(verdict(total(50, false, 0), [], true).percent).toBeNull();
    });
});

describe('the name of the entry script', () => {
    it('is its file name, and other included files keep include', () => {
        expect(entryName('include /app/public/index.php', '/app/public/index.php', 'GET /')).toBe('index.php');
        expect(entryName('module /app/run.js', '/app/run.js', '/app/run.js')).toBe('run.js');
        expect(entryName('module /app/other.js', '/app/other.js', '/app/run.js')).toBe('module /app/other.js');
        expect(entryName('work', '/app/run.js', '/app/run.js')).toBe('work');
    });
});

describe('the slowest function', () => {
    it('is never the collector', () => {
        const functions = [fn('(garbage collector)', { selfTime: 90 }), fn('work', { selfTime: 10 })];
        expect(sentence(functions, 100, 0, () => undefined, 0)).toMatchObject({ target: { name: 'work' } });
        expect(hottest(functions, null)).toBe(0);
    });
});

describe('tables and figures', () => {
    it('sorts both ways with blank figures last, and bounds a page', () => {
        const keys = [3, null, 9, 3];
        expect([...order(4, (id) => keys[id] ?? null, 'desc')]).toEqual([2, 0, 3, 1]);
        expect([...order(4, (id) => keys[id] ?? null, 'asc')]).toEqual([0, 3, 2, 1]);
        expect([...order(3, (id) => ['b', 'c', 'a'][id] ?? null, 'asc')]).toEqual([2, 0, 1]);
        expect(page(Int32Array.from({ length: 201 }, (_, index) => index), 9)).toMatchObject({ rows: [200], pages: 3, page: 3 });
        expect(page([], 1)).toMatchObject({ rows: [], pages: 1 });
    });

    it('shortens a name to the part without its namespace or folders', () => {
        expect(
            ['App\\Order\\Cart::total', 'include /app/public/index.php', 'App\\Foo::{closure:App\\Foo::method():12}', '{closure:/site/index.php:3}', '(garbage collector)'].map(shortName),
        ).toEqual(['Cart::total', 'include index.php', 'Foo::{closure:Foo::method():12}', '{closure:index.php:3}', '(garbage collector)']);
    });

    it('scales like turbofire report and keeps the end of a long text', () => {
        expect(scale(1_284_000_000, 1000, 4)).toEqual({ value: 1.284, unit: 3, digits: 2 });
        expect(keepEnd('App\\Order\\total', 8)).toBe('…total');
        expect(keepEnd('App\\Order\\Cart::total', 14)).toBe('…Cart::total');
        expect(keepEnd('averyveryverylongname', 8)).toBe('averyveryverylongname');
        expect(keepEnd('short', 8)).toBe('short');
    });
});
