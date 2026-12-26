import { visible } from '@turbofire/profile';
import type { Failure, Listing } from '../domain/model.ts';
import type { Answer, Method, Methods, Request } from './protocol.ts';

export class LoadError extends Error {
    constructor(readonly failure: Failure) {
        super(failure.code);
    }
}

let worker: Worker | undefined;
let last = 0;
const waiting = new Map<number, { resolve: (value: never) => void; reject: (error: LoadError) => void }>();

function start(): Worker {
    const started = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    started.onmessage = ({ data }: MessageEvent<Answer>) => {
        const call = waiting.get(data.id);
        waiting.delete(data.id);
        if ('failure' in data) call?.reject(new LoadError(data.failure));
        else call?.resolve(data.value as never);
    };
    started.onerror = () => {
        const calls = [...waiting.values()];
        waiting.clear();
        started.terminate();
        worker = undefined;
        void fetch('/', { method: 'HEAD' })
            .then(
                () => 'crashed' as const,
                () => 'unreachable' as const,
            )
            .then((code) => {
                for (const call of calls) call.reject(new LoadError({ code, reason: '' }));
            });
    };
    return started;
}

export function ask<M extends Method>(method: M, args: Methods[M][0]): Promise<Methods[M][1]> {
    worker ??= start();
    const id = ++last;
    return new Promise((resolve, reject) => {
        waiting.set(id, { resolve, reject });
        worker?.postMessage({ id, method, args } satisfies Request);
    });
}

function isListing(value: unknown): value is Listing {
    return (
        typeof value === 'object' &&
        value !== null &&
        'total' in value &&
        typeof value.total === 'number' &&
        'profiles' in value &&
        Array.isArray(value.profiles) &&
        value.profiles.every((entry) => typeof (entry as { name?: unknown } | null)?.name === 'string')
    );
}

export async function list(): Promise<Listing> {
    let data: unknown;
    let refused: string | undefined;
    try {
        const response = await fetch('/api/profiles');
        if (response.status === 403) refused = await response.text();
        else data = await response.json();
    } catch {
        throw new LoadError({ code: 'unreachable', reason: '' });
    }
    if (refused !== undefined) throw new LoadError({ code: 'folder', reason: visible(refused) });
    if (!isListing(data)) throw new LoadError({ code: 'unreachable', reason: '' });
    return data;
}
