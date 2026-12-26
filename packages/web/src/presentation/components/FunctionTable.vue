<script setup lang="ts">
import { computed, onScopeDispose, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useAddress } from '../../application/useAddress.ts';
import type { Row, Summary } from '../../domain/model.ts';
import { useFormat } from '../useFormat.ts';
import type { Column } from '../columns.ts';
import DataTable from './DataTable.vue';
import FullName from './FullName.vue';

const props = defineProps<{ rows: Row[]; summary: Summary; hot: number | null }>();
const { t } = useI18n();
const { count, duration, size } = useFormat();
const address = useAddress();

const query = window.matchMedia('(width < 48rem)');
const narrow = ref(query.matches);
const changed = (): void => {
    narrow.value = query.matches;
};
query.addEventListener('change', changed);
onScopeDispose(() => {
    query.removeEventListener('change', changed);
});

const columns = computed<Column[]>(() => {
    const column = (key: string, text: string, numeric = true): Column => ({
        key,
        numeric,
        sortable: true,
        label: props.summary.sampled && numeric && key !== 'calls' ? t('table.estimated', { label: text }) : text,
    });
    const name = column('name', t('table.name'), false);
    const caller = column('caller', t('table.caller'), false);
    const calls = column('calls', t('table.calls'));
    const perCall = column('timePerCall', t('table.timePerCall'));
    const self = column('selfTime', t('table.selfTime'));
    const total = column('totalTime', t('table.totalTime'));
    const memory = column('memory', props.summary.sampled ? t('table.allocated') : t('table.peak'));
    return narrow.value ? [name, calls, self, caller, perCall, total, memory] : [name, caller, calls, perCall, self, total, memory];
});

const blankCalls = computed(() => props.summary.sampled);

function sort(key: string): void {
    const first = key === 'name' || key === 'caller' ? 'asc' : 'desc';
    const flipped = address.direction.value === 'asc' ? 'desc' : 'asc';
    void address.change({ sort: key, dir: address.sort.value === key ? flipped : first, page: null });
}
</script>

<template>
    <p v-if="blankCalls" class="blank">{{ t('table.blankCalls') }} {{ t('table.blankPeak') }}</p>
    <DataTable
        :label="t('table.title')"
        :columns="columns"
        :rows="rows"
        :row-key="(row) => row.id"
        :sort="address.sort.value"
        :direction="address.direction.value"
        :hot="(row) => row.id === hot"
        @sort="sort"
    >
        <template #cell="{ row, column }">
            <template v-if="column.key === 'name'">
                <strong class="function">
                    <FullName :text="row.name" :max="narrow ? 28 : 48" :to="address.to('/functions', { profile: address.profile.value, fn: row.id })" />
                </strong>
                <small class="location">
                    <FullName v-if="row.file !== null" :text="`${row.file}:${row.line}`" :max="narrow ? 28 : 56" />
                    <template v-else>{{ t('table.builtIn') }}</template>
                </small>
            </template>
            <template v-else-if="column.key === 'caller'">
                <FullName v-if="row.mainCaller" :text="row.mainCaller.name" :max="32" />
                <template v-else-if="row.mainCaller === null">{{ t('table.outsideAny') }}</template>
            </template>
            <template v-else-if="column.key === 'calls'">{{ count(row.calls) }}</template>
            <template v-else-if="column.key === 'timePerCall'">{{ duration(row.timePerCall) }}</template>
            <template v-else-if="column.key === 'selfTime'">{{ duration(row.selfTime) }}</template>
            <template v-else-if="column.key === 'totalTime'">{{ duration(row.totalTime) }}</template>
            <template v-else>{{ size(row.memory) }}</template>
        </template>
    </DataTable>
</template>

<style scoped>
.blank {
    margin-block: var(--space-8);
    color: var(--muted);
    font-size: var(--text-small);
}

.function {
    display: block;
    font-weight: 700;
}

.location {
    display: block;
    color: var(--faint);
    font-size: var(--text-small);
}
</style>
