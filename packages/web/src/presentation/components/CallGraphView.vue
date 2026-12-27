<script setup lang="ts">
import { computed, ref, watch, watchEffect } from 'vue';
import { useI18n } from 'vue-i18n';
import { RouterLink } from 'vue-router';
import { useAddress } from '../../application/useAddress.ts';
import { reading } from '../../application/useReading.ts';
import { useWorker } from '../../application/useWorker.ts';
import type { CallSortKey, Named } from '../../domain/model.ts';
import { useFormat } from '../useFormat.ts';
import { useNarrow } from '../useNarrow.ts';
import { useNothing } from '../useNothing.ts';
import type { Column } from '../columns.ts';
import CallGraph from './CallGraph.vue';
import CallOrder from './CallOrder.vue';
import DataTable from './DataTable.vue';
import FullName from './FullName.vue';
import LoadState from './LoadState.vue';
import MeasureSwitch from './MeasureSwitch.vue';
import NoteLine from './NoteLine.vue';
import PagerBar from './PagerBar.vue';
import WarningNotes from './WarningNotes.vue';

const SORTS: CallSortKey[] = ['call', 'caller', 'name', 'calls', 'value'];

const { t } = useI18n();
const { count, figure } = useFormat();
const address = useAddress();
const narrow = useNarrow();

const measure = computed(() => (address.text('measure') === 'memory' ? 'memory' : 'time'));
const fn = computed(() => address.number('fn'));
const opened = ref<string[]>([]);
const beside = ref<string[]>([]);
watch(fn, () => (beside.value = []));
watch(
    () => address.profile.value,
    () => (opened.value = []),
);
const order = computed(() => address.linkOrder<CallSortKey>('calls', SORTS));

let visited: { profile: string; fn: number | null } = { profile: '', fn: null };
function lastChosen(): number | null {
    const profile = address.profile.value;
    if (fn.value !== null) visited = { profile, fn: fn.value };
    return visited.profile === profile ? visited.fn : null;
}

const { data, failure, loading, retry } = useWorker('calls', () => ({
    profile: address.profile.value,
    measure: measure.value,
    fn: fn.value,
    opened: [...(fn.value === null ? opened.value : beside.value)],
    last: lastChosen(),
    ...order.value,
}));
watchEffect(() => {
    if (data.value) reading.value = data.value.summary;
});
const nothing = useNothing(() => data.value?.summary);
const reason = computed(() => {
    const shown = data.value;
    if (!shown || shown.drawing) return '';
    if (shown.summary.functionCount === 0) return t('say.empty');
    if (shown.measure === 'time') return nothing.value || t('say.noTime');
    return t(shown.summary.sampled ? 'measure.noAllocation' : 'measure.noGrowth');
});

const kept = (query: Record<string, string | number>) => ({ profile: address.profile.value, ...((data.value?.measure ?? measure.value) === 'memory' ? { measure: 'memory' } : {}), ...query });
const toCalls = (entry: Named) => address.to('/calls', kept({ fn: entry.id }));

const columns = computed<Column[]>(() => {
    const value = data.value?.measure !== 'memory' ? t('graph.value') : t(data.value.summary.sampled ? 'table.allocated' : 'table.peak');
    const caller = { key: 'caller', label: t('graph.caller'), sortable: true };
    const name = { key: 'name', label: t('table.name'), sortable: true };
    const figures = [
        { key: 'calls', label: t('table.calls'), numeric: true, sortable: true },
        { key: 'value', label: data.value?.summary.sampled ? t('table.estimated', { label: value }) : value, numeric: true, sortable: true },
    ];
    return narrow.value ? [name, ...figures, caller] : [caller, name, ...figures];
});

function sort(key: string): void {
    const first = key === 'name' || key === 'caller' ? 'asc' : 'desc';
    const flipped = order.value.dir === 'asc' ? 'desc' : 'asc';
    void address.change({ callsSort: key, callsDir: order.value.sort === key ? flipped : first, calls: null });
}

function open(key: string): void {
    const list = fn.value === null ? opened : beside;
    list.value = [...list.value, key];
}

function choose(id: number): void {
    void address.change({ fn: id, calls: null });
}

</script>

<template>
    <LoadState v-if="!data || failure" :loading="loading" :failure="failure" @retry="retry" />
    <p v-if="failure && fn !== null">
        <RouterLink :to="address.to('/calls', kept({}))">{{ t('graph.whole') }}</RouterLink>
    </p>
    <section v-if="data && !failure" :aria-busy="loading">
        <h1>{{ t('graph.title') }}</h1>
        <WarningNotes :summary="data.summary" :inflated="data.inflated" />
        <MeasureSwitch :measure="data.measure" :summary="data.summary" />
        <p v-if="reason">{{ reason }}</p>
        <template v-else-if="data.drawing">
            <div v-if="data.chosen" class="chosen">
                <h2>
                    <i18n-t keypath="graph.around" scope="global" tag="span">
                        <template #name><FullName :text="data.chosen.name" :most="narrow ? 24 : undefined" /></template>
                    </i18n-t>
                </h2>
                <RouterLink :to="address.to('/functions', { profile: address.profile.value, fn: data.chosen.id })">{{ t('flame.open') }}</RouterLink>
                <button type="button" class="button" @click="address.change({ fn: null, calls: null })">{{ t('graph.whole') }}</button>
            </div>
            <CallGraph
                :key="address.profile.value"
                :drawing="data.drawing"
                :chosen="data.chosen?.id ?? null"
                :measure="data.measure"
                :total="data.total"
                :sampled="data.summary.sampled"
                :full="data.drawing.full"
                @choose="choose"
                @open="open"
            />
            <div role="status">
                <NoteLine v-if="data.drawing.full" warning>{{ t('graph.full') }}</NoteLine>
            </div>
            <section class="panel">
                <h2>{{ t('graph.list') }}</h2>
                <p class="list__order">
                    <CallOrder :active="order.sort === 'call'" @choose="address.change({ callsSort: null, callsDir: null, calls: null })" />
                </p>
                <DataTable
                    :label="t('graph.list')"
                    :columns="columns"
                    :rows="data.rows.rows"
                    :row-key="(row) => row.key"
                    :sort="order.sort"
                    :direction="order.dir"
                    @sort="sort"
                >
                    <template #cell="{ row, column }">
                        <template v-if="column.key === 'caller'">
                            <FullName v-if="row.caller" :text="row.caller.name" :most="narrow ? 18 : 48" :to="toCalls(row.caller)" />
                            <template v-else>{{ t('table.outsideAny') }}</template>
                        </template>
                        <FullName v-else-if="column.key === 'name'" :text="row.fn.name" :most="narrow ? 18 : 48" :to="toCalls(row.fn)" />
                        <template v-else-if="column.key === 'calls'">{{ count(row.calls) }}</template>
                        <template v-else>{{ figure(row.value, data.measure) }}</template>
                    </template>
                </DataTable>
                <PagerBar :page="data.rows.page" :pages="data.rows.pages" @go="(page) => address.change({ calls: page })" />
            </section>
        </template>
    </section>
</template>

<style scoped>
.chosen {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-16);
    align-items: center;
}

.chosen h2 {
    min-width: 0;
}

.list__order {
    display: flex;
    justify-content: flex-end;
    margin: 0 0 var(--space-8);
}
</style>
