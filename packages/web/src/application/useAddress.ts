import { computed } from 'vue';
import { useRoute, useRouter, type LocationQueryRaw } from 'vue-router';
import type { DifferenceKey, Direction, LinkSortKey, Only, SortKey } from '../domain/model.ts';

const LINK_SORTS: LinkSortKey[] = ['call', 'name', 'calls', 'time'];
const SORTS: SortKey[] = ['call', 'name', 'caller', 'calls', 'timePerCall', 'selfTime', 'totalTime', 'memory'];
const DIFFERENCE_SORTS: DifferenceKey[] = ['name', 'calls', 'selfTime', 'totalTime', 'timePerCall', 'memory'];
const ONLY: Only[] = ['all', 'new', 'gone'];

export function useAddress() {
    const route = useRoute();
    const router = useRouter();
    const text = (key: string): string => {
        const value = route.query[key];
        return typeof value === 'string' ? value : '';
    };
    const number = (key: string): number | null => (/^\d+$/.test(text(key)) ? Number(text(key)) : text(key) === '' ? null : -1);
    const oneOf = <T extends string>(allowed: readonly T[], key: string, otherwise: T): T => allowed.find((value) => value === text(key)) ?? otherwise;
    const direction = computed<Direction>(() => (text('dir') === 'asc' ? 'asc' : 'desc'));
    const merged = (changes: Record<string, string | number | null>): LocationQueryRaw => {
        const kept = Object.entries({ ...route.query, ...changes }).filter(([, value]) => value !== null && value !== '');
        return Object.fromEntries(kept);
    };

    return {
        text,
        number,
        direction,
        sort: computed(() => oneOf(SORTS, 'sort', 'call')),
        linkOrder: <T extends string = LinkSortKey>(list: string, allowed: readonly T[] = LINK_SORTS as string[] as T[]) => ({
            page: number(list) ?? 1,
            sort: oneOf(allowed, `${list}Sort`, 'call' as T),
            dir: text(`${list}Dir`) === 'asc' ? ('asc' as const) : ('desc' as const),
        }),
        differenceSort: computed(() => oneOf(DIFFERENCE_SORTS, 'sort', 'selfTime')),
        only: computed(() => oneOf(ONLY, 'only', 'all')),
        profile: computed(() => text('profile')),
        change: (changes: Record<string, string | number | null>, replace = false) =>
            router[replace ? 'replace' : 'push']({ query: merged(changes) }),
        to: (path: string, query: Record<string, string | number>) => ({ path, query }),
    };
}
