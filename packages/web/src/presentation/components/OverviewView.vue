<script setup lang="ts">
import { computed, watchEffect } from 'vue';
import { useI18n } from 'vue-i18n';
import { RouterLink } from 'vue-router';
import { useAddress } from '../../application/useAddress.ts';
import { reading } from '../../application/useReading.ts';
import { useWorker } from '../../application/useWorker.ts';
import { sortOf } from '../../domain/table.ts';
import { useFormat } from '../useFormat.ts';
import { useNothing } from '../useNothing.ts';
import { useNarrow } from '../useNarrow.ts';
import FigureCards from './FigureCards.vue';
import FlameGraph from './FlameGraph.vue';
import FullName from './FullName.vue';
import FunctionTable from './FunctionTable.vue';
import LoadState from './LoadState.vue';
import NoteLine from './NoteLine.vue';
import SaySentence from './SaySentence.vue';
import WarningNotes from './WarningNotes.vue';

const { t } = useI18n();
const { count } = useFormat();
const address = useAddress();
const narrow = useNarrow();
const { data, failure, loading, retry } = useWorker('overview', () => ({
    profile: address.profile.value,
    sort: address.sort.value,
    dir: address.direction.value,
    least: narrow.value ? 0.01 : 0.005,
}));
watchEffect(() => {
    if (data.value) reading.value = data.value.summary;
});

const nothing = useNothing(() => data.value?.summary);
const title = computed(() => {
    const all = (data.value?.table.total ?? 0) <= (data.value?.table.rows.length ?? 0);
    const text = t(all ? 'table.listed' : 'table.telling');
    return data.value && sortOf(data.value.summary, address.sort.value) === 'call' ? t('table.inCallOrder', { title: text }) : text;
});
</script>

<template>
    <LoadState v-if="!data" :loading="loading" :failure="failure" @retry="retry" />
    <div v-else :aria-busy="loading">
        <h1><FullName :text="data.summary.label" /></h1>
        <p v-if="nothing">{{ nothing }}</p>
        <SaySentence v-else :sentence="data.sentence" :summary="data.summary" :garbage="data.garbage" />
        <WarningNotes :summary="data.summary" :inflated="data.inflated" />
        <FigureCards :summary="data.summary" :slowest="data.sentence.target" />
        <template v-if="!nothing">
            <FlameGraph
                v-if="data.flame"
                :flame="data.flame"
                :total="data.summary.time"
                :sampled="data.summary.sampled"
            />
            <FunctionTable :rows="data.table.rows" :summary="data.summary" :hot="data.sentence.target?.id ?? null" :title="title">
                <p>
                    <RouterLink :to="address.to('/functions', { profile: address.profile.value })">
                        {{ t('table.all', { count: count(data.table.total) }, data.table.total) }}
                    </RouterLink>
                </p>
            </FunctionTable>
            <NoteLine v-if="data.summary.sampled">{{ t('order.sampled') }}</NoteLine>
        </template>
    </div>
</template>
