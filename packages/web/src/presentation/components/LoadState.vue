<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import { RouterLink } from 'vue-router';
import type { Failure } from '../../domain/model.ts';

defineProps<{ loading: boolean; failure: Failure | undefined }>();
const emit = defineEmits<{ retry: [] }>();

function retry(): void {
    document.getElementById('content')?.focus();
    emit('retry');
}
const { t } = useI18n();
</script>

<template>
    <div v-if="failure" class="state" role="alert">
        <h1 class="state__title">{{ t(`state.${failure.code}`) }}</h1>
        <p v-if="failure.reason" class="state__reason">{{ failure.reason }}</p>
        <p class="state__actions">
            <button type="button" class="button" @click="retry">{{ t('state.retry') }}</button>
            <RouterLink :to="{ path: '/' }">{{ t('state.back') }}</RouterLink>
        </p>
    </div>
    <p v-else-if="loading" class="state" role="status">{{ t('state.loading') }}</p>
</template>

<style scoped>
.state {
    padding-block: var(--space-24);
}

.state__title {
    font-size: var(--text-large);
}

.state__reason {
    margin-top: var(--space-8);
    overflow-wrap: anywhere;
}

.state__actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-16);
    align-items: center;
    margin-top: var(--space-16);
}
</style>
