<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { useAddress } from '../../application/useAddress.ts';
import { shortName } from '../../domain/format.ts';
import type { Named, Summary } from '../../domain/model.ts';
import { useFormat } from '../useFormat.ts';
import FullName from './FullName.vue';

const props = defineProps<{ summary: Summary; slowest: Named | null }>();
const { t } = useI18n();
const { count, duration, size } = useFormat();
const address = useAddress();

const figures = computed(() => {
    const { sampled, time, memory, peakMemory, calls } = props.summary;
    const estimated = sampled ? t('figure.estimated') : '';
    return [
        { label: t('figure.time'), value: duration(time), note: estimated },
        { label: t('figure.peak'), value: size(peakMemory), note: peakMemory === null ? t('figure.noPeak') : '' },
        { label: t('figure.calls'), value: count(calls), note: calls !== null ? '' : memory === null ? t('figure.neverCalls') : t('figure.noCalls') },
    ];
});
</script>

<template>
    <dl class="cards" :aria-label="t('figure.label')">
        <div v-for="figure in figures" :key="figure.label" class="cards__card">
            <dt class="cards__label">{{ figure.label }}</dt>
            <dd class="cards__value">{{ figure.value }}</dd>
            <dd v-if="figure.note" class="cards__note">{{ figure.note }}</dd>
        </div>
        <div class="cards__card">
            <dt class="cards__label">{{ t('figure.slowest') }}</dt>
            <dd class="cards__value cards__value--name">
                <FullName
                    v-if="slowest"
                    :text="slowest.name"
                    :shown="shortName(slowest.name)"
                    :to="address.to('/functions', { profile: address.profile.value, fn: slowest.id })"
                />
            </dd>
        </div>
    </dl>
</template>

<style scoped>
.cards {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: var(--space-16);
    margin-block: var(--space-12);
}

.cards__card {
    overflow-x: auto;
    padding: var(--space-12) var(--space-16);
    border: var(--space-1) solid var(--border);
    border-radius: var(--radius);
    background: var(--panel);
}

.cards__label {
    color: var(--faint);
}

.cards__value {
    margin: var(--space-4) 0 0;
    font-size: var(--text-huge);
    font-weight: 600;
}

.cards__value--name {
    font-size: var(--text-medium);
    line-height: 1.5;
    overflow-wrap: anywhere;
}

.cards__value--name :deep(.name__part) {
    white-space: normal;
}

.cards__note {
    margin: 0;
    color: var(--muted);
    font-size: var(--text-small);
}

@media (width < 64rem) {
    .cards {
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: var(--space-8);
    }
}
</style>
