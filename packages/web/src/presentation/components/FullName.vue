<script setup lang="ts">
import { computed } from 'vue';
import { RouterLink, type RouteLocationRaw } from 'vue-router';
import { segments } from '../../domain/format.ts';

const props = withDefaults(defineProps<{ text: string; to?: RouteLocationRaw | undefined }>(), { to: undefined });
const parts = computed(() => segments(props.text));
</script>

<template>
    <component :is="to ? RouterLink : 'span'" v-bind="to ? { to } : {}" class="name" :class="{ 'name--link': to }" :title="text">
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
