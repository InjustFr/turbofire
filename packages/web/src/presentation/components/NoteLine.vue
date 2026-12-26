<script setup lang="ts">
import { Info, TriangleAlert } from '@lucide/vue';

defineProps<{ warning?: boolean }>();
</script>

<template>
    <p class="note">
        <component :is="warning ? TriangleAlert : Info" class="note__icon" aria-hidden="true" />
        <span class="note__text"><slot /></span>
    </p>
</template>

<style scoped>
.note {
    display: flex;
    gap: var(--space-8);
    align-items: flex-start;
    margin-block: var(--space-8);
    color: var(--muted);
}

.note__icon {
    flex: none;
    width: 1rem;
    height: 1rem;
    margin-top: var(--space-2);
}

.note__text {
    min-width: 0;
    overflow-x: auto;
}
</style>
