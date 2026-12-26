import { describe, expect, it } from 'vitest';
import { keepEnd, scale } from '../src/domain/format.ts';
import type { Fn, Link } from '../src/domain/model.ts';
import { fold, path, route } from '../src/domain/route.ts';
import { sentence } from '../src/domain/sentence.ts';
import { order, page } from '../src/domain/table.ts';

function fn(name: string, figures: Partial<Fn> = {}): Fn {
    const base = { name, file: null, line: 0, calls: 1, timePerCall: 1, selfTime: 0, totalTime: 0 };
    return { ...base, selfMemory: 0, peak: 0, callers: [], callees: [], ...figures };
}

const by = (other: number | null, calls: number | null = 1, time = 1): Link => ({ other, calls, time });

describe('the sentence', () => {
    const say = (figures: Partial<Fn>, total: number, main?: Link, outside = 0) =>
        sentence([fn('caller'), fn('f', figures)], total, outside, () => main);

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
        expect(sentence([], 0, 0, () => undefined)).toMatchObject({ target: null, share: 0 });
    });
});

describe('the route', () => {
    const tree = (nodes: [number, number, number][]) => ({
        parents: Int32Array.from(nodes, ([parent]) => parent),
        rows: Int32Array.from(nodes, ([, row]) => row),
        times: Float64Array.from(nodes, ([, , time]) => time),
    });

    it('takes the heaviest path under the main caller', () => {
        const nodes = tree([[-1, 0, 9], [0, 1, 4], [1, 3, 4], [0, 2, 5], [3, 3, 5]]);
        expect(path(nodes, 3, 1)).toEqual([0, 1, 3]);
        expect(path(nodes, 3, undefined)).toEqual([0, 2, 3]);
    });

    it('keeps a recursive function once', () => {
        expect(path(tree([[-1, 0, 9], [0, 1, 8], [1, 2, 7], [2, 1, 6], [3, 3, 5]]), 3, 1)).toEqual([0, 1, 3]);
        expect(path(tree([[-1, 0, 9], [0, 0, 8]]), 0, null)).toEqual([0]);
    });

    it('draws two branches of at least a tenth and counts the rest', () => {
        const callees = [by(1, 1, 50), by(2, 1, 30), by(3, 1, 20), by(4, 1, 10), by(5, 1, 9)];
        const functions = [fn('main', { callees, totalTime: 100 }), ...['a', 'b', 'c', 'd', 'e'].map((name) => fn(name))];
        const found = route(functions, [0, 1], 'GET /', 100);
        expect(found.branches.map((branch) => branch.name)).toEqual(['b', 'c']);
        expect(found.others).toBe(2);
        expect(found.stations.map((station) => station.name)).toEqual(['GET /', 'main', 'a']);
        expect(route(functions, [0, 1], 'main', 100).stations.map((station) => station.name)).toEqual(['main', 'a']);
    });

    it('draws the other roots as branches of the script or request', () => {
        const root = (name: string, time: number) => fn(name, { callers: [by(null, 1, time)], totalTime: time });
        const found = route([root('a', 50), root('b', 45), root('c', 1)], [0], 'GET /', 100);
        expect(found.branches).toEqual([{ from: null, id: 1, name: 'b', time: 45, calls: 1, into: 45 }]);
        expect(found.others).toBe(1);
    });

    it('folds the middle of more than six stations', () => {
        expect(fold([1, 2, 3, 4, 5, 6]).folded).toEqual([]);
        expect(fold([1, 2, 3, 4, 5, 6, 7, 8])).toEqual({ head: [1, 2], folded: [3, 4, 5], tail: [6, 7, 8] });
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
        expect(keepEnd('App\\Order\\total', 8)).toBe('…r\\total');
        expect(keepEnd('short', 8)).toBe('short');
    });
});
