import { ProfileError, visible } from '@turbofire/profile';
import type { Failure, FailureCode } from '../domain/model.ts';
import { callsPage, flamePage } from './graphs.ts';
import type { Answer, Method, Methods, Request } from './protocol.ts';
import { comparison, detail, differenceDetail, differencePage, load, overview, table, type Compared, type Loaded } from './store.ts';

class Refused extends Error {
    constructor(
        readonly code: FailureCode,
        reason = '',
    ) {
        super(reason);
    }
}

async function text(name: string): Promise<string> {
    let response: Response;
    try {
        response = await fetch(`/api/profiles/${encodeURIComponent(name)}`);
    } catch {
        throw new Refused('unreachable');
    }
    if (response.status === 404) throw new Refused('missing');
    if (response.status === 413) throw new Refused('tooLarge');
    if (response.status === 422) throw new Refused('invalid', await response.text());
    if (!response.ok) throw new Refused('unreachable', String(response.status));
    try {
        return await response.text();
    } catch {
        throw new Refused('unreachable');
    }
}

let single: { name: string; loaded: Loaded } | undefined;
let pair: { key: string; compared: Compared } | undefined;

async function profile(name: string): Promise<Loaded> {
    if (single?.name !== name) {
        single = undefined;
        single = { name, loaded: load(await text(name)) };
    }
    return single.loaded;
}

async function compared(before: string, after: string): Promise<Compared> {
    const key = JSON.stringify([before, after]);
    if (pair?.key !== key) {
        single = undefined;
        pair = undefined;
        const [first, second] = [await text(before), await text(after)];
        let result: ReturnType<typeof comparison>;
        try {
            result = comparison(first, second);
        } catch (error) {
            if (error instanceof ProfileError) throw new Refused('incomparable', visible(error.message));
            throw error;
        }
        if (result === 'tooManyFunctions') throw new Refused('tooManyFunctions');
        pair = { key, compared: result };
    }
    return pair.compared;
}

function found<T>(value: T | null): T {
    if (value === null) throw new Refused('noFunction');
    return value;
}

const methods: { [M in Method]: (args: Methods[M][0]) => Promise<Methods[M][1]> } = {
    overview: async (args) => overview(await profile(args.profile), args.sort, args.dir, args.least),
    table: async (args) => {
        const loaded = await profile(args.profile);
        return { summary: loaded.summary, table: table(loaded, args.sort, args.dir, args.search, args.page), slowest: loaded.slowest };
    },
    detail: async (args) => found(detail(await profile(args.profile), args.fn, args.callers, args.callees)),
    calls: async (args) => found(callsPage(await profile(args.profile), args)),
    flame: async (args) => flamePage(await profile(args.profile), args),
    compare: async (args) => (await compared(args.before, args.after)).summary,
    differences: async (args) => differencePage(await compared(args.before, args.after), args.sort, args.dir, args.only, args.page),
    difference: async (args) => found(differenceDetail(await compared(args.before, args.after), args.fn, args.page)),
};

function failure(error: unknown): Failure {
    if (error instanceof Refused) return { code: error.code, reason: error.message };
    if (error instanceof ProfileError) return { code: 'invalid', reason: visible(error.message) };
    return { code: 'crashed', reason: error instanceof Error ? visible(error.message) : '' };
}

let queue = Promise.resolve();
const scope = self as unknown as { postMessage: (answer: Answer) => void; onmessage: (event: MessageEvent<Request>) => void };

scope.onmessage = ({ data: { id, method, args } }) => {
    queue = queue.then(async () => {
        try {
            scope.postMessage({ id, value: await (methods[method] as (args: unknown) => Promise<unknown>)(args) });
        } catch (error) {
            scope.postMessage({ id, failure: failure(error) });
        }
    });
};
