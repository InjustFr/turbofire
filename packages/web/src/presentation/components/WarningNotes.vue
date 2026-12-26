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
    const { sampled, counts, droppedCalls, inflatedTotal } = props.summary;
    return [
        sampled ? t('warn.sampled') : '',
        counts ? t('warn.counts') : '',
        droppedCalls > 0 ? t('warn.dropped', { count: count(droppedCalls) }) : '',
        inflatedTotal ? t('warn.inflatedTotal') : '',
    ].filter(Boolean);
});
</script>

<template>
    <NoteLine v-for="note in notes" :key="note" warning>{{ note }}</NoteLine>
    <NoteLine v-if="inflated.length > 0" warning><NameList keypath="warn.inflated" :names="inflated" /></NoteLine>
</template>
