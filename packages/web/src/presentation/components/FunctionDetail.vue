<script setup lang="ts">
import { computed, watchEffect } from 'vue';
import { useI18n } from 'vue-i18n';
import { RouterLink } from 'vue-router';
import { useAddress } from '../../application/useAddress.ts';
import { reading } from '../../application/useReading.ts';
import { useWorker } from '../../application/useWorker.ts';
import type { Detail } from '../../domain/model.ts';
import { useFormat } from '../useFormat.ts';
import CopyButton from './CopyButton.vue';
import type { Column } from '../columns.ts';
import DataTable from './DataTable.vue';
import FullName from './FullName.vue';
import LoadState from './LoadState.vue';
import PagerBar from './PagerBar.vue';
import RouteMap from './RouteMap.vue';
import WarningNotes from './WarningNotes.vue';

const { t } = useI18n();
const { count, duration, size } = useFormat();
const address = useAddress();
const { data, failure, loading, retry } = useWorker('detail', () => ({
    profile: address.profile.value,
    fn: address.number('fn') ?? -1,
    callers: address.number('callers') ?? 1,
    callees: address.number('callees') ?? 1,
}));
watchEffect(() => {
    if (data.value) reading.value = data.value.summary;
});

const location = computed(() => (data.value?.fn.file == null ? null : `${data.value.fn.file}:${data.value.fn.line}`));
const estimated = (label: string): string => (data.value?.summary.sampled ? t('table.estimated', { label }) : label);
const figures = computed(() => {
    const fn = (data.value as Detail).fn;
    return [
        [t('fn.calls'), count(fn.calls)],
        [estimated(t('fn.perCall')), duration(fn.timePerCall)],
        [estimated(t('fn.self')), duration(fn.selfTime)],
        [estimated(t('fn.total')), duration(fn.totalTime)],
        [estimated(t('fn.memory')), size(fn.selfMemory)],
        [t('fn.peak'), size(fn.peak)],
    ] as const;
});
const columns = computed<Column[]>(() => [
    { key: 'name', label: t('table.name') },
    { key: 'calls', label: t('fn.count'), numeric: true },
    { key: 'time', label: estimated(t('fn.time')), numeric: true },
]);
const lists = computed(() => [
    { key: 'callers', title: t('fn.callers'), none: t('fn.noCaller'), found: (data.value as Detail).callers },
    { key: 'callees', title: t('fn.callees'), none: t('fn.noCallee'), found: (data.value as Detail).callees },
]);
</script>

<template>
    <LoadState v-if="!data || failure" :loading="loading" :failure="failure" @retry="retry" />
    <p v-if="failure">
        <RouterLink :to="address.to('/functions', { profile: address.profile.value })">{{ t('state.backTable') }}</RouterLink>
    </p>
    <article v-if="data && !failure" class="detail" :aria-busy="loading">
        <h1 class="detail__name"><FullName :text="data.fn.name" :max="60" /></h1>
        <p class="detail__where">
            <template v-if="location !== null">
                <code class="detail__location">{{ location }}</code>
                <CopyButton :text="location" :label="t('fn.copy')" />
            </template>
            <template v-else>{{ t('fn.builtIn') }}</template>
            <CopyButton :text="data.fn.name" :label="t('fn.copyName')" />
        </p>
        <WarningNotes :summary="data.summary" :inflated="data.inflated ? [data.fn.name] : []" />
        <dl class="detail__figures">
            <div v-for="[label, value] in figures" :key="label">
                <dt class="detail__label">{{ label }}</dt>
                <dd class="detail__value">{{ value }}</dd>
            </div>
        </dl>
        <p v-if="data.summary.sampled" class="detail__blank">{{ t('table.blankPeak') }} {{ t('table.blankCalls') }}</p>
        <RouteMap :route="data.route" :summary="data.summary" />
        <div class="detail__lists">
            <section v-for="list in lists" :key="list.key" :class="`detail__${list.key}`">
                <h2 class="detail__title">{{ list.title }}</h2>
                <p v-if="list.found.total === 0">{{ list.none }}</p>
                <template v-else>
                    <DataTable :label="list.title" :columns="columns" :rows="list.found.rows" :row-key="(row) => row.id ?? -1">
                        <template #cell="{ row, column }">
                            <template v-if="column.key === 'name'">
                                <FullName
                                    :text="row.name"
                                    :max="40"
                                    :to="row.id === null ? undefined : address.to('/functions', { profile: address.profile.value, fn: row.id })"
                                />
                            </template>
                            <template v-else-if="column.key === 'calls'">{{ count(row.calls) }}</template>
                            <template v-else>{{ duration(row.time) }}</template>
                        </template>
                    </DataTable>
                    <PagerBar :page="list.found.page" :pages="list.found.pages" @go="(page) => address.change({ [list.key]: page })" />
                </template>
            </section>
        </div>
    </article>
</template>

<style scoped>
.detail {
    padding-top: var(--space-24);
}

.detail__name {
    font-size: var(--text-huge);
    line-height: 1.2;
}

.detail__where {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-12);
    align-items: center;
    margin-top: var(--space-8);
}

.detail__location {
    overflow-wrap: anywhere;
    unicode-bidi: isolate;
    user-select: all;
}

.detail__figures {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-8) var(--space-32);
    margin-top: var(--space-16);
}

.detail__label {
    color: var(--muted);
    font-size: var(--text-small);
}

.detail__value {
    min-height: 1.5rem;
    margin: 0;
    font-size: var(--text-large);
    font-weight: 700;
}

.detail__blank {
    color: var(--muted);
    font-size: var(--text-small);
}

.detail__lists {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 28rem), 1fr));
    gap: var(--space-24);
}

.detail__title {
    font-size: var(--text-medium);
}
</style>
