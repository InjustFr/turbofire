<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import type { Verdict } from '../../domain/model.ts';
import { useFormat } from '../useFormat.ts';
import FullName from './FullName.vue';

const props = defineProps<{ verdict: Verdict }>();
const { t } = useI18n();
const { count, duration, share } = useFormat();

const total = computed(() => {
    const { trend, amount, percent } = props.verdict;
    const params = { amount: duration(amount), percent: percent === null ? '' : share(percent) };
    const bare = percent === null && (trend === 'faster' || trend === 'slower') ? 'Bare' : '';
    return t(`verdict.${trend}${bare}`, params);
});

const largest = computed(() => {
    const change = props.verdict.largest;
    if (!change) return null;
    const { status, measure, difference, name, id } = change;
    const kind = status === 'new' ? 'New' : status === 'gone' ? 'Gone' : difference > 0 ? 'Up' : 'Down';
    const size = Math.abs(difference);
    return {
        key: `verdict.${measure}${kind}`,
        name,
        id,
        amount: measure === 'time' ? duration(size) : count(size),
        plural: measure === 'time' ? undefined : size,
    };
});
</script>

<template>
    <p class="verdict">
        {{ total }}
        <i18n-t v-if="largest" :keypath="largest.key" scope="global" tag="span" v-bind="largest.plural === undefined ? {} : { plural: largest.plural }">
            <template #name><FullName :text="largest.name" :to="{ path: '/compare', query: { ...$route.query, fn: largest.id } }" /></template>
            <template #amount>{{ largest.amount }}</template>
        </i18n-t>
    </p>
</template>

<style scoped>
.verdict {
    overflow-x: auto;
    margin-block: var(--space-12);
    font-size: var(--text-medium);
    font-weight: 500;
    line-height: 1.5;
}
</style>
