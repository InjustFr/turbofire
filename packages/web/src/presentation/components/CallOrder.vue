<script setup lang="ts">
import { Check, ListOrdered } from '@lucide/vue';
import { useI18n } from 'vue-i18n';

defineProps<{ active: boolean }>();
const emit = defineEmits<{ choose: [] }>();
const { t } = useI18n();
</script>

<template>
    <button type="button" class="button order" :aria-pressed="active" @click="emit('choose')">
        <component :is="active ? Check : ListOrdered" class="order__icon" aria-hidden="true" />
        {{ t('order.call') }}
    </button>
</template>

<style scoped>
.order__icon {
    width: 1rem;
    height: 1rem;
}
</style>
