<script setup lang="ts">
import { computed } from 'vue';
import { RouterLink, type RouteLocationRaw } from 'vue-router';
import { keepEnd, segments } from '../../domain/format.ts';

const props = withDefaults(defineProps<{ text: string; to?: RouteLocationRaw | undefined; most?: number | undefined }>(), {
    to: undefined,
    most: undefined,
});
const short = computed(() => (props.most === undefined ? props.text : keepEnd(props.text, props.most)));
const parts = computed(() => segments(short.value));
</script>

<template>
    <component :is="to ? RouterLink : 'span'" v-bind="to ? { to } : {}" class="name" :class="{ 'name--link': to }" :title="text" :tabindex="!to && short !== text ? 0 : undefined" :aria-label="short === text ? undefined : text">
        <template v-for="(part, index) in parts" :key="index"><wbr v-if="index > 0" /><span class="name__part">{{ part }}</span></template>
    </component>
</template>

<style scoped>
.name {
    unicode-bidi: isolate;
}

.name__part {
    white-space: nowrap;
}

.name--link {
    color: var(--blue);
    text-decoration: none;
}

.name--link:hover {
    text-decoration: underline;
}
</style>
