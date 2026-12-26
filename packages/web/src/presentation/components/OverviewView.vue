<script setup lang="ts">
import { watchEffect } from 'vue';
import { useI18n } from 'vue-i18n';
import { RouterLink } from 'vue-router';
import { useAddress } from '../../application/useAddress.ts';
import { reading } from '../../application/useReading.ts';
import { useWorker } from '../../application/useWorker.ts';
import { useFormat } from '../useFormat.ts';
import FunctionTable from './FunctionTable.vue';
import LoadState from './LoadState.vue';
import RouteMap from './RouteMap.vue';
import SaySentence from './SaySentence.vue';
import WarningNotes from './WarningNotes.vue';

const { t } = useI18n();
const { count } = useFormat();
const address = useAddress();
const { data, failure, loading, retry } = useWorker('overview', () => ({
    profile: address.profile.value,
    sort: address.sort.value,
    dir: address.direction.value,
}));
watchEffect(() => {
    if (data.value) reading.value = data.value.summary;
});
</script>

<template>
    <LoadState v-if="!data" :loading="loading" :failure="failure" @retry="retry" />
    <div v-else :aria-busy="loading">
        <SaySentence :sentence="data.sentence" :summary="data.summary" />
        <WarningNotes :summary="data.summary" :inflated="data.inflated" />
        <RouteMap :route="data.route" :summary="data.summary" />
        <FunctionTable v-if="data.table.total > 0" :rows="data.table.rows" :summary="data.summary" :hot="data.sentence.target?.id ?? null" />
        <p v-if="data.table.total > 0" class="all">
            <RouterLink :to="address.to('/functions', { profile: address.profile.value })">
                {{ t('table.all', { count: count(data.table.total) }, data.table.total) }}
            </RouterLink>
        </p>
    </div>
</template>

<style scoped>
.all {
    margin-block: var(--space-12);
}
</style>
