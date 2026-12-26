<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import { useAddress } from '../../application/useAddress.ts';
import type { FlameBlock, Overview } from '../../domain/model.ts';
import { segments } from '../../domain/format.ts';
import { useFormat } from '../useFormat.ts';
import FullName from './FullName.vue';

const FIRST_LEVELS = 12;

const props = defineProps<{ flame: NonNullable<Overview['flame']>; total: number; sampled: boolean; slowest: number | null }>();
const { t } = useI18n();
const { count, duration, share } = useFormat();
const address = useAddress();
const router = useRouter();

const expanded = ref(false);
const current = ref(0);
const read = ref('');
const graph = ref<HTMLElement>();
watch(
    () => props.flame.blocks,
    () => {
        current.value = 0;
        read.value = '';
    },
);

const levels = computed(() => (expanded.value ? props.flame.drawn : Math.min(FIRST_LEVELS, props.flame.drawn)));
const shown = computed(() => {
    const { blocks } = props.flame;
    const end = blocks.findIndex((block) => block.level >= levels.value);
    return end === -1 ? blocks : blocks.slice(0, end);
});
const hotName = computed(() => (props.slowest === null ? undefined : props.flame.names[props.slowest]));
const hotShown = computed(() => shown.value.some((block) => block.id !== null && block.id === props.slowest));

function toggle(): void {
    expanded.value = !expanded.value;
    if (!expanded.value && (props.flame.blocks[current.value]?.level ?? 0) >= FIRST_LEVELS) {
        current.value = 0;
        read.value = '';
    }
}

const nameOf = (block: FlameBlock): string => (block.id === null ? '' : (props.flame.names[block.id] as string));

function label(block: FlameBlock): string {
    const name = block.id === null ? t('flame.group', { count: count(block.grouped) }, block.grouped) : nameOf(block);
    return t(props.sampled ? 'flame.readEstimated' : 'flame.read', { name, time: duration(block.time), share: share(block.time / props.total) });
}

function open(block: FlameBlock): void {
    if (block.id !== null) void router.push(address.to('/functions', { profile: address.profile.value, fn: block.id }));
}

function focused(index: number, block: FlameBlock): void {
    current.value = index;
    read.value = label(block);
}

async function move(event: KeyboardEvent): Promise<void> {
    const { blocks, drawn } = props.flame;
    const from = blocks[current.value];
    if (!from) return;
    let to = -1;
    if (event.key === 'ArrowDown') to = blocks.findIndex((block) => block.parent === current.value);
    else if (event.key === 'ArrowUp') to = from.parent;
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        const next = current.value + (event.key === 'ArrowLeft' ? -1 : 1);
        if (blocks[next]?.level === from.level) to = next;
    } else return;
    event.preventDefault();
    const found = blocks[to];
    if (!found) return;
    if (found.level >= levels.value && found.level < drawn) expanded.value = true;
    current.value = to;
    await nextTick();
    graph.value?.querySelector<HTMLElement>(`[data-block="${to}"]`)?.focus();
}
</script>

<template>
    <section class="flame panel" :aria-label="t('flame.title')">
        <h2 class="visually-hidden">{{ t('flame.title') }}</h2>
        <div class="flame__frame">
            <div ref="graph" class="flame__graph" :style="{ height: `${levels * 1.75}rem` }" @keydown="move">
                <button
                    v-for="(block, index) in shown"
                    :key="index"
                    type="button"
                    class="flame__block"
                    :class="{ 'flame__block--hot': block.id !== null && block.id === slowest, 'flame__block--group': block.id === null }"
                    :style="{ left: `${block.start * 100}%`, width: `${block.width * 100}%`, top: `${block.level * 1.75}rem` }"
                    :tabindex="index === current ? 0 : -1"
                    :data-block="index"
                    :aria-label="label(block)"
                    :aria-disabled="block.id === null"
                    :title="label(block)"
                    @focus="focused(index, block)"
                    @mouseenter="read = label(block)"
                    @click="open(block)"
                >
                    <span class="flame__text" aria-hidden="true">
                        <span class="flame__name">
                            <span class="flame__fit" />
                            <span v-if="block.id === null" class="flame__part">{{ t('flame.more', { count: count(block.grouped) }) }}</span>
                            <template v-else>
                                <span v-for="(part, at) in segments(nameOf(block)).reverse()" :key="at" class="flame__part">{{ part }}</span>
                            </template>
                        </span>
                        <span class="flame__time">{{ duration(block.time) }}</span>
                    </span>
                </button>
            </div>
        </div>
        <p class="flame__read">{{ read || t('flame.hint') }}</p>
        <p v-if="hotShown && hotName !== undefined" class="flame__legend">
            <span class="flame__swatch" aria-hidden="true" />
            <i18n-t keypath="flame.slowest" scope="global" tag="span">
                <template #name><FullName :text="hotName" :most="48" /></template>
            </i18n-t>
        </p>
        <p class="flame__about">
            <template v-if="flame.levels > FIRST_LEVELS">
                <span>{{ t('flame.levels', { count: count(flame.levels) }, flame.levels) }}</span>
                <span v-if="!expanded && flame.drawn > FIRST_LEVELS">{{ t('flame.first', { count: levels }) }}</span>
                <i18n-t v-if="hotName !== undefined && flame.hotLevel !== null" keypath="flame.appears" scope="global" tag="span">
                    <template #name><FullName :text="hotName" :most="48" /></template>
                    <template #level>{{ count(flame.hotLevel) }}</template>
                </i18n-t>
            </template>
            <span v-if="flame.capped">{{ t('flame.capped', { count: count(flame.levels - flame.drawn) }, flame.levels - flame.drawn) }}</span>
            <span v-if="flame.tooNarrow > 0">{{ t('flame.narrow', { count: count(flame.tooNarrow) }, flame.tooNarrow) }}</span>
        </p>
        <button v-if="flame.drawn > FIRST_LEVELS" type="button" class="button" :aria-expanded="expanded" @click="toggle">
            {{ expanded ? t('flame.fewer', { count: FIRST_LEVELS }) : t('flame.all') }}
        </button>
    </section>
</template>

<style scoped>
.flame__read {
    margin-block: var(--space-8);
    overflow-x: auto;
    color: var(--muted);
}

.flame__frame {
    overflow-x: auto;
    padding: var(--space-2);
}

.flame__graph {
    position: relative;
}

.flame__block {
    position: absolute;
    height: 1.75rem;
    overflow: hidden;
    padding: 0;
    border: 0;
    background: var(--time);
    box-shadow: inset 0 0 0 var(--space-1) var(--panel);
    color: var(--text);
    font: inherit;
    font-size: var(--text-small);
    text-align: left;
    cursor: pointer;
}

.flame__block:hover {
    box-shadow: inset 0 0 0 var(--space-2) var(--blue);
}

.flame__block:focus-visible {
    outline: 0.1875rem solid var(--blue);
    outline-offset: 0;
    z-index: 1;
}

.flame__block--hot {
    background: var(--hot);
    box-shadow: inset 0 0 0 var(--space-2) var(--text);
}

.flame__block--group {
    background: var(--border);
    cursor: default;
}

.flame__text {
    display: flex;
    flex-wrap: wrap;
    column-gap: var(--space-8);
    height: 1.25rem;
    margin-inline: var(--space-8);
    overflow: hidden;
    line-height: 1.25rem;
}

.flame__name {
    display: flex;
    flex-direction: row-reverse;
    flex-wrap: wrap;
    justify-content: flex-end;
    min-width: 0;
    height: 1.25rem;
    overflow: hidden;
}

.flame__fit {
    width: 0;
    height: 1.25rem;
}

.flame__part,
.flame__time {
    white-space: pre;
}

.flame__legend {
    display: flex;
    gap: var(--space-8);
    align-items: center;
    overflow-x: auto;
}

.flame__swatch {
    flex: none;
    width: 1rem;
    height: 1rem;
    background: var(--hot);
    box-shadow: inset 0 0 0 var(--space-2) var(--text);
}

.flame__about {
    display: flex;
    flex-wrap: wrap;
    column-gap: var(--space-4);
    overflow-x: auto;
    color: var(--muted);
}
</style>
