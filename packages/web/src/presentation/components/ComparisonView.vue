<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { useAddress } from '../../application/useAddress.ts';
import { useWorker } from '../../application/useWorker.ts';
import { keepEnd } from '../../domain/format.ts';
import type { ComparisonSummary, Figure } from '../../domain/model.ts';
import { useFormat } from '../useFormat.ts';
import type { Column } from '../columns.ts';
import DataTable from './DataTable.vue';
import DifferenceDetail from './DifferenceDetail.vue';
import FigureChange from './FigureChange.vue';
import FullName from './FullName.vue';
import LoadState from './LoadState.vue';
import PagerBar from './PagerBar.vue';

const props = defineProps<{ before: string; after: string }>();
const { t } = useI18n();
const { count, duration, size, date } = useFormat();
const address = useAddress();
const pair = () => ({ before: props.before, after: props.after });
const summary = useWorker('compare', pair);
const differences = useWorker('differences', () => ({
    ...pair(),
    sort: address.differenceSort.value,
    dir: address.direction.value,
    only: address.only.value,
    page: address.number('page') ?? 1,
}));
const { data, failure, loading } = summary;
const found = differences.data;

const totals = computed(() => {
    const value = data.value as ComparisonSummary;
    return [
        { key: 'time', label: t('compare.time'), figure: value.time, format: duration },
        { key: 'peak', label: t('compare.peak'), figure: value.peakMemory, format: size },
        { key: 'calls', label: t('compare.calls'), figure: value.calls, format: count },
        { key: 'functions', label: t('compare.functions'), figure: value.functionCount, format: count },
    ] satisfies { key: string; label: string; figure: Figure; format: (value: number) => string }[];
});

const notes = computed(() => {
    const value = data.value as ComparisonSummary;
    const sides = [
        { name: t('compare.sideBefore'), side: value.before },
        { name: t('compare.sideAfter'), side: value.after },
    ];
    const both = (field: 'label' | 'runtimeVersion') => ({ before: keepEnd(value.before[field], 80), after: keepEnd(value.after[field], 80) });
    return [
        ...sides.filter(({ side }) => side.droppedCalls > 0).map(({ name, side }) => t('compare.dropped', { name, dropped: side.droppedCalls })),
        value.labelsDiffer ? t('compare.labels', both('label')) : '',
        value.versionsDiffer ? t('compare.versions', both('runtimeVersion')) : '',
        value.pathsDiffer ? t('compare.paths') : '',
        value.inflated.length > 0 ? t('warn.inflated', { names: value.inflated.map((name) => keepEnd(name, 60)).join(', ') }) : '',
        ...sides.filter(({ side }) => side.empty).map(({ name }) => t('compare.noCalls', { name })),
        value.before.droppedCalls === 0 && value.after.droppedCalls === 0 ? t('compare.exact') : '',
        t('compare.single'),
        t('compare.noiseRule'),
    ].filter(Boolean);
});

const columns = computed<Column[]>(() => [
    { key: 'name', label: t('table.name'), sortable: true },
    { key: 'calls', label: t('compare.calls'), numeric: true, sortable: true },
    { key: 'selfTime', label: t('compare.selfTime'), numeric: true, sortable: true },
    { key: 'totalTime', label: t('compare.totalTime'), numeric: true, sortable: true },
    { key: 'timePerCall', label: t('compare.timePerCall'), numeric: true, sortable: true },
    { key: 'memory', label: t('compare.memory'), numeric: true, sortable: true },
]);

function sort(key: string): void {
    const flipped = address.direction.value === 'asc' ? 'desc' : 'asc';
    const first = key === 'name' ? 'asc' : 'desc';
    void address.change({ sort: key, dir: address.differenceSort.value === key ? flipped : first, page: null });
}

function retry(): void {
    summary.retry();
    differences.retry();
}
</script>

<template>
    <LoadState v-if="!data || loading" :loading="loading" :failure="failure" @retry="retry" />
    <div v-if="data" :aria-busy="loading">
        <DataTable
            :label="t('compare.difference')"
            :columns="[
                { key: 'what', label: '' },
                { key: 'before', label: t('compare.before'), numeric: true },
                { key: 'after', label: t('compare.after'), numeric: true },
                { key: 'difference', label: t('compare.difference'), numeric: true },
            ]"
            :rows="totals"
            :row-key="(row) => row.key"
        >
            <template #cell="{ row, column }">
                <template v-if="column.key === 'what'">{{ row.label }}</template>
                <FigureChange v-else :figure="row.figure" :format="row.format" :part="column.key" />
            </template>
        </DataTable>
        <p>{{ t('compare.date') }}: {{ date(data.before.createdAt) }} → {{ date(data.after.createdAt) }}</p>
        <p>{{ t('compare.newGone', { added: count(data.newFunctions), gone: count(data.goneFunctions) }) }}</p>
        <ul class="notes">
            <li v-for="note in notes" :key="note">{{ note }}</li>
        </ul>
        <p v-if="data.differing === 0" class="nothing">
            {{ t(data.time.difference === 0 && data.peakMemory.difference === 0 ? 'compare.nothing' : 'compare.noneDiffers') }}
        </p>
        <DifferenceDetail v-else-if="address.number('fn') !== null" :before="before" :after="after" />
        <template v-else>
            <fieldset class="only">
                <legend>{{ t('compare.show') }}</legend>
                <label v-for="only in ['all', 'new', 'gone'] as const" :key="only">
                    <input type="radio" name="only" :checked="address.only.value === only" @change="address.change({ only, page: null })" />
                    {{ t(`compare.${only}`) }}
                </label>
            </fieldset>
            <p v-if="found && found.total === 0">{{ t('compare.noFunctions') }}</p>
            <template v-else-if="found">
                <DataTable
                    :label="t('compare.difference')"
                    :columns="columns"
                    :rows="found.rows"
                    :row-key="(row) => row.id"
                    :sort="address.differenceSort.value"
                    :direction="address.direction.value"
                    @sort="sort"
                >
                    <template #cell="{ row, column }">
                        <template v-if="column.key === 'name'">
                            <strong>
                                <FullName :text="row.name" :max="36" :to="{ path: '/compare', query: { ...$route.query, fn: row.id } }" />
                            </strong>
                            <span v-if="row.status !== 'both'" class="mark">{{ t(row.status === 'new' ? 'compare.isNew' : 'compare.isGone') }}</span>
                            <small v-if="row.groupedBefore > 1 || row.groupedAfter > 1">
                                {{ t('compare.grouped', { before: row.groupedBefore, after: row.groupedAfter }) }}
                            </small>
                        </template>
                        <FigureChange v-else-if="column.key === 'calls'" :figure="row.calls" :format="count" />
                        <FigureChange v-else-if="column.key === 'selfTime'" :figure="row.selfTime" :format="duration" />
                        <FigureChange v-else-if="column.key === 'totalTime'" :figure="row.totalTime" :format="duration" />
                        <FigureChange v-else-if="column.key === 'timePerCall'" :figure="row.timePerCall" :format="duration" />
                        <FigureChange v-else :figure="row.peak" :format="size" />
                    </template>
                </DataTable>
                <PagerBar :page="found.page" :pages="found.pages" @go="(page) => address.change({ page })" />
            </template>
        </template>
    </div>
</template>

<style scoped>
.notes {
    margin-block: var(--space-12);
    padding-left: var(--space-16);
    font-size: var(--text-small);
    overflow-wrap: anywhere;
}

.nothing {
    font-size: var(--text-large);
    font-weight: 700;
}

.only {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-16);
    margin-block: var(--space-12);
    padding: 0;
    border: 0;
}

.mark {
    display: inline-block;
    margin-left: var(--space-8);
    padding-inline: var(--space-4);
    border: 0.125rem solid var(--navy);
    font-size: var(--text-small);
    font-weight: 700;
}
</style>
