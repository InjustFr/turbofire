<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import type { Sentence, Summary } from '../../domain/model.ts';
import { useFormat } from '../useFormat.ts';
import FullName from './FullName.vue';

const props = defineProps<{ sentence: Sentence; summary: Summary; garbage: number | null }>();
const { t } = useI18n();
const { count, duration, share } = useFormat();

const pluralOf = ({ plural }: { plural?: number | undefined }) => (plural === undefined ? {} : { plural });

const headline = computed(() => {
    const { target, standsOut, share: part, calls, fast } = props.sentence;
    if (!target) return null;
    const params = {
        share: props.summary.sampled ? t('say.estimatedShare', { share: share(part) }) : share(part),
        kind: t(/^[A-Z]+ \//.test(props.summary.label) ? 'say.request' : 'say.script'),
        calls: count(calls),
    };
    if (!standsOut) return { key: 'say.nothing', params, name: target.name };
    if (fast) return { key: 'say.fast', params, name: target.name };
    return { key: calls === null ? 'say.stands' : 'say.standsCalls', params, name: target.name, plural: calls ?? undefined };
});

const caller = computed(() => {
    const { caller: main, callerCalls: some, calls } = props.sentence;
    if (main === undefined) return null;
    const params = { some: count(some), calls: count(calls) };
    const from = main === null ? null : main.name;
    if (some === null || calls === null) return { key: from === null ? 'say.mostlyDirect' : 'say.mostly', from, params };
    if (from === null) return { key: some === calls ? 'say.direct' : 'say.someDirect', from, params };
    return { key: some === calls ? 'say.allCalls' : 'say.someCalls', from, params, plural: some === calls ? calls : undefined };
});

const idle = computed(() => {
    const { idle: time, time: busy } = props.summary;
    return time === null ? null : { share: share(time + busy > 0 ? time / (time + busy) : 0), time: duration(time) };
});
</script>

<template>
    <p class="say">
        <i18n-t v-if="headline" :keypath="headline.key" scope="global" tag="span" v-bind="pluralOf(headline)">
            <template #name><FullName :text="headline.name" /></template>
            <template #share>{{ headline.params.share }}</template>
            <template #kind>{{ headline.params.kind }}</template>
            <template #calls>{{ headline.params.calls }}</template>
        </i18n-t>
        <template v-else>{{ t('say.empty') }}</template>
        {{ ' ' }}
        <i18n-t v-if="caller" :keypath="caller.key" scope="global" tag="span" v-bind="pluralOf(caller)">
            <template #caller><FullName :text="caller.from ?? ''" /></template>
            <template #some>{{ caller.params.some }}</template>
            <template #calls>{{ caller.params.calls }}</template>
        </i18n-t>
        <template v-if="sentence.inlined && sentence.target">
            {{ ' ' }}
            <i18n-t :keypath="sentence.inlined.possible === null ? 'say.inlined' : 'say.inlinedPossibly'" scope="global" tag="span">
                <template #name><FullName :text="sentence.target.name" /></template>
                <template #possible><FullName :text="sentence.inlined.possible ?? ''" /></template>
            </i18n-t>
        </template>
        <template v-if="garbage !== null">{{ ' ' }}{{ t('say.garbage', { share: share(garbage) }) }}</template>
        <template v-if="idle">{{ ' ' }}{{ t('say.idle', idle) }}</template>
        <template v-if="sentence.outsideLarger && sentence.target">
            {{ ' ' }}
            <i18n-t keypath="say.outside" scope="global" tag="span">
                <template #name><FullName :text="sentence.target.name" /></template>
            </i18n-t>
        </template>
    </p>
</template>

<style scoped>
.say {
    margin-block: var(--space-4) var(--space-16);
    overflow-wrap: anywhere;
    color: var(--muted);
    font-size: var(--text-medium);
    line-height: 1.5;
}

.say :deep(.name__part) {
    white-space: normal;
}
</style>
