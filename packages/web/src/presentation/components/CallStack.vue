<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useAddress } from '../../application/useAddress.ts';
import type { Named } from '../../domain/model.ts';
import { fold } from '../../domain/stack.ts';
import { useFormat } from '../useFormat.ts';
import FullName from './FullName.vue';

const props = defineProps<{ stack: Named[]; current: number }>();
const { t } = useI18n();
const { count } = useFormat();
const address = useAddress();
const unfolded = ref(false);
watch(
    () => props.current,
    () => (unfolded.value = false),
);
const parts = computed(() => (unfolded.value ? { head: props.stack, folded: [], tail: [] } : fold(props.stack)));
const list = ref<HTMLElement>();

async function unfold(): Promise<void> {
    const first = parts.value.head.length;
    unfolded.value = true;
    await nextTick();
    list.value?.children[first]?.querySelector<HTMLElement>('a')?.focus();
}

const link = (id: number) => address.to('/functions', { profile: address.profile.value, fn: id });
</script>

<template>
    <ol ref="list" class="stack">
        <li v-for="entry in parts.head" :key="entry.id" class="stack__entry" :aria-current="entry.id === current ? 'true' : undefined">
            <FullName :text="entry.name" :to="link(entry.id)" />
        </li>
        <li v-if="parts.folded.length > 0" class="stack__entry">
            <button type="button" class="button" @click="unfold">
                {{ t('fn.folded', { count: count(parts.folded.length) }) }}
            </button>
        </li>
        <li v-for="entry in parts.tail" :key="entry.id" class="stack__entry" :aria-current="entry.id === current ? 'true' : undefined">
            <FullName :text="entry.name" :to="link(entry.id)" />
        </li>
    </ol>
</template>

<style scoped>
.stack {
    margin: 0;
    overflow-x: auto;
    padding-left: var(--space-32);
    line-height: 2;
}

.stack__entry[aria-current] {
    font-weight: 600;
}
</style>
