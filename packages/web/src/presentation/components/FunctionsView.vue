<script setup lang="ts">
import { ref, watch, watchEffect } from 'vue';
import { useI18n } from 'vue-i18n';
import { useAddress } from '../../application/useAddress.ts';
import { reading } from '../../application/useReading.ts';
import { useWorker } from '../../application/useWorker.ts';
import { useFormat } from '../useFormat.ts';
import FunctionTable from './FunctionTable.vue';
import LoadState from './LoadState.vue';
import PagerBar from './PagerBar.vue';
import WarningNotes from './WarningNotes.vue';

const { t } = useI18n();
const { count } = useFormat();
const address = useAddress();
const search = ref(address.text('q'));
watch(
    () => address.text('q'),
    (value) => (search.value = value),
);
const { data, failure, loading, retry } = useWorker('table', () => ({
    profile: address.profile.value,
    sort: address.sort.value,
    dir: address.direction.value,
    search: address.text('q'),
    page: address.number('page') ?? 1,
}));
watchEffect(() => {
    if (data.value) reading.value = data.value.summary;
});

const field = ref<HTMLInputElement>();

function clear(): void {
    field.value?.focus();
    void address.change({ q: null });
}

function typed(): void {
    void address.change({ q: search.value, page: null }, address.text('q') !== '');
}
</script>

<template>
    <LoadState v-if="!data" :loading="loading" :failure="failure" @retry="retry" />
    <section v-else class="functions" :aria-busy="loading">
        <h1 class="functions__title">{{ t('table.title') }}</h1>
        <WarningNotes :summary="data.summary" :inflated="[]" />
        <p class="functions__search">
            <label>
                {{ t('table.search') }}
                <input ref="field" v-model="search" class="input" type="search" @input="typed" />
            </label>
            <span role="status">{{ t('table.found', { count: count(data.table.total) }, data.table.total) }}</span>
        </p>
        <p v-if="data.table.total === 0 && data.summary.functionCount === 0">{{ t('say.empty') }}</p>
        <p v-else-if="data.table.total === 0">
            {{ t('table.none') }}
            <button type="button" class="button" @click="clear">{{ t('table.clear') }}</button>
        </p>
        <template v-else>
            <FunctionTable :rows="data.table.rows" :summary="data.summary" :hot="null" />
            <PagerBar :page="data.table.page" :pages="data.table.pages" @go="(page) => address.change({ page })" />
        </template>
    </section>
</template>

<style scoped>
.functions {
    padding-top: var(--space-24);
}

.functions__title {
    font-size: var(--text-large);
}

.functions__search {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-12);
    align-items: end;
    margin-block: var(--space-12);
}
</style>
