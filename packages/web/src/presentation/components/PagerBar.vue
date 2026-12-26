<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import { useFormat } from '../useFormat.ts';

const props = defineProps<{ page: number; pages: number }>();
const emit = defineEmits<{ go: [page: number] }>();
const { t } = useI18n();
const { count } = useFormat();

function go(page: number): void {
    if (page >= 1 && page <= props.pages && page !== props.page) emit('go', page);
}

function typed(event: Event): void {
    const value = Number((event.target as HTMLInputElement).value);
    if (Number.isInteger(value) && value >= 1) emit('go', value);
}
</script>

<template>
    <nav v-if="pages > 1" class="pager" :aria-label="t('pager.label')">
        <button type="button" class="button" :aria-disabled="page === 1" @click="go(1)">{{ t('pager.first') }}</button>
        <button type="button" class="button" :aria-disabled="page === 1" @click="go(page - 1)">{{ t('pager.previous') }}</button>
        <label class="pager__place">
            {{ t('pager.page') }}
            <input class="input pager__input" type="number" min="1" :max="pages" :value="page" @change="typed" />
            {{ t('pager.of', { count: count(pages) }) }}
        </label>
        <button type="button" class="button" :aria-disabled="page === pages" @click="go(page + 1)">{{ t('pager.next') }}</button>
        <button type="button" class="button" :aria-disabled="page === pages" @click="go(pages)">{{ t('pager.last') }}</button>
    </nav>
</template>

<style scoped>
.pager {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-8);
    align-items: center;
    margin-block: var(--space-12);
}

.pager__input {
    width: 6rem;
}
</style>
