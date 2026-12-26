<script setup lang="ts">
import { Copy } from '@lucide/vue';
import { ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

const props = defineProps<{ text: string; label: string }>();
const { t } = useI18n();
const status = ref('');
watch(
    () => props.text,
    () => (status.value = ''),
);

async function copy(): Promise<void> {
    try {
        await navigator.clipboard.writeText(props.text);
        status.value = t('fn.copied');
    } catch {
        status.value = t('fn.refused');
    }
}
</script>

<template>
    <span class="copy">
        <button type="button" class="button" @click="copy"><Copy class="copy__icon" aria-hidden="true" />{{ label }}</button>
        <span role="status">{{ status }}</span>
    </span>
</template>

<style scoped>
.copy {
    display: inline-flex;
    flex-wrap: wrap;
    gap: var(--space-8);
    align-items: center;
}

.copy__icon {
    width: 1rem;
    height: 1rem;
}
</style>
