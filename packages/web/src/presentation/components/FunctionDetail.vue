<script setup lang="ts">
import { Flame } from '@lucide/vue';
import { computed, watchEffect } from 'vue';
import { useI18n } from 'vue-i18n';
import { RouterLink } from 'vue-router';
import { useAddress } from '../../application/useAddress.ts';
import { reading } from '../../application/useReading.ts';
import { useWorker } from '../../application/useWorker.ts';
import type { Detail } from '../../domain/model.ts';
import { useFormat } from '../useFormat.ts';
import CallOrder from './CallOrder.vue';
import CallStack from './CallStack.vue';
import CopyButton from './CopyButton.vue';
import type { Column } from '../columns.ts';
import DataTable from './DataTable.vue';
import FullName from './FullName.vue';
import LoadState from './LoadState.vue';
import NoteLine from './NoteLine.vue';
import PagerBar from './PagerBar.vue';
import WarningNotes from './WarningNotes.vue';

const { t } = useI18n();
const { count, duration, size, share } = useFormat();
const address = useAddress();
const { data, failure, loading, retry } = useWorker('detail', () => ({
    profile: address.profile.value,
    fn: address.number('fn') ?? -1,
    callers: address.linkOrder('callers'),
    callees: address.linkOrder('callees'),
}));
watchEffect(() => {
    if (data.value) reading.value = data.value.summary;
});

const location = computed(() => (data.value?.fn.file == null ? null : `${data.value.fn.file}:${data.value.fn.line}`));
const estimated = (label: string): string => (data.value?.summary.sampled ? t('table.estimated', { label }) : label);
const figures = computed(() => {
    const { fn, summary } = data.value as Detail;
    const timesOnly = summary.memory === null;
    return [
        ...(timesOnly
            ? []
            : [
                  [t('fn.calls'), count(fn.calls)],
                  [estimated(t('fn.perCall')), duration(fn.timePerCall)],
              ]),
        [estimated(t('fn.self')), duration(fn.selfTime)],
        [estimated(t('fn.total')), duration(fn.totalTime)],
        ...(timesOnly
            ? []
            : [
                  [estimated(t('fn.memory')), size(fn.selfMemory)],
                  [t('fn.peak'), size(fn.peak)],
              ]),
    ];
});
const lines = computed(() => {
    const own = data.value?.fn.own;
    return own ? own.lines.map((line) => ({ ...line, share: line.samples / own.samples })) : [];
});
const lineColumns = computed<Column[]>(() => [
    { key: 'line', label: t('fn.line'), numeric: true },
    { key: 'share', label: t('fn.lineShare'), numeric: true },
    ...(lines.value.some((line) => line.outside) ? [{ key: 'inlined', label: t('fn.where') }] : []),
]);
const lists = computed(() =>
    (['callers', 'callees'] as const).map((key) => ({
        key,
        title: t(`fn.${key}`),
        none: t(key === 'callers' ? 'fn.noCaller' : 'fn.noCallee'),
        found: (data.value as Detail)[key],
        order: address.linkOrder(key),
    })),
);
const columns = computed<Column[]>(() => [
    { key: 'name', label: t('table.name'), sortable: true },
    { key: 'calls', label: t('fn.count'), numeric: true, sortable: true },
    { key: 'time', label: estimated(t('fn.time')), numeric: true, sortable: true },
    { key: 'share', label: estimated(t('fn.share')), hint: t('fn.shareOf'), numeric: true },
]);
const part = (time: number): string => {
    const total = (data.value as Detail).fn.totalTime;
    return total > 0 ? share(time / total) : '';
};
const inCallOrder = computed(() => lists.value.some((list) => list.order.sort === 'call'));

function sort(list: 'callers' | 'callees', key: string): void {
    const now = address.linkOrder(list);
    const first = key === 'name' ? 'asc' : 'desc';
    const flipped = now.dir === 'asc' ? 'desc' : 'asc';
    void address.change({ [`${list}Sort`]: key, [`${list}Dir`]: now.sort === key ? flipped : first, [list]: null });
}

function inOrder(list: 'callers' | 'callees'): void {
    void address.change({ [`${list}Sort`]: null, [`${list}Dir`]: null, [list]: null });
}
</script>

<template>
    <LoadState v-if="!data || failure" :loading="loading" :failure="failure" @retry="retry" />
    <p v-if="failure">
        <RouterLink :to="address.to('/functions', { profile: address.profile.value })">{{ t('state.backTable') }}</RouterLink>
    </p>
    <article v-if="data && !failure" class="detail" :aria-busy="loading">
        <h1 class="detail__title"><FullName :text="data.fn.name" /></h1>
        <p v-if="data.slowest" class="detail__slowest"><Flame class="detail__icon" aria-hidden="true" />{{ t('figure.slowest') }}</p>
        <p class="detail__where">
            <template v-if="location !== null">
                <code class="detail__location"><FullName :text="location" /></code>
                <CopyButton :text="location" :label="t('fn.copy')" />
            </template>
            <template v-else>{{ t('fn.builtIn') }}</template>
            <CopyButton :text="data.fn.name" :label="t('fn.copyName')" />
        </p>
        <p class="detail__links">
            <RouterLink :to="address.to('/calls', { profile: address.profile.value, fn: data.fn.id })">{{ t('fn.graph') }}</RouterLink>
            <RouterLink v-if="data.block !== null" :to="address.to('/flame', { profile: address.profile.value, zoom: data.block })">{{ t('fn.flame') }}</RouterLink>
        </p>
        <WarningNotes :summary="data.summary" :inflated="data.inflated ? [data.fn.name] : []" />
        <dl class="detail__figures">
            <div v-for="[label, value] in figures" :key="label" class="detail__figure">
                <dt class="detail__label">{{ label }}</dt>
                <dd class="detail__value">{{ value }}</dd>
            </div>
        </dl>
        <NoteLine v-if="data.summary.sampled">{{ data.summary.memory === null ? t('table.blankTimes') : `${t('table.blankPeak')} ${t('table.blankCalls')}` }}</NoteLine>
        <NoteLine v-if="data.summary.sampled && inCallOrder">{{ t('order.sampled') }}</NoteLine>
        <section v-if="lines.length > 0" class="panel detail__own">
            <h2>{{ t('fn.lines') }}</h2>
            <DataTable :label="t('fn.lines')" :columns="lineColumns" :rows="lines" :row-key="(row) => row.line">
                <template #cell="{ row, column }">
                    <template v-if="column.key === 'line'">{{ row.line }}</template>
                    <template v-else-if="column.key === 'share'">{{ share(row.share) }}</template>
                    <template v-else-if="row.outside">
                        {{ t('fn.outside') }}
                        <i18n-t v-if="row.possible" keypath="fn.possibly" scope="global" tag="span">
                            <template #name><FullName :text="row.possible.name" /></template>
                            <template #line>{{ row.possible.line }}</template>
                        </i18n-t>
                    </template>
                </template>
            </DataTable>
        </section>
        <div class="detail__lists">
            <section v-for="list in lists" :key="list.key" class="panel" :class="`detail__${list.key}`">
                <div class="detail__head">
                    <h2>{{ list.title }}</h2>
                    <CallOrder v-if="list.found.total > 0" :active="list.order.sort === 'call'" @choose="inOrder(list.key)" />
                </div>
                <p v-if="list.found.total === 0">{{ list.none }}</p>
                <template v-else>
                    <DataTable
                        :label="list.title"
                        :columns="columns"
                        :rows="list.found.rows"
                        :row-key="(row) => row.id ?? -1"
                        :sort="list.order.sort"
                        :direction="list.order.dir"
                        @sort="(key) => sort(list.key, key)"
                    >
                        <template #cell="{ row, column }">
                            <template v-if="column.key === 'name'">
                                <FullName
                                    :text="row.name"
                                    :to="row.id === null ? undefined : address.to('/functions', { profile: address.profile.value, fn: row.id })"
                                />
                            </template>
                            <template v-else-if="column.key === 'calls'">{{ count(row.calls) }}</template>
                            <template v-else-if="column.key === 'time'">{{ duration(row.time) }}</template>
                            <template v-else>{{ part(row.time) }}</template>
                        </template>
                    </DataTable>
                    <PagerBar :page="list.found.page" :pages="list.found.pages" @go="(page) => address.change({ [list.key]: page })" />
                </template>
            </section>
        </div>
        <section class="panel detail__stack">
            <h2>{{ t('fn.stack') }}</h2>
            <p v-if="data.stack.length === 0">{{ t('fn.noStack') }}</p>
            <template v-else>
                <NoteLine v-if="data.severalPaths">{{ t('fn.longest') }}</NoteLine>
                <CallStack :stack="data.stack" :current="data.fn.id" />
            </template>
        </section>
    </article>
</template>

<style scoped>
.detail__title {
    overflow-wrap: anywhere;
}

.detail__title :deep(.name__part) {
    white-space: normal;
}

.detail__slowest {
    display: inline-flex;
    gap: var(--space-4);
    align-items: center;
    margin: 0;
    color: var(--hot-text);
    font-weight: 600;
}

.detail__icon {
    width: 1rem;
    height: 1rem;
}

.detail__where {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-12);
    align-items: center;
    margin-block: var(--space-8);
}

.detail__links {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-16);
}

.detail__location {
    min-width: 0;
    max-width: 100%;
    overflow-x: auto;
    user-select: all;
}

.detail__figures {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(9rem, 40%), 1fr));
    gap: var(--space-8);
}

.detail__figure {
    padding: var(--space-12) var(--space-16);
    border: var(--space-1) solid var(--border);
    border-radius: var(--radius);
    background: var(--panel);
}

.detail__label {
    color: var(--faint);
}

.detail__value {
    min-height: 1.5em;
    margin: var(--space-4) 0 0;
    font-size: var(--text-large);
    font-weight: 600;
}

.detail__own :deep(.table__cell--inlined) {
    overflow-wrap: anywhere;
}

.detail__own :deep(.name__part) {
    white-space: normal;
}

.detail__lists {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 28rem), 1fr));
    gap: 0 var(--space-16);
}

.detail__lists :deep(.table__box--name) {
    max-width: min(16rem, 40vw);
}

.detail__head {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-8);
    align-items: center;
    justify-content: space-between;
}
</style>
