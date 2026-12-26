<script setup lang="ts">
import { TooltipContent, TooltipPortal, TooltipRoot, TooltipTrigger } from 'reka-ui';
import { computed } from 'vue';
import { RouterLink, type RouteLocationRaw } from 'vue-router';
import { keepEnd } from '../../domain/format.ts';

const props = withDefaults(defineProps<{ text: string; to?: RouteLocationRaw | undefined; max?: number }>(), { to: undefined, max: 48 });
const short = computed(() => keepEnd(props.text, props.max));
</script>

<template>
    <TooltipRoot v-if="short !== text">
        <TooltipTrigger as-child>
            <RouterLink v-if="to" class="name name--link name--cut" :to="to" :aria-label="text">{{ short }}</RouterLink>
            <span v-else class="name name--cut" tabindex="0" :aria-label="text">{{ short }}</span>
        </TooltipTrigger>
        <TooltipPortal>
            <TooltipContent class="name__full" side="top" :collision-padding="8">{{ text }}</TooltipContent>
        </TooltipPortal>
    </TooltipRoot>
    <RouterLink v-else-if="to" class="name name--link" :to="to">{{ text }}</RouterLink>
    <span v-else class="name">{{ text }}</span>
</template>

<style scoped>
.name {
    overflow-wrap: anywhere;
    unicode-bidi: isolate;
}

.name--cut {
    word-break: break-all;
}

.name--link {
    color: inherit;
    text-decoration: underline;
    text-decoration-color: var(--rule);
    text-underline-offset: 0.2rem;
}

.name__full {
    max-width: min(40rem, 90vw);
    padding: var(--space-8) var(--space-12);
    overflow-wrap: anywhere;
    background: var(--navy);
    color: var(--white);
    font-size: var(--text-small);
    user-select: text;
    z-index: 10;
}
</style>
