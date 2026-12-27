<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import { useAddress } from '../../application/useAddress.ts';
import type { FlameBlock, Measure, NamedFlame } from '../../domain/model.ts';
import { FIRST_ROWS } from '../../domain/flame.ts';
import { blockParts, shortName } from '../../domain/format.ts';
import { useFormat } from '../useFormat.ts';
import FullName from './FullName.vue';

const MANY_LEVELS = 12;

const props = withDefaults(
    defineProps<{ flame: NamedFlame; total: number; sampled: boolean; measure?: Measure; zoomable?: boolean; zoom?: number; find?: string }>(),
    { measure: 'time', zoomable: false, zoom: -1, find: '' },
);
const emit = defineEmits<{ choose: [path: number]; group: [under: number]; out: [] }>();
const { t } = useI18n();
const { count, figure, share } = useFormat();
const address = useAddress();
const router = useRouter();

const expanded = ref(false);
const current = ref(0);
const read = ref('');
const graph = ref<HTMLElement>();
let held = '';
watch(
    () => props.flame.blocks,
    () => {
        current.value = 0;
        read.value = '';
        held = '';
    },
);
watch(
    () => props.zoom,
    async (_, before) => {
        await nextTick();
        const back = before === -1 ? -1 : props.flame.blocks.findIndex((block) => block.path === before);
        focusBlock(Math.max(0, back));
    },
);

const collapsed = computed(() => !props.zoomable && !expanded.value);
const ranges = computed(() => {
    if (collapsed.value) return props.flame.folded;
    const gaps: [number, number][] = [];
    let next = 0;
    for (const { level } of props.flame.blocks) {
        if (level > next) gaps.push([next, level - 1]);
        next = level + 1;
    }
    return gaps;
});
const rows = computed(() => {
    const { drawn } = props.flame;
    const tops = new Map<number, number>();
    const folds: { row: number; count: number }[] = [];
    const most = collapsed.value ? FIRST_ROWS : Infinity;
    let used = 0;
    for (let level = 0; level < drawn && used < most; level++) {
        const range = ranges.value.find(([from]) => from === level);
        if (range) {
            folds.push({ row: used++, count: range[1] - range[0] + 1 });
            level = range[1];
        } else tops.set(level, used++);
    }
    return { tops, folds, used };
});
const shown = computed(() => props.flame.blocks.map((block, index) => ({ block, index })).filter(({ block }) => rows.value.tops.has(block.level)));
const markedName = computed(() => (props.flame.marked === null ? undefined : props.flame.names[props.flame.marked]));
const markedShown = computed(() => shown.value.some(({ block }) => block.id !== null && block.id === props.flame.marked));
const foldable = computed(() => !props.zoomable && (props.flame.drawn > FIRST_ROWS || props.flame.folded.length > 0));

function toggle(): void {
    expanded.value = !expanded.value;
    const level = props.flame.blocks[current.value]?.level ?? 0;
    if (!rows.value.tops.has(level)) {
        current.value = 0;
        read.value = '';
    }
}

const nameOf = (block: FlameBlock): string => (block.id === null ? '' : (props.flame.names[block.id] as string));

function label(block: FlameBlock, shorten = false): string {
    const name = block.id === null ? t('flame.group', { count: count(block.grouped) }, block.grouped) : shorten ? shortName(nameOf(block)) : nameOf(block);
    const calls = block.calls === null ? t('flame.unknownCalls') : t('flame.calls', { count: count(block.calls) }, block.calls);
    const of = t(props.measure === 'time' ? 'measure.ofTime' : props.sampled ? 'measure.ofAllocated' : 'measure.ofGrowth');
    const params = { name, figure: figure(block.value, props.measure), share: share(block.value / props.total), of, calls };
    return t(props.sampled ? 'flame.readEstimated' : 'flame.read', params);
}

function choose(block: FlameBlock): void {
    if (props.zoomable) {
        if (block.id === null) emit('group', block.under);
        else emit('choose', block.path);
    } else if (block.id !== null) void router.push(address.to('/functions', { profile: address.profile.value, fn: block.id }));
}

function focused(index: number, block: FlameBlock): void {
    current.value = index;
    held = label(block, !props.zoomable);
    read.value = held;
}

function hover(block: FlameBlock): void {
    read.value = label(block, !props.zoomable);
}

function leave(blurred: boolean): void {
    if (props.zoomable) return;
    if (blurred) held = '';
    read.value = held;
}

function focusBlock(index: number): void {
    current.value = index;
    graph.value?.querySelector<HTMLElement>(`[data-block="${index}"]`)?.focus();
}

const isFolded = (level: number): boolean => ranges.value.some(([from, to]) => level >= from && level <= to);

function below(index: number): number {
    const { blocks } = props.flame;
    let first = -1;
    for (let at = index + 1; at < blocks.length; at++) {
        if (blocks[at]?.parent !== index) continue;
        if (blocks[at]?.kept) return at;
        if (first === -1) first = at;
    }
    return first;
}

async function move(event: KeyboardEvent): Promise<void> {
    const { blocks, drawn } = props.flame;
    const from = blocks[current.value];
    if (!from) return;
    let to = -1;
    if (event.key === 'Escape' && props.zoomable) emit('out');
    else if (event.key === 'ArrowDown') {
        to = below(current.value);
        while (to !== -1 && isFolded((blocks[to] as FlameBlock).level)) to = below(to);
    } else if (event.key === 'ArrowUp') {
        to = from.parent;
        while (to !== -1 && isFolded((blocks[to] as FlameBlock).level)) to = (blocks[to] as FlameBlock).parent;
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        const next = current.value + (event.key === 'ArrowLeft' ? -1 : 1);
        if (blocks[next]?.level === from.level) to = next;
    } else return;
    event.preventDefault();
    const found = blocks[to];
    if (!found) return;
    if (!rows.value.tops.has(found.level) && found.level < drawn) expanded.value = true;
    current.value = to;
    await nextTick();
    focusBlock(to);
}
</script>

<template>
    <section class="flame panel" :class="{ 'flame--memory': measure === 'memory', 'flame--search': find !== '' }" :aria-label="t('flame.title')">
        <h2 class="visually-hidden">{{ t('flame.title') }}</h2>
        <div class="flame__frame">
            <div ref="graph" class="flame__graph" :style="{ height: `${rows.used * 1.75}rem` }" @keydown="move">
                <p v-for="fold in rows.folds" :key="fold.row" class="flame__fold" :style="{ top: `${fold.row * 1.75}rem` }">
                    {{ t('flame.folded', { count: count(fold.count) }, fold.count) }}
                </p>
                <button
                    v-for="{ block, index } in shown"
                    :key="index"
                    v-memo="[block, index === current, rows, flame, total]"
                    type="button"
                    class="flame__block"
                    :class="{
                        'flame__block--hot': block.id !== null && block.id === flame.marked,
                        'flame__block--group': block.id === null,
                        'flame__block--kept': block.kept,
                        'flame__block--match': block.match,
                    }"
                    :style="{ left: block.kept ? `min(${block.start * 100}%, calc(100% - 1.5rem))` : `${block.start * 100}%`, width: `${block.width * 100}%`, top: `${(rows.tops.get(block.level) ?? 0) * 1.75}rem` }"
                    :tabindex="index === current ? 0 : -1"
                    :data-block="index"
                    :aria-label="label(block)"
                    :aria-disabled="!zoomable && block.id === null"
                    :title="label(block)"
                    @focus="focused(index, block)"
                    @blur="leave(true)"
                    @mouseenter="hover(block)"
                    @mouseleave="leave(false)"
                    @click="choose(block)"
                >
                    <span class="flame__text" aria-hidden="true">
                        <span class="flame__fit" />
                        <span class="flame__time">{{ figure(block.value, measure) }}</span>
                        <span v-if="block.id === null" class="flame__part">{{ t('flame.more', { count: count(block.grouped) }) }}</span>
                        <template v-else>
                            <span v-for="(part, at) in blockParts(nameOf(block)).reverse()" :key="at" class="flame__part">{{ part }}</span>
                        </template>
                    </span>
                </button>
            </div>
        </div>
        <p v-if="zoomable" class="flame__read">{{ read || t('flame.zoomHint') }}</p>
        <div class="flame__caption" :class="{ 'flame__caption--one': !zoomable }">
            <p class="flame__line">
                <span v-if="!zoomable && read" class="flame__now">{{ read }}</span>
                <template v-else>
                    <span v-if="markedShown && markedName !== undefined" class="flame__legend">
                        <span class="flame__swatch" aria-hidden="true" />
                        <i18n-t :keypath="measure === 'time' ? 'flame.slowest' : 'flame.mostMemory'" scope="global" tag="span">
                            <template #name><FullName :text="markedName" :shown="shortName(markedName)" /></template>
                        </i18n-t>
                    </span>
                    <span v-if="!zoomable && flame.tooNarrow > 0">{{ t('flame.narrow', { count: count(flame.tooNarrow) }, flame.tooNarrow) }}</span>
                </template>
            </p>
            <button v-if="foldable" type="button" class="button" :aria-expanded="expanded" @click="toggle">
                {{ expanded ? t('flame.fewer', { count: FIRST_ROWS }) : t('flame.all') }}
            </button>
        </div>
        <p v-if="zoomable || expanded || !foldable" class="flame__about">
            <template v-if="flame.levels > (zoomable ? MANY_LEVELS : FIRST_ROWS)">
                <span>{{ t('flame.levels', { count: count(flame.levels) }, flame.levels) }}</span>
                <i18n-t v-if="markedName !== undefined && flame.hotLevel !== null" :keypath="flame.blocks.some((block) => block.kept) ? 'flame.heaviest' : 'flame.appears'" scope="global" tag="span">
                    <template #name><FullName :text="markedName" :most="48" /></template>
                    <template #level>{{ count(flame.hotLevel) }}</template>
                </i18n-t>
            </template>
            <i18n-t v-if="markedName !== undefined && flame.spread !== null" keypath="flame.spread" scope="global" tag="span" :plural="flame.spread">
                <template #name><FullName :text="markedName" :most="48" /></template>
                <template #count>{{ count(flame.spread) }}</template>
            </i18n-t>
            <span v-if="flame.capped > 0">{{ t('flame.capped', { count: count(flame.capped) }, flame.capped) }}</span>
            <span v-if="zoomable && flame.tooNarrow > 0">{{ t('flame.narrow', { count: count(flame.tooNarrow) }, flame.tooNarrow) }}</span>
        </p>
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

.flame__fold {
    position: absolute;
    left: 0;
    width: 100%;
    height: 1.75rem;
    margin: 0;
    border-block: var(--space-1) dashed var(--faint);
    color: var(--muted);
    font-size: var(--text-small);
    line-height: 1.625rem;
    text-align: center;
}

.flame__block--kept {
    min-width: 1.5rem;
    z-index: 1;
}

.flame--memory .flame__block {
    background: var(--memory);
}

.flame--memory .flame__block--group {
    background: var(--border);
}

.flame--search .flame__block {
    opacity: 0.4;
}

.flame--search .flame__block--match {
    opacity: 1;
    border: var(--space-2) dashed var(--text);
}

.flame--memory .flame__swatch {
    background: var(--memory);
}

.flame__text {
    display: flex;
    flex-direction: row-reverse;
    flex-wrap: wrap;
    justify-content: flex-end;
    height: 1.25rem;
    margin-inline: var(--space-8);
    overflow: hidden;
    line-height: 1.25rem;
}

.flame__fit {
    width: 0;
    height: 1.25rem;
}

.flame__part,
.flame__time {
    white-space: pre;
}

.flame__time + .flame__part {
    margin-right: var(--space-8);
}

.flame__caption {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-8) var(--space-16);
    align-items: center;
    justify-content: space-between;
    margin-top: var(--space-8);
}

.flame__line {
    display: flex;
    flex: 1 1 16rem;
    flex-wrap: wrap;
    gap: var(--space-4) var(--space-16);
    min-width: 0;
    margin: 0;
    color: var(--muted);
}

.flame__now {
    min-width: 0;
    overflow-wrap: anywhere;
}

.flame__legend {
    display: flex;
    gap: var(--space-8);
    align-items: center;
    min-width: 0;
}

.flame__legend > span:last-child {
    min-width: 0;
    overflow-wrap: anywhere;
}

.flame__legend :deep(.name__part) {
    white-space: normal;
}

@media (width >= 90rem) {
    .flame__caption--one,
    .flame__caption--one .flame__line {
        flex-wrap: nowrap;
    }

    .flame__caption--one .flame__line > span {
        flex: none;
    }

    .flame__caption--one .flame__line > .flame__legend,
    .flame__caption--one .flame__line > .flame__now {
        flex: 0 1 auto;
    }

    .flame__caption--one .flame__legend > span:last-child,
    .flame__caption--one .flame__now {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }

    .flame__caption--one .flame__legend :deep(.name__part) {
        white-space: nowrap;
    }

    .flame__caption--one .flame__legend :deep(wbr) {
        display: none;
    }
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
