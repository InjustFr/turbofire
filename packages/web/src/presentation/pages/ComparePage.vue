<script setup lang="ts">
import { visible } from '@turbofire/profile';
import { computed, watchEffect } from 'vue';
import { useI18n } from 'vue-i18n';
import { keepEnd } from '../../domain/format.ts';
import { useAddress } from '../../application/useAddress.ts';
import { useProfiles } from '../../application/useProfiles.ts';
import { reading } from '../../application/useReading.ts';
import ComparisonView from '../components/ComparisonView.vue';
import LoadState from '../components/LoadState.vue';
import { useFormat } from '../useFormat.ts';

const { t } = useI18n();
const { date, duration } = useFormat();
const address = useAddress();
const { data, failure, loading, retry } = useProfiles();
const before = computed(() => address.text('before'));
const after = computed(() => address.text('after'));

watchEffect(() => {
    const found = data.value?.profiles.find((entry) => entry.name === address.profile.value);
    if (found?.label !== undefined && found.createdAt !== undefined) reading.value = { label: visible(found.label), createdAt: found.createdAt };
});

const choices = computed(() => {
    const listed = (data.value?.profiles ?? []).filter((entry) => entry.error === undefined);
    const known = new Set(listed.map((entry) => entry.name));
    const others = [before.value, after.value, address.profile.value].filter((name) => name !== '' && !known.has(name));
    return [
        ...listed.map((entry) => {
            const label = entry.label ?? entry.file;
            const time = entry.time === undefined ? '' : entry.estimated ? t('list.estimated', { value: duration(entry.time) }) : duration(entry.time);
            const [text, full] = [keepEnd(label, 32), label].map((shown) => [date(entry.createdAt ?? 0), time, shown].filter(Boolean).join(', '));
            return { name: entry.name, text, full };
        }),
        ...[...new Set(others)].map((name) => ({ name, text: visible(name), full: visible(name) })),
    ];
});

function choose(side: 'before' | 'after', event: Event): void {
    void address.change({ [side]: (event.target as HTMLSelectElement).value, fn: null, page: null });
}
</script>

<template>
    <LoadState v-if="!data" :loading="loading" :failure="failure" @retry="retry" />
    <section v-else>
        <h1>{{ t('compare.title') }}</h1>
        <p v-if="choices.length < 2">{{ t('compare.one') }}</p>
        <template v-else>
            <div class="compare__choice panel">
                <label v-for="side in ['before', 'after'] as const" :key="side" class="compare__side">
                    {{ t(`compare.${side}`) }}
                    <select class="input compare__select" :name="side" :value="side === 'before' ? before : after" @change="choose(side, $event)">
                        <option value="">{{ t('compare.choose') }}</option>
                        <option v-for="choice in choices" :key="choice.name" :value="choice.name" :title="choice.full">{{ choice.text }}</option>
                    </select>
                </label>
                <button type="button" class="button" :disabled="!before && !after" @click="address.change({ before: after, after: before, fn: null })">
                    {{ t('compare.swap') }}
                </button>
            </div>
            <p v-if="!before || !after">{{ t('compare.need') }}</p>
            <ComparisonView v-else :before="before" :after="after" />
        </template>
    </section>
</template>

<style scoped>
.compare__choice {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-12);
    align-items: end;
    margin-block: var(--space-12);
}

.compare__side {
    display: flex;
    flex-direction: column;
    flex: 1 1 18rem;
    min-width: 0;
}

.compare__select {
    width: 100%;
}
</style>
