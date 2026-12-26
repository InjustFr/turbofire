<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import type { Sentence, Summary } from '../../domain/model.ts';
import { keepEnd } from '../../domain/format.ts';
import { useFormat } from '../useFormat.ts';

const props = defineProps<{ sentence: Sentence; summary: Summary }>();
const { t } = useI18n();
const { count, duration, size, share } = useFormat();

const name = computed(() => keepEnd(props.sentence.target?.name ?? '', 60));
const headline = computed(() => {
    const { target, standsOut, share: part, calls, fast } = props.sentence;
    if (!target) return t('say.empty');
    const shown = props.summary.sampled ? t('say.estimatedShare', { share: share(part) }) : share(part);
    const params = {
        name: name.value,
        share: shown,
        kind: t(/^[A-Z]+ \//.test(props.summary.label) ? 'say.request' : 'say.script'),
        calls: count(calls),
    };
    if (!standsOut) return t('say.nothing', params);
    if (fast) return t('say.fast', params);
    return calls === null ? t('say.stands', params) : t('say.standsCalls', params, calls);
});

const caller = computed(() => {
    const { caller: main, callerCalls: some, calls } = props.sentence;
    if (main === undefined) return '';
    const from = main === null ? null : keepEnd(main.name, 60);
    if (some === null || calls === null) return from === null ? t('say.mostlyDirect') : t('say.mostly', { caller: from });
    const params = { caller: from ?? '', some: count(some), calls: count(calls) };
    if (from === null) return some === calls ? t('say.direct') : t('say.someDirect', params);
    return some === calls ? t('say.allCalls', params, calls) : t('say.someCalls', params);
});

const total = computed(() => {
    const { sampled, time, peakMemory } = props.summary;
    if (sampled) return t('say.totalEstimated', { time: duration(time) });
    return peakMemory === null ? t('say.total', { time: duration(time) }) : t('say.totalPeak', { time: duration(time), peak: size(peakMemory) });
});
</script>

<template>
    <div class="say">
        <h1 class="say__headline" :title="sentence.target?.name">{{ headline }}</h1>
        <p class="say__context">
            {{ caller }} {{ total }}
            <template v-if="summary.idle !== null">{{ t('say.idle', { time: duration(summary.idle) }) }}</template>
            <template v-if="sentence.outsideLarger && sentence.target">{{ t('say.outside', { name }) }}</template>
        </p>
    </div>
</template>

<style scoped>
.say {
    padding-top: var(--space-24);
}

.say__headline {
    max-width: 66rem;
    font-size: var(--text-huge);
    line-height: 1.2;
    overflow-wrap: anywhere;
}

.say__context {
    margin-top: var(--space-8);
    color: var(--muted);
    font-size: var(--text-medium);
    overflow-wrap: anywhere;
}
</style>
