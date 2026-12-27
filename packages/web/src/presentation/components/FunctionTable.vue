<script setup lang="ts">
import { Flame } from '@lucide/vue';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { useAddress } from '../../application/useAddress.ts';
import type { Row, Summary } from '../../domain/model.ts';
import { sortOf } from '../../domain/table.ts';
import { useFormat } from '../useFormat.ts';
import { useNarrow } from '../useNarrow.ts';
import type { Column } from '../columns.ts';
import CallOrder from './CallOrder.vue';
import DataTable from './DataTable.vue';
import FullName from './FullName.vue';
import NoteLine from './NoteLine.vue';

const props = defineProps<{ rows: Row[]; summary: Summary; hot: number | null; memory?: boolean; title?: string }>();
const { t } = useI18n();
const { count, duration, size } = useFormat();
const address = useAddress();
const narrow = useNarrow();
const sorted = computed(() => sortOf(props.summary, address.sort.value));

const columns = computed<Column[]>(() => {
    const column = (key: string, text: string, numeric = true): Column => ({
        key,
        numeric,
        sortable: true,
        label: props.summary.sampled && numeric && key !== 'calls' ? t('table.estimated', { label: text }) : text,
    });
    const name = column('name', t('table.name'), false);
    const caller = column('caller', t('table.caller'), false);
    const uncounted = props.summary.memory === null;
    const calls = uncounted ? [] : [column('calls', t('table.calls'))];
    const perCall = uncounted ? [] : [column('timePerCall', t('table.timePerCall'))];
    const self = column('selfTime', t('table.selfTime'));
    const total = column('totalTime', t('table.totalTime'));
    const last = props.memory && props.summary.memory !== null ? [column('memory', props.summary.sampled ? t('table.allocated') : t('table.peak'))] : [];
    return narrow.value ? [name, ...calls, self, caller, ...perCall, total, ...last] : [name, caller, ...calls, ...perCall, self, total, ...last];
});

function sort(key: string): void {
    const first = key === 'name' || key === 'caller' ? 'asc' : 'desc';
    const flipped = address.direction.value === 'asc' ? 'desc' : 'asc';
    void address.change({ sort: key, dir: address.sort.value === key ? flipped : first, page: null });
}
</script>

<template>
    <section class="functions panel">
        <div class="functions__order">
            <h2 v-if="title" class="functions__title">{{ title }}</h2>
            <CallOrder :active="sorted === 'call'" @choose="address.change({ sort: null, dir: null, page: null })" />
        </div>
        <DataTable
            :label="t('table.title')"
            :columns="columns"
            :rows="rows"
            :row-key="(row) => row.id"
            :sort="sorted"
            :direction="address.direction.value"
            :hot="(row) => row.id === hot"
            @sort="sort"
        >
            <template #cell="{ row, column }">
                <template v-if="column.key === 'name'">
                    <span class="function">
                        <FullName :text="row.name" :most="narrow ? 18 : undefined" :to="address.to('/functions', { profile: address.profile.value, fn: row.id })" />
                        <span v-if="row.id === hot" class="function__mark">
                            <Flame class="function__icon" aria-hidden="true" />{{ t('table.slowest') }}
                        </span>
                    </span>
                    <small class="location">
                        <FullName v-if="row.file !== null" :text="`${row.file}:${row.line}`" :most="narrow ? 20 : 72" />
                        <template v-else>{{ t('table.builtIn') }}</template>
                    </small>
                </template>
                <template v-else-if="column.key === 'caller'">
                    <FullName v-if="row.caller" :text="row.caller.name" :most="36" />
                    <template v-else-if="row.caller === null">{{ t('table.outsideAny') }}</template>
                    <template v-if="row.otherCallers > 0">{{ ' ' }}{{ t('table.others', { count: count(row.otherCallers) }, row.otherCallers) }}</template>
                </template>
                <template v-else-if="column.key === 'calls'">{{ count(row.calls) }}</template>
                <template v-else-if="column.key === 'timePerCall'">{{ duration(row.timePerCall) }}</template>
                <template v-else-if="column.key === 'selfTime'">{{ duration(row.selfTime) }}</template>
                <template v-else-if="column.key === 'totalTime'">{{ duration(row.totalTime) }}</template>
                <template v-else>{{ size(row.memory) }}</template>
            </template>
        </DataTable>
    </section>
    <slot />
    <NoteLine v-if="summary.sampled">{{ summary.memory === null ? t('table.blankTimes') : `${t('table.blankCalls')} ${t('table.blankPeak')}` }}</NoteLine>
</template>

<style scoped>
.functions__order {
    display: flex;
    gap: var(--space-12);
    align-items: center;
    justify-content: flex-end;
    margin: 0 0 var(--space-8);
}

.functions__order > button {
    flex: none;
}

.functions__title {
    flex: 1;
    min-width: 0;
    margin: 0;
}

@media (48rem <= width < 90rem) {
    .functions :deep(.table__head),
    .functions :deep(.table__cell) {
        padding-inline: var(--space-4);
    }

    .functions :deep(.table__box--name) {
        max-width: 18vw;
    }

    .functions :deep(.table__box--caller) {
        max-width: 12vw;
    }

    .functions :deep(.table__box .name__part) {
        white-space: normal;
        overflow-wrap: anywhere;
    }
}

.function {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-8);
    align-items: center;
    font-weight: 500;
}

.function__mark {
    display: inline-flex;
    gap: var(--space-4);
    align-items: center;
    padding-inline: var(--space-4);
    border: var(--space-1) solid var(--hot-text);
    border-radius: var(--space-4);
    color: var(--hot-text);
    font-size: var(--text-small);
    font-weight: 600;
    white-space: nowrap;
}

.function__icon {
    width: 0.75rem;
    height: 0.75rem;
}

.location {
    display: block;
    color: var(--muted);
    font-size: var(--text-small);
}
</style>
