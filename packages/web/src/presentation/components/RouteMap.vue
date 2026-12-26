<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { RouterLink } from 'vue-router';
import { useAddress } from '../../application/useAddress.ts';
import type { Route, Station, Summary } from '../../domain/model.ts';
import { fold } from '../../domain/route.ts';
import { useFormat } from '../useFormat.ts';
import FullName from './FullName.vue';

const props = defineProps<{ route: Route; summary: Summary }>();
const { t } = useI18n();
const { count, duration } = useFormat();
const address = useAddress();
const open = ref(false);
const line = ref<HTMLOListElement>();
const key = computed(() => props.route.stations.map((station) => station.id).join(' '));
watch(key, () => (open.value = false));

const shown = computed<(Station | number)[]>(() => {
    const { head, folded, tail } = fold(props.route.stations);
    if (folded.length === 0) return head;
    return [...head, ...(open.value ? folded : [folded.length]), ...tail];
});

async function unfold(): Promise<void> {
    open.value = true;
    await nextTick();
    line.value?.children[2]?.querySelector('a')?.focus();
}

const time = (value: number): string => (props.summary.sampled ? t('list.estimated', { value: duration(value) }) : duration(value));
const through = (value: number): string => t('route.through', { time: time(value), total: time(props.summary.time) });
const onward = (index: number): number | undefined => {
    const following = shown.value[index + 1];
    return typeof following === 'number' ? props.route.stations[index + 1]?.into : following?.into;
};
const thickness = (time: number): string => `${0.375 + 1.625 * Math.min(1, props.summary.time > 0 ? time / props.summary.time : 0)}rem`;
const link = (id: number) => address.to('/functions', { profile: address.profile.value, fn: id });
const figures = (value: number, calls: number | null): string =>
    calls === null ? time(value) : `${time(value)}, ${t('route.calls', { count: count(calls) }, calls)}`;
const branchesOf = (id: number | null) => props.route.branches.filter((branch) => branch.from === id);
const last = computed(() => props.route.stations.at(-1)?.id);
</script>

<template>
    <section v-if="route.stations.some((station) => station.id !== null)" class="route" :aria-label="t('route.title')">
        <p class="visually-hidden">{{ t('route.scale') }}</p>
        <ol ref="line" :key="key" class="route__line">
            <li
                v-for="(station, index) in shown"
                :key="typeof station === 'number' ? 'fold' : String(station.id)"
                class="route__stop"
                :class="{ 'route__stop--first': index === 0 }"
            >
                <template v-if="typeof station === 'number'">
                    <span class="route__name">
                        <button type="button" class="button" @click="unfold">{{ t('route.fold', { count: count(station) }) }}</button>
                    </span>
                    <span class="route__track" aria-hidden="true">
                        <span class="route__segment route__segment--folded" />
                    </span>
                </template>
                <template v-else>
                    <span class="route__name">
                        <strong>
                            <FullName :text="station.name" :max="index === 0 ? 16 : 24" :to="station.id === null ? undefined : link(station.id)" />
                        </strong>
                    </span>
                    <span class="route__track" aria-hidden="true">
                        <span v-if="index > 0" class="route__segment route__segment--into" :style="{ '--thick': thickness(station.into) }" />
                        <span class="route__station" :class="{ 'route__station--end': station.id === last }" />
                        <span
                            v-if="onward(index) !== undefined"
                            class="route__segment route__segment--after"
                            :style="{ '--thick': thickness(onward(index) ?? 0) }"
                        />
                    </span>
                    <span
                        class="route__figures"
                        :class="{ 'route__figures--forked': branchesOf(station.id).length > 0, 'route__figures--end': station.id === last }"
                    >
                        <span class="route__own" :style="{ '--thick': thickness(branchesOf(station.id)[0]?.into ?? 0) }">
                            {{ figures(station.time, station.calls) }}
                            <span v-if="index > 0" class="visually-hidden">{{ through(station.into) }}</span>
                        </span>
                        <span
                            v-for="branch in branchesOf(station.id)"
                            :key="branch.id"
                            class="route__branch"
                            :style="{ '--thick': thickness(branch.into) }"
                        >
                            <span class="visually-hidden">{{ t('route.branch', { from: station.name }) }}</span>
                            <FullName :text="branch.name" :max="24" :to="link(branch.id)" />
                            <span>{{ figures(branch.time, branch.calls) }}</span>
                            <span class="visually-hidden">{{ through(branch.into) }}</span>
                        </span>
                    </span>
                </template>
            </li>
        </ol>
        <p v-if="route.others > 0" class="route__others">
            {{ t('route.others', { count: count(route.others) }, route.others) }}
            <RouterLink :to="address.to('/functions', { profile: address.profile.value })">{{ t('route.table') }}</RouterLink>
        </p>
    </section>
</template>

<style scoped>
.route {
    margin-block: var(--space-16);
}

.route__line {
    display: grid;
    grid-template-columns: 10rem;
    grid-auto-columns: minmax(0, 1fr);
    grid-auto-flow: column;
    grid-template-rows: auto 2.5rem auto;
    padding: 0;
    list-style: none;
}

.route__stop {
    display: grid;
    grid-row: span 3;
    grid-template-rows: subgrid;
    min-width: 0;
    text-align: right;
}

.route__stop--first {
    text-align: left;
}

.route__name {
    align-self: end;
    font-size: var(--text-medium);
    padding-left: var(--space-8);
}

.route__stop--first .route__name {
    padding-left: 0;
}

.route__track {
    display: flex;
    align-items: center;
    justify-content: flex-end;
}

.route__stop--first .route__track {
    justify-content: flex-start;
}

.route__segment {
    flex: 1;
    height: var(--thick, 0.5rem);
    background: var(--red);
}

.route__segment--folded {
    background: repeating-linear-gradient(90deg, var(--red) 0 0.5rem, transparent 0.5rem 0.75rem);
}

.route__station {
    flex: none;
    width: 1.5rem;
    height: 1.5rem;
    border: 0.375rem solid var(--navy);
    border-radius: 50%;
    background: var(--white);
    z-index: 1;
}

.route__station--end {
    width: 2.25rem;
    height: 2.25rem;
    border-color: var(--red);
}

.route__figures {
    --ring: 0.75rem;
    --gutter: 2.5rem;

    color: var(--muted);
    font-weight: 600;
}

.route__figures--end {
    --ring: 1.125rem;
}

.route__own,
.route__branch {
    position: relative;
    display: block;
}

.route__branch {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    padding-top: var(--space-8);
}

.route__stop--first .route__branch {
    align-items: flex-start;
}

@media (width >= 48rem) {
    .route__stop:not(.route__stop--first) .route__segment--after {
        display: none;
    }

    .route__figures--forked > * {
        padding-right: var(--gutter);
    }

    .route__stop--first .route__figures--forked > * {
        padding-right: 0;
        padding-left: var(--gutter);
    }

    .route__figures--forked > *::before {
        content: '';
        position: absolute;
        top: 0;
        right: calc(var(--ring) - var(--thick) / 2);
        bottom: 0;
        width: var(--thick);
        background: var(--green);
    }

    .route__figures--forked > .route__own::before {
        top: -1.25rem;
    }

    .route__figures--forked > .route__branch:last-child::before {
        bottom: auto;
        height: calc(var(--space-8) + 0.75rem);
    }

    .route__figures--forked > .route__branch::after {
        content: '';
        position: absolute;
        top: calc(var(--space-8) + 0.75rem - var(--thick) / 2);
        right: var(--ring);
        width: calc(var(--gutter) - var(--ring) - var(--space-4));
        height: var(--thick);
        background: var(--green);
    }

    .route__stop--first .route__figures--forked > *::before {
        right: auto;
        left: calc(var(--ring) - var(--thick) / 2);
    }

    .route__stop--first .route__figures--forked > .route__branch::after {
        right: auto;
        left: var(--ring);
    }
}

.route__others {
    margin-top: var(--space-8);
    color: var(--muted);
}

@media (prefers-reduced-motion: no-preference) {
    .route__line {
        animation: draw 0.4s ease-out;
    }
}

@keyframes draw {
    from {
        clip-path: inset(0 100% 0 0);
    }

    to {
        clip-path: inset(0);
    }
}

@media (width < 48rem) {
    .route__line {
        display: flex;
        flex-direction: column;
    }

    .route__stop,
    .route__stop--first {
        display: grid;
        grid-template-columns: 2.5rem minmax(0, 1fr);
        grid-template-rows: auto auto;
        text-align: left;
    }

    .route__track {
        grid-column: 1;
        grid-row: 1 / span 2;
        flex-direction: column;
        justify-content: flex-start;
        align-items: center;
        z-index: 1;
    }

    .route__name,
    .route__stop--first .route__name {
        grid-column: 2;
        grid-row: 1;
        align-self: start;
        padding: 0 0 0 var(--space-8);
    }

    .route__figures {
        grid-column: 2;
        grid-row: 2;
        padding: 0 0 var(--space-24) var(--space-8);
    }

    .route__stop:last-child .route__figures {
        padding-bottom: 0;
    }

    .route__segment {
        width: var(--thick, 0.5rem);
        height: auto;
        min-height: 1.5rem;
    }

    .route__segment--into {
        display: none;
    }

    .route__segment--folded {
        background: repeating-linear-gradient(180deg, var(--red) 0 0.5rem, transparent 0.5rem 0.75rem);
    }

    .route__branch,
    .route__stop--first .route__branch {
        align-items: flex-start;
        padding-left: var(--space-24);
    }

    .route__branch::before {
        content: '';
        position: absolute;
        top: calc(var(--space-8) + 0.75rem - var(--thick) / 2);
        left: calc(-1.25rem - var(--space-8));
        width: calc(1.25rem + var(--space-8) + var(--space-16));
        height: var(--thick);
        background: var(--green);
    }
}
</style>
