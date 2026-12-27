<script setup lang="ts">
import { TooltipContent, TooltipPortal, TooltipRoot, TooltipTrigger } from 'reka-ui';
import { computed } from 'vue';
import { RouterLink, type RouteLocationRaw } from 'vue-router';
import { keepEnd, segments } from '../../domain/format.ts';

const props = withDefaults(defineProps<{ text: string; to?: RouteLocationRaw | undefined; most?: number | undefined; shown?: string | undefined }>(), {
    to: undefined,
    most: undefined,
    shown: undefined,
});
const short = computed(() => props.shown ?? (props.most === undefined ? props.text : keepEnd(props.text, props.most)));
const parts = computed(() => segments(short.value));
</script>

<template>
    <TooltipRoot v-if="short !== text">
        <TooltipTrigger as-child>
            <component :is="to ? RouterLink : 'span'" v-bind="to ? { to } : { tabindex: 0 }" class="name" :class="{ 'name--link': to }" :aria-label="text">
                <template v-for="(part, index) in parts" :key="index"><wbr v-if="index > 0" /><span class="name__part">{{ part }}</span></template>
            </component>
        </TooltipTrigger>
        <TooltipPortal>
            <TooltipContent class="name__full" side="top" :collision-padding="8">
                <template v-for="(part, index) in segments(text)" :key="index"><wbr v-if="index > 0" />{{ part }}</template>
            </TooltipContent>
        </TooltipPortal>
    </TooltipRoot>
    <component :is="to ? RouterLink : 'span'" v-else v-bind="to ? { to } : {}" class="name" :class="{ 'name--link': to }">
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

<style>
.name__full {
    max-width: min(40rem, 90vw);
    max-height: 50vh;
    overflow: auto;
    padding: var(--space-8) var(--space-12);
    border-radius: var(--radius);
    background: var(--text);
    color: var(--panel);
    font-size: var(--text-small);
    user-select: text;
    z-index: 10;
}
</style>
