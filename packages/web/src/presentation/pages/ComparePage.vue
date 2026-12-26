<script setup lang="ts">
import { visible } from '@turbofire/profile';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { keepEnd } from '../../domain/format.ts';
import { useAddress } from '../../application/useAddress.ts';
import { useProfiles } from '../../application/useProfiles.ts';
import ComparisonView from '../components/ComparisonView.vue';
import LoadState from '../components/LoadState.vue';
import { useFormat } from '../useFormat.ts';

const { t } = useI18n();
const { date } = useFormat();
const address = useAddress();
const { data, failure, loading, retry } = useProfiles();
const before = computed(() => address.text('before'));
const after = computed(() => address.text('after'));

const choices = computed(() => {
    const listed = (data.value?.profiles ?? []).filter((entry) => entry.error === undefined);
    const known = new Set(listed.map((entry) => entry.name));
    const others = [before.value, after.value, address.profile.value].filter((name) => name !== '' && !known.has(name));
    return [
        ...listed.map((entry) => ({ name: entry.name, text: `${keepEnd(entry.label ?? entry.file, 32)}, ${date(entry.createdAt ?? 0)}` })),
        ...[...new Set(others)].map((name) => ({ name, text: visible(name) })),
    ];
});

function choose(side: 'before' | 'after', event: Event): void {
    void address.change({ [side]: (event.target as HTMLSelectElement).value, fn: null, page: null });
}
</script>

<template>
    <LoadState v-if="!data" :loading="loading" :failure="failure" @retry="retry" />
    <section v-else class="compare">
        <h1 class="compare__title">{{ t('compare.title') }}</h1>
        <p v-if="choices.length < 2">{{ t('compare.one') }}</p>
        <template v-else>
            <div class="compare__choice">
                <label v-for="side in ['before', 'after'] as const" :key="side" class="compare__side">
                    {{ t(`compare.${side}`) }}
                    <select class="input compare__select" :name="side" :value="side === 'before' ? before : after" @change="choose(side, $event)">
                        <option value="">{{ t('compare.choose') }}</option>
                        <option v-for="choice in choices" :key="choice.name" :value="choice.name">{{ choice.text }}</option>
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
.compare {
    padding-top: var(--space-24);
}

.compare__title {
    font-size: var(--text-large);
}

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
