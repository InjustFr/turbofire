<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { keepEnd } from '../../domain/format.ts';
import type { Summary } from '../../domain/model.ts';
import { useFormat } from '../useFormat.ts';

const props = defineProps<{ summary: Summary; inflated: string[] }>();
const { t } = useI18n();
const { count } = useFormat();

const notes = computed(() => {
    const { sampled, counts, droppedCalls, inflatedTotal } = props.summary;
    return [
        sampled ? t('warn.sampled') : '',
        counts ? t('warn.counts') : '',
        droppedCalls > 0 ? t('warn.dropped', { count: count(droppedCalls) }) : '',
        inflatedTotal ? t('warn.inflatedTotal') : '',
        props.inflated.length > 0 ? t('warn.inflated', { names: props.inflated.map((name) => keepEnd(name, 60)).join(', ') }) : '',
    ].filter(Boolean);
});
</script>

<template>
    <ul v-if="notes.length > 0" class="notes">
        <li v-for="note in notes" :key="note" class="notes__item">{{ note }}</li>
    </ul>
</template>

<style scoped>
.notes {
    margin-top: var(--space-12);
    padding: 0;
    list-style: none;
}

.notes__item {
    margin-top: var(--space-4);
    padding-left: var(--space-12);
    border-left: 0.375rem solid var(--yellow);
    font-size: var(--text-small);
    overflow-wrap: anywhere;
}
</style>
