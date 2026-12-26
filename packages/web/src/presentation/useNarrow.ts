import { onScopeDispose, ref, type Ref } from 'vue';

export function useNarrow(under = '48rem'): Ref<boolean> {
    const query = window.matchMedia(`(width < ${under})`);
    const narrow = ref(query.matches);
    const changed = (): void => {
        narrow.value = query.matches;
    };
    query.addEventListener('change', changed);
    onScopeDispose(() => {
        query.removeEventListener('change', changed);
    });
    return narrow;
}
