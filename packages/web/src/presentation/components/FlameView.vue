<script setup lang="ts">
import { computed, nextTick, ref, watch, watchEffect } from 'vue';
import { useI18n } from 'vue-i18n';
import { RouterLink } from 'vue-router';
import { useAddress } from '../../application/useAddress.ts';
import { reading } from '../../application/useReading.ts';
import { useWorker } from '../../application/useWorker.ts';
import { fold } from '../../domain/stack.ts';
import type { PathSortKey } from '../../domain/model.ts';
import { useFormat } from '../useFormat.ts';
import { useNarrow } from '../useNarrow.ts';
import type { Column } from '../columns.ts';
import CallOrder from './CallOrder.vue';
import DataTable from './DataTable.vue';
import FlameGraph from './FlameGraph.vue';
import FullName from './FullName.vue';
import LoadState from './LoadState.vue';
import MeasureSwitch from './MeasureSwitch.vue';
import PagerBar from './PagerBar.vue';
import WarningNotes from './WarningNotes.vue';

const SORTS: PathSortKey[] = ['call', 'name', 'caller', 'calls', 'total', 'self', 'share'];

const { t } = useI18n();
const { count, figure, share } = useFormat();
const address = useAddress();
const narrow = useNarrow();

const measure = computed(() => (address.text('measure') === 'memory' ? 'memory' : 'time'));
const zoom = computed(() => address.number('zoom'));
const find = computed(() => address.text('find'));
const order = computed(() => address.linkOrder<PathSortKey>('blocks', SORTS));
const group = ref<number | null>(null);
watch([zoom, find, measure, () => address.profile.value], () => (group.value = null));

const { data, failure, loading, retry } = useWorker('flame', () => ({
    profile: address.profile.value,
    measure: measure.value,
    zoom: zoom.value,
    find: find.value,
    group: group.value,
    least: narrow.value ? 0.01 : 0.005,
    ...order.value,
}));
watchEffect(() => {
    if (data.value) reading.value = data.value.summary;
});

const reason = computed(() => {
    const shown = data.value;
    if (!shown || shown.flame) return '';
    if (shown.summary.functionCount === 0) return t('say.empty');
    if (shown.measure === 'time') return t('say.noTime');
    return t(shown.summary.sampled ? 'measure.noAllocation' : 'measure.noGrowth');
});

const unfolded = ref(false);
watch(zoom, () => (unfolded.value = false));
const callers = computed(() => {
    const all = data.value?.callers ?? [];
    return unfolded.value ? { head: all, folded: [], tail: [] } : fold(all);
});

const value = (amount: number): string => {
    const text = data.value ? figure(amount, data.value.measure) : '';
    return data.value?.summary.sampled ? t('graph.estimated', { value: text }) : text;
};

function zoomTo(path: number | null): void {
    void address.change({ zoom: path, blocks: null });
}

function out(): void {
    const above = data.value?.callers.at(-1);
    if (data.value?.zoom) zoomTo(above?.path ?? null);
}

const list = ref<HTMLElement>();
let waiting = false;
const focusList = (): void => (list.value?.querySelector<HTMLElement>('.table') ?? list.value)?.focus();
async function listed(under: number | null): Promise<void> {
    group.value = under;
    void address.change({ blocks: null }, true);
    await nextTick();
    waiting = loading.value;
    if (!waiting) focusList();
}
watch(loading, async (busy) => {
    if (busy || !waiting) return;
    waiting = false;
    await nextTick();
    focusList();
});

const trail = ref<HTMLElement>();
async function unfoldCallers(): Promise<void> {
    const first = callers.value.head.length;
    unfolded.value = true;
    await nextTick();
    trail.value?.querySelectorAll<HTMLElement>('.zoomed__caller')[first]?.focus();
}

const search = ref(find.value);
watch(find, (text) => (search.value = text));
const field = ref<HTMLInputElement>();
function typed(): void {
    void address.change({ find: search.value, blocks: null }, find.value !== '');
}
function clear(): void {
    field.value?.focus();
    void address.change({ find: null, blocks: null });
}

const heading = computed(() => {
    if (group.value !== null) return t('flame.narrowBlocks');
    if (find.value !== '') return t('flame.matching');
    return t(data.value?.zoom ? 'flame.calledBlock' : 'flame.topBlocks');
});

const columns = computed<Column[]>(() => {
    const sampled = data.value?.summary.sampled ?? false;
    const of = data.value?.measure !== 'memory' ? t('measure.ofTime') : t(sampled ? 'measure.ofAllocated' : 'measure.ofGrowth');
    const estimated = (label: string): string => (sampled ? t('table.estimated', { label }) : label);
    return [
        { key: 'name', label: t('table.name'), sortable: true },
        ...(find.value !== '' && group.value === null ? [{ key: 'caller', label: t('table.caller'), sortable: true }] : []),
        { key: 'calls', label: t('table.calls'), numeric: true, sortable: true },
        { key: 'total', label: estimated(t('flame.total', { label: of })), numeric: true, sortable: true },
        { key: 'self', label: estimated(t('flame.self', { label: of })), numeric: true, sortable: true },
        { key: 'share', label: estimated(t('flame.share')), numeric: true, sortable: true },
    ];
});

function sort(key: string): void {
    const first = key === 'name' || key === 'caller' ? 'asc' : 'desc';
    const flipped = order.value.dir === 'asc' ? 'desc' : 'asc';
    void address.change({ blocksSort: key, blocksDir: order.value.sort === key ? flipped : first, blocks: null });
}
</script>

<template>
    <LoadState v-if="!data" :loading="loading" :failure="failure" @retry="retry" />
    <section v-else :aria-busy="loading">
        <h1>{{ t('flame.title') }}</h1>
        <WarningNotes :summary="data.summary" :inflated="data.inflated" />
        <MeasureSwitch :measure="data.measure" :summary="data.summary" />
        <p v-if="reason">{{ reason }}</p>
        <template v-else-if="data.flame">
            <p class="search">
                <label>
                    {{ t('flame.search') }}
                    <input ref="field" v-model="search" class="input" type="search" @input="typed" />
                </label>
                <span role="status">
                    <template v-if="data.found && data.found.paths > 0">{{
                        t('flame.matches', {
                            functions: t('flame.matchFunctions', { count: count(data.found.functions) }, data.found.functions),
                            paths: t('flame.matchPaths', { count: count(data.found.paths) }, data.found.paths),
                        })
                    }}</template>
                    <template v-else-if="data.found">{{ t('flame.noMatch') }}</template>
                </span>
                <button v-if="find !== ''" type="button" class="button" @click="clear">{{ t('table.clear') }}</button>
            </p>
            <div v-if="data.zoom" class="zoomed panel">
                <p>
                    <button type="button" class="button" @click="zoomTo(null)">{{ t('flame.whole') }}</button>
                </p>
                <ol ref="trail" class="zoomed__callers" :aria-label="t('flame.callers')">
                    <li v-for="caller in callers.head" :key="caller.path">
                        <button type="button" class="zoomed__caller" @click="zoomTo(caller.path)"><FullName :text="caller.name" :most="narrow ? 24 : 72" /></button>
                    </li>
                    <li v-if="callers.folded.length > 0">
                        <button type="button" class="button" @click="unfoldCallers">{{ t('fn.folded', { count: count(callers.folded.length) }) }}</button>
                    </li>
                    <li v-for="caller in callers.tail" :key="caller.path">
                        <button type="button" class="zoomed__caller" @click="zoomTo(caller.path)"><FullName :text="caller.name" :most="narrow ? 24 : 72" /></button>
                    </li>
                </ol>
                <p v-if="data.skipped > 0">{{ t('flame.skipped', { count: count(data.skipped) }, data.skipped) }}</p>
                <h2 :aria-label="`${t('flame.zoomed')}: ${data.zoom.fn.name}`"><FullName :text="data.zoom.fn.name" /></h2>
                <p class="zoomed__figures">
                    <span>{{ value(data.zoom.total) }}</span>
                    <span>{{ share(data.zoom.share) }}</span>
                    <span>{{ data.zoom.calls === null ? t('flame.unknownCalls') : t('flame.calls', { count: count(data.zoom.calls) }, data.zoom.calls) }}</span>
                    <RouterLink :to="address.to('/functions', { profile: address.profile.value, fn: data.zoom.fn.id })">{{ t('flame.open') }}</RouterLink>
                </p>
            </div>
            <FlameGraph
                :key="address.profile.value"
                :flame="data.flame"
                :total="data.total"
                :sampled="data.summary.sampled"
                :measure="data.measure"
                zoomable
                :zoom="data.zoom?.path ?? -1"
                :find="find"
                @choose="(path) => path !== data?.zoom?.path && zoomTo(path)"
                @group="listed"
                @out="out"
            />
            <section ref="list" class="panel" tabindex="-1">
                <h2>{{ heading }}</h2>
                <p class="list__order">
                    <button v-if="group !== null" type="button" class="button" @click="listed(null)">{{ t('flame.allCalled') }}</button>
                    <CallOrder :active="order.sort === 'call'" @choose="address.change({ blocksSort: null, blocksDir: null, blocks: null })" />
                </p>
                <p v-if="data.rows.total === 0">{{ t(find !== '' ? 'flame.noMatch' : 'flame.noCallee') }}</p>
                <DataTable
                    v-else
                    :label="heading"
                    :columns="columns"
                    :rows="data.rows.rows"
                    :row-key="(row) => row.path"
                    :sort="order.sort"
                    :direction="order.dir"
                    @sort="sort"
                >
                    <template #cell="{ row, column }">
                        <button v-if="column.key === 'name'" type="button" class="zoomed__caller" @click="zoomTo(row.path)">
                            <FullName :text="row.fn.name" :most="narrow ? 18 : 48" />
                        </button>
                        <template v-else-if="column.key === 'caller'">
                            <FullName v-if="row.caller" :text="row.caller.name" :most="36" />
                            <template v-else>{{ t('table.outsideAny') }}</template>
                        </template>
                        <template v-else-if="column.key === 'calls'">{{ count(row.calls) }}</template>
                        <template v-else-if="column.key === 'total'">{{ figure(row.total, data.measure) }}</template>
                        <template v-else-if="column.key === 'self'">{{ figure(row.self, data.measure) }}</template>
                        <template v-else>{{ share(row.share) }}</template>
                    </template>
                </DataTable>
                <PagerBar :page="data.rows.page" :pages="data.rows.pages" @go="(page) => address.change({ blocks: page })" />
            </section>
        </template>
    </section>
</template>

<style scoped>
.search,
.zoomed__figures {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-12);
    align-items: center;
    margin-block: var(--space-12);
}

.zoomed__callers {
    overflow-x: auto;
    padding-left: var(--space-32);
    line-height: 2;
}

.zoomed__caller {
    padding: 0;
    border: 0;
    background: none;
    color: var(--blue);
    font: inherit;
    text-align: left;
    cursor: pointer;
}

.zoomed__caller:hover {
    text-decoration: underline;
}

.list__order {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-8);
    justify-content: flex-end;
    margin: 0 0 var(--space-8);
}
</style>
