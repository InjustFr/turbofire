<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import { useAddress } from '../../application/useAddress.ts';
import type { Measure, Summary } from '../../domain/model.ts';
import NoteLine from './NoteLine.vue';

defineProps<{ measure: Measure; summary?: Summary | undefined }>();
const { t } = useI18n();
const address = useAddress();

function choose(measure: Measure): void {
    void address.change({ measure: measure === 'memory' ? 'memory' : null });
}
</script>

<template>
    <div v-if="summary?.memory !== null" class="measure" role="group" :aria-label="t('measure.label')">
        <button
            v-for="each in ['time', 'memory'] as const"
            :key="each"
            type="button"
            class="button"
            :aria-pressed="measure === each"
            @click="choose(each)"
        >
            {{ t(`measure.${each}`) }}
        </button>
    </div>
    <template v-if="summary">
        <NoteLine v-if="measure === 'memory' && summary.memory !== null">{{ t(summary.sampled ? 'measure.sampled' : 'measure.traced') }}</NoteLine>
        <template v-if="summary.sampled">
            <NoteLine>{{ t('measure.noCallerCalls') }}</NoteLine>
            <NoteLine>{{ t('order.sampled') }}</NoteLine>
        </template>
    </template>
</template>

<style scoped>
.measure {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-8);
    margin-block: var(--space-12);
}
</style>
