<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { RouterLink } from 'vue-router';
import { useAddress } from '../../application/useAddress.ts';
import { useWorker } from '../../application/useWorker.ts';
import { useFormat } from '../useFormat.ts';
import type { Column } from '../columns.ts';
import DataTable from './DataTable.vue';
import FigureChange from './FigureChange.vue';
import FullName from './FullName.vue';
import LoadState from './LoadState.vue';
import PagerBar from './PagerBar.vue';

const props = defineProps<{ before: string; after: string }>();
const { t } = useI18n();
const { count, duration, size } = useFormat();
const address = useAddress();
const { data, failure, loading, retry } = useWorker('difference', () => ({
    before: props.before,
    after: props.after,
    fn: address.number('fn') ?? -1,
    page: address.number('callers') ?? 1,
}));
const columns = computed<Column[]>(() => [
    { key: 'name', label: t('table.caller') },
    { key: 'calls', label: t('compare.calls'), numeric: true },
    { key: 'totalTime', label: t('compare.totalTime'), numeric: true },
]);
</script>

<template>
    <p>
        <RouterLink :to="{ path: '/compare', query: { before, after } }">{{ t('state.backCompare') }}</RouterLink>
    </p>
    <LoadState v-if="!data" :loading="loading" :failure="failure" @retry="retry" />
    <article v-else class="difference">
        <h2><FullName :text="data.fn.name" /></h2>
        <p v-if="data.fn.twin" class="difference__file">
            <FullName v-if="data.fn.file !== null" :text="data.fn.file" />
            <template v-else>{{ t('table.builtIn') }}</template>
        </p>
        <p>{{ t('compare.lines', { before: data.fn.lineBefore ?? '-', after: data.fn.lineAfter ?? '-' }) }}</p>
        <dl class="difference__figures">
            <div>
                <dt>{{ t('compare.calls') }}</dt>
                <dd><FigureChange :figure="data.fn.calls" :format="count" /></dd>
            </div>
            <div>
                <dt>{{ t('compare.selfTime') }}</dt>
                <dd><FigureChange :figure="data.fn.selfTime" :format="duration" /></dd>
            </div>
            <div>
                <dt>{{ t('compare.totalTime') }}</dt>
                <dd><FigureChange :figure="data.fn.totalTime" :format="duration" /></dd>
            </div>
            <div>
                <dt>{{ t('compare.memory') }}</dt>
                <dd><FigureChange :figure="data.fn.peak" :format="size" /></dd>
            </div>
        </dl>
        <h3>{{ t('compare.callers') }}</h3>
        <p v-if="data.callers.total === 0">{{ t('compare.noCaller') }}</p>
        <DataTable v-else :label="t('compare.callers')" :columns="columns" :rows="data.callers.rows" :row-key="(row) => row.id ?? -1">
            <template #cell="{ row, column }">
                <template v-if="column.key === 'name'">
                    <FullName v-if="row.name !== null" :text="row.name" />
                    <template v-else>{{ t('compare.outside') }}</template>
                    <template v-if="row.status !== 'both'"> ({{ t(row.status === 'new' ? 'compare.newCaller' : 'compare.goneCaller') }})</template>
                    <small v-if="row.twin" class="difference__file">
                        <FullName v-if="row.file !== null" :text="row.file" />
                        <template v-else>{{ t('table.builtIn') }}</template>
                    </small>
                </template>
                <FigureChange v-else-if="column.key === 'calls'" :figure="row.calls" :format="count" />
                <FigureChange v-else :figure="row.totalTime" :format="duration" />
            </template>
        </DataTable>
        <PagerBar :page="data.callers.page" :pages="data.callers.pages" @go="(page) => address.change({ callers: page })" />
    </article>
</template>

<style scoped>
.difference__file {
    display: block;
    overflow-x: auto;
    color: var(--muted);
}

.difference__figures {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-24);
    margin-block: var(--space-12);
}

.difference__figures dd {
    margin: 0;
}
</style>
