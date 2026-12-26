import { onScopeDispose, shallowRef, watch, type ShallowRef } from 'vue';
import type { Failure } from '../domain/model.ts';
import { LoadError } from '../infrastructure/client.ts';

export interface Load<T> {
    data: ShallowRef<T | undefined>;
    failure: ShallowRef<Failure | undefined>;
    loading: ShallowRef<boolean>;
    retry: () => void;
}

export function useLoad<A, T>(args: () => A | null, load: (args: A) => Promise<T>): Load<T> {
    const data = shallowRef<T>();
    const failure = shallowRef<Failure>();
    const loading = shallowRef(false);
    let current = 0;

    async function run(): Promise<void> {
        const wanted = args();
        const mine = ++current;
        if (wanted === null) return;
        loading.value = true;
        failure.value = undefined;
        try {
            const value = await load(wanted);
            if (mine === current) data.value = value;
        } catch (error) {
            if (mine !== current) return;
            if (!(error instanceof LoadError)) throw error;
            data.value = undefined;
            failure.value = error.failure;
        }
        if (mine === current) loading.value = false;
    }

    watch(() => JSON.stringify(args()), () => void run(), { immediate: true });
    onScopeDispose(() => current++);
    return { data, failure, loading, retry: () => void run() };
}
