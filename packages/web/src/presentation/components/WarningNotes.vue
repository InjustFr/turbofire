<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import type { Summary } from '../../domain/model.ts';
import { useFormat } from '../useFormat.ts';
import NameList from './NameList.vue';
import NoteLine from './NoteLine.vue';

const props = defineProps<{ summary: Summary; inflated: string[] }>();
const { t } = useI18n();
const { count } = useFormat();

const notes = computed(() => {
    const { sampled, memory, counts, droppedCalls, droppedSamples, inflatedTotal } = props.summary;
    return [
        sampled ? t(memory === null ? 'warn.sampledTimes' : 'warn.sampled') : '',
        counts ? t('warn.counts') : '',
        droppedCalls > 0 ? t('warn.dropped', { count: count(droppedCalls) }) : '',
        droppedSamples > 0 ? t('warn.droppedSamples', { count: count(droppedSamples) }, droppedSamples) : '',
        inflatedTotal ? t('warn.inflatedTotal') : '',
    ].filter(Boolean);
});
</script>

<template>
    <NoteLine v-for="note in notes" :key="note" warning>{{ note }}</NoteLine>
    <NoteLine v-if="inflated.length > 0" warning><NameList keypath="warn.inflated" :names="inflated" /></NoteLine>
</template>
