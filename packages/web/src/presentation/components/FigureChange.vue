<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import type { Figure } from '../../domain/model.ts';
import { useFormat } from '../useFormat.ts';

defineProps<{ figure: Figure; format: (value: number) => string; part?: string }>();
const { t } = useI18n();
const { signed } = useFormat();
</script>

<template>
    <template v-if="part === 'before'">{{ figure.before === null ? '' : format(figure.before) }}</template>
    <template v-else-if="part === 'after'">{{ figure.after === null ? '' : format(figure.after) }}</template>
    <template v-else>
        <span v-if="!part" class="change">
            {{ figure.before === null ? '' : format(figure.before) }} → {{ figure.after === null ? '' : format(figure.after) }}
        </span>
        <span class="change" :class="figure.difference === 0 ? 'change--same' : 'change--difference'">
            {{ signed(figure.difference, format) }}<template v-if="figure.possibleNoise">, {{ t('compare.noise') }}</template>
        </span>
    </template>
</template>

<style scoped>
.change {
    display: block;
}

.change--difference {
    font-weight: 600;
}

.change--same {
    color: var(--muted);
}

@media (width < 48rem) {
    .change {
        white-space: normal;
    }
}
</style>
