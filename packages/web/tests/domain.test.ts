import { describe, expect, it } from 'vitest';
import { flame } from '../src/domain/flame.ts';
import { entryName, keepEnd, scale } from '../src/domain/format.ts';
import type { Difference, Fn, Link, Status } from '../src/domain/model.ts';
import { hottest, sentence } from '../src/domain/sentence.ts';
import { fold, path } from '../src/domain/stack.ts';
import { verdict } from '../src/domain/verdict.ts';
import { order, page } from '../src/domain/table.ts';

function fn(name: string, figures: Partial<Fn> = {}): Fn {
    const base = { name, file: null, line: 0, calls: 1, timePerCall: 1, selfTime: 0, totalTime: 0 };
    return { ...base, selfMemory: 0, peak: 0, callers: [], callees: [], ...figures };
}

const by = (other: number | null, calls: number | null = 1, time = 1): Link => ({ other, calls, time });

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
});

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
        const { blocks, levels, hotLevel, tooNarrow } = flame(nodes, 100, 0.005, 2);
        expect(blocks.map(({ level, id, start, width }) => [level, id, start, width])).toEqual([
            [0, 0, 0, 0.8],
            [0, 3, 0.8, 0.1],
            [1, 2, 0, 0.3],
            [1, 1, 0.3, 0.3],
            [2, 4, 0, 0.2],
        ]);
        expect([levels, hotLevel, tooNarrow]).toEqual([3, 2, 0]);
    });

    it('groups narrow siblings and counts those too narrow to draw', () => {
        const nodes = tree([[-1, 0, 1000], ...Array.from({ length: 4 }, (_, index): [number, number, number] => [0, index + 1, 3]), [0, 5, 500], [5, 6, 1]]);
        const { blocks, tooNarrow } = flame(nodes, 1000, 0.01, null);
        expect(blocks.map(({ id, grouped, level }) => [level, id, grouped])).toEqual([[0, 0, 0], [1, 5, 0], [1, null, 4]]);
        expect(tooNarrow).toBe(5);
        expect(flame(nodes, 1000, 0.02, null).blocks).toHaveLength(2);
    });

    it('draws at most 200 levels and 5,000 blocks', () => {
        const chain = tree(Array.from({ length: 300 }, (_, index) => [index - 1, index, 100]));
        expect(flame(chain, 100, 0.005, 299)).toMatchObject({ levels: 300, drawn: 200, capped: true, hotLevel: 300 });
        const wide = tree(Array.from({ length: 6000 }, (_, index) => [index < 100 ? index - 1 : (index % 100) + Math.max(0, index - 200), index, 1]));
        expect(flame(wide, 1, 0, null).blocks.length).toBeLessThanOrEqual(5000);
    });

    it('computes a million nodes in under 2 s', () => {
        const size = 1_000_000;
        const shapes = [
            { parents: (index: number) => index - 1, rows: () => 0 },
            { parents: (index: number) => (index === 0 ? -1 : (Math.imul(index, 0x9e3779b1) >>> 0) % index), rows: (index: number) => index % 500 },
            { parents: () => -1, rows: (index: number) => index },
        ];
        for (const { parents, rows } of shapes) {
            const nodes = {
                parents: Int32Array.from({ length: size }, (_, index) => parents(index)),
                rows: Int32Array.from({ length: size }, (_, index) => rows(index)),
                times: new Float64Array(size).fill(1),
            };
            const started = Date.now();
            flame(nodes, size, 0.005, 0);
            expect(Date.now() - started).toBeLessThan(2000);
        }
    }, 30_000);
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

    it('scales like turbofire report and keeps the end of a long text', () => {
        expect(scale(1_284_000_000, 1000, 4)).toEqual({ value: 1.284, unit: 3, digits: 2 });
        expect(keepEnd('App\\Order\\total', 8)).toBe('…total');
        expect(keepEnd('App\\Order\\Cart::total', 14)).toBe('…Cart::total');
        expect(keepEnd('averyveryverylongname', 8)).toBe('averyveryverylongname');
        expect(keepEnd('short', 8)).toBe('short');
    });
});
