<script setup lang="ts">
import { computed, watchEffect } from 'vue';
import { useI18n } from 'vue-i18n';
import { useAddress } from '../../application/useAddress.ts';
import { useProfiles } from '../../application/useProfiles.ts';
import { reading } from '../../application/useReading.ts';
import { useFormat } from '../useFormat.ts';
import type { Column } from '../columns.ts';
import DataTable from './DataTable.vue';
import FullName from './FullName.vue';
import LoadState from './LoadState.vue';

const { t } = useI18n();
const { count, duration, date } = useFormat();
const address = useAddress();
const { data, failure, loading, retry } = useProfiles();
watchEffect(() => (reading.value = undefined));

const columns = computed<Column[]>(() => [
    { key: 'name', label: t('list.profile') },
    { key: 'runtime', label: t('list.runtime') },
    { key: 'date', label: t('list.date') },
    { key: 'time', label: t('list.time'), numeric: true },
]);
</script>

<template>
    <LoadState v-if="!data" :loading="loading" :failure="failure" @retry="retry" />
    <section v-else class="list">
        <template v-if="data.total === 0">
            <h1 class="list__title">{{ t('list.empty') }}</h1>
            <p>{{ t('list.record') }}</p>
            <p><code>npx turbofire run your-script.php</code></p>
        </template>
        <template v-else>
            <h1 class="list__title">{{ t('list.title') }}</h1>
            <DataTable :label="t('list.title')" :columns="columns" :rows="data.profiles" :row-key="(row) => row.name">
                <template #cell="{ row, column }">
                    <template v-if="column.key === 'name'">
                        <strong>
                            <FullName :text="row.label ?? row.file" :to="address.to('/overview', { profile: row.name })" />
                        </strong>
                        <small class="list__file">
                            <FullName :text="row.file" />
                            <template v-if="row.error !== undefined">: {{ row.error === 'tooLarge' ? t('state.tooLarge') : row.error }}</template>
                        </small>
                    </template>
                    <template v-else-if="column.key === 'runtime'">{{ row.runtime }}</template>
                    <template v-else-if="column.key === 'date'">{{ row.createdAt === undefined ? '' : date(row.createdAt) }}</template>
                    <template v-else-if="row.time !== undefined">
                        {{ row.estimated ? t('list.estimated', { value: duration(row.time) }) : duration(row.time) }}
                    </template>
                </template>
            </DataTable>
            <p v-if="data.total > data.profiles.length">
                {{ t('list.older', { count: count(data.total - data.profiles.length) }, data.total - data.profiles.length) }}
            </p>
        </template>
    </section>
</template>

<style scoped>
.list {
    padding-top: var(--space-24);
}

.list__title {
    margin-bottom: var(--space-12);
    font-size: var(--text-large);
}

.list__file {
    display: block;
    color: var(--faint);
    overflow-wrap: anywhere;
}
</style>
