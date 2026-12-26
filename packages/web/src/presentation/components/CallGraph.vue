<script setup lang="ts">
import { Flame, FolderPlus, MemoryStick } from '@lucide/vue';
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import type { Box, CallDrawing, Line, Measure } from '../../domain/model.ts';
import { keepEnd, segments } from '../../domain/format.ts';
import { useFormat } from '../useFormat.ts';

const WIDTH = 15;
const HEIGHT = 8.75;
const APART = 1;
const BETWEEN = 1.5;
const LABEL = 1.25;

const props = defineProps<{ drawing: CallDrawing; chosen: number | null; measure: Measure; sampled: boolean; full: boolean }>();
const emit = defineEmits<{ choose: [id: number]; open: [key: string] }>();
const { t } = useI18n();
const { count, figure } = useFormat();

const frame = ref<HTMLElement>();
const current = ref('');
const read = ref('');

const value = (amount: number): string => {
    const text = figure(amount, props.measure);
    return props.sampled ? t('graph.estimated', { value: text }) : text;
};
const callsText = (calls: number | null): string => (calls === null ? '' : t('graph.calls', { count: count(calls) }, calls));
const figures = (line: Line): string => [callsText(line.calls), value(line.value)].filter(Boolean).join(' · ');
const nameOf = (box: Box | undefined): string => (box?.kind === 'function' ? box.name : t('graph.outside'));
const itself = (calls: number | null): string => (calls === null ? t('graph.recursive') : t('graph.itself', { count: count(calls) }, calls));

const layout = computed(() => {
    const { boxes, lines } = props.drawing;
    const above: Line[][] = boxes.map(() => []);
    const beneath: Line[][] = boxes.map(() => []);
    for (const line of lines) {
        if (!line.counted) continue;
        const atSource = props.chosen !== null && !line.under;
        (atSource ? beneath : above)[atSource ? line.from : line.to]?.push(line);
    }
    for (const list of above) list.sort((a, b) => Number(a.under) - Number(b.under));
    const levels = boxes.reduce((most, box) => Math.max(most, box.level + 1), 0);
    const upper = new Array<number>(levels).fill(0);
    const lower = new Array<number>(levels).fill(0);
    boxes.forEach((box, index) => {
        upper[box.level] = Math.max(upper[box.level] ?? 0, above[index]?.length ?? 0);
        lower[box.level] = Math.max(lower[box.level] ?? 0, beneath[index]?.length ?? 0);
    });
    const tops: number[] = [];
    let y = 0;
    for (let level = 0; level < levels; level++) {
        y += (level === 0 ? 0 : BETWEEN) + ((upper[level] ?? 0) + (lower[level - 1] ?? 0)) * LABEL;
        tops.push(y);
        y += HEIGHT;
    }
    const place = boxes.map((box) => ({ x: box.column * (WIDTH + APART), y: tops[box.level] ?? 0 }));
    const labels: { key: string; x: number; y: number; figures: string; from: string | null; marked: boolean }[] = [];
    const middles = new Map<Line, { x: number; y: number }>();
    boxes.forEach((_, index) => {
        const { x, y: top } = place[index] ?? { x: 0, y: 0 };
        above[index]?.forEach((line, at) => {
            const y = top - ((above[index]?.length ?? 0) - at) * LABEL - 0.25;
            const from = line.under ? null : nameOf(boxes[line.from]);
            labels.push({ key: `${line.from} ${line.to}`, x, y, figures: figures(line), from, marked: line.marked });
            if (!line.under) middles.set(line, { x, y: y + LABEL / 2 });
        });
        beneath[index]?.forEach((line, at) => {
            labels.push({ key: `${line.from} ${line.to}`, x, y: top + HEIGHT + 0.25 + at * LABEL, figures: figures(line), from: null, marked: line.marked });
        });
    });
    const paths = lines.map((line) => {
        const from = place[line.from] ?? { x: 0, y: 0 };
        const to = place[line.to] ?? { x: 0, y: 0 };
        const start = `M${from.x + WIDTH / 2} ${from.y + HEIGHT}`;
        const end = `${to.x + WIDTH / 2} ${to.y}`;
        const middle = middles.get(line);
        const turn = from.y + HEIGHT + 0.4;
        const d = middle
            ? `${start} V${turn} L${middle.x} ${middle.y} L${end}`
            : line.under
              ? `${start} V${turn} H${to.x + WIDTH / 2} V${to.y}`
              : `${start} V${to.y - 0.4} H${to.x + WIDTH / 2} V${to.y}`;
        return { d, marked: line.marked };
    });
    const columns = boxes.reduce((most, box) => Math.max(most, box.column + 1), 0);
    const bottom = beneath.reduce((most, list, index) => Math.max(most, (place[index]?.y ?? 0) + HEIGHT + list.length * LABEL), 0);
    return { place, labels, paths, width: columns * (WIDTH + APART), height: bottom + 0.5 };
});

const incoming = computed(() => {
    const found = props.drawing.boxes.map(() => [] as string[]);
    for (const line of props.drawing.lines) {
        if (line.counted) found[line.to]?.push(t('graph.calledBy', { name: nameOf(props.drawing.boxes[line.from]), figures: figures(line) }));
    }
    return found;
});

const groupTitle = (box: Box): string => t(box.key === 'callers' ? 'graph.callers' : 'graph.group', { count: count(box.grouped) }, box.grouped);

function groupCalls(box: Box): string {
    if (box.calls === null) return t('graph.unknownCalls');
    if (box.key !== 'callers') return t('graph.groupCalls', { count: count(box.calls) }, box.calls);
    return t('graph.callerCalls', { count: count(box.calls), name: nameOf(props.drawing.boxes[0]) }, box.calls);
}

function label(box: Box, index: number): string {
    if (box.kind === 'top') return [t('graph.outside'), ...outgoing(index)].join(', ');
    if (box.kind === 'group') {
        const owner = box.key === 'callers' ? '' : t('graph.groupOf', { name: box.parent === null ? t('graph.outside') : nameOf(props.drawing.boxes[box.parent]) });
        return [groupTitle(box), owner, groupCalls(box), value(box.total), t(props.full ? 'graph.groupFull' : 'graph.openGroup')].filter(Boolean).join(', ');
    }
    return [
        box.name,
        box.marked ? t(props.measure === 'time' ? 'graph.slowest' : 'graph.mostMemory') : '',
        box.onPath && !box.marked ? t(props.measure === 'time' ? 'graph.onPathSlowest' : 'graph.onPathMemory') : '',
        t('graph.total', { value: value(box.total) }),
        t('graph.self', { value: value(box.self) }),
        box.calls === null ? t('graph.unknownCalls') : callsText(box.calls),
        box.selfCalls === undefined ? '' : itself(box.selfCalls),
        ...(incoming.value[index] ?? []),
    ]
        .filter(Boolean)
        .join(', ');
}

function outgoing(index: number): string[] {
    return props.drawing.lines.filter((line) => line.from === index).map((line) => `${nameOf(props.drawing.boxes[line.to])}: ${figures(line)}`);
}

const active = computed(() => {
    const found = props.drawing.boxes.findIndex((box) => box.key === current.value);
    return found === -1 ? 0 : found;
});
const markedIndex = computed(() => props.drawing.boxes.findIndex((box) => box.marked));

const element = (index: number): HTMLElement | null => frame.value?.querySelector<HTMLElement>(`[data-box="${index}"]`) ?? null;

function show(index: number): void {
    const box = element(index);
    if (!box || !frame.value) return;
    frame.value.scrollLeft = box.offsetLeft - APART * 8;
    frame.value.scrollTop = props.chosen === null && index === 0 ? 0 : box.offsetTop - frame.value.clientHeight / 3;
}

function focus(index: number): void {
    element(index)?.focus();
}

function bring(): void {
    show(markedIndex.value);
    focus(markedIndex.value);
}

onMounted(() => {
    show(props.chosen === null ? 0 : Math.max(0, props.drawing.boxes.findIndex((box) => box.id === props.chosen)));
});

let opening = false;
let seen = props.chosen;
watch(
    () => props.drawing,
    async (now, before) => {
        read.value = '';
        const target = props.chosen ?? seen;
        const moved = props.chosen !== seen;
        seen = props.chosen;
        await nextTick();
        if (moved) {
            const index = Math.max(0, now.boxes.findIndex((box) => box.id === target));
            show(index);
            focus(index);
        } else if (opening) {
            const known = new Set(before.boxes.map((box) => box.key));
            const added = now.boxes.findIndex((box) => !known.has(box.key));
            if (added !== -1) focus(added);
        }
        opening = false;
    },
);

function choose(box: Box): void {
    if (box.kind === 'group') {
        if (props.full) return;
        opening = true;
        emit('open', box.key.replace('group ', ''));
    } else if (box.id !== null && box.id !== props.chosen) emit('choose', box.id);
}

function focused(box: Box, index: number): void {
    current.value = box.key;
    read.value = label(box, index);
}

function neighbour(key: string, index: number): number | undefined {
    const { boxes, lines } = props.drawing;
    const box = boxes[index] as Box;
    const leftmost = (all: number[]): number | undefined => all.sort((a, b) => (boxes[a]?.column ?? 0) - (boxes[b]?.column ?? 0))[0];
    if (key === 'ArrowDown') {
        const children = boxes.flatMap((each, at) => (each.parent === index && each.level > box.level ? [at] : []));
        return leftmost(children) ?? lines.find((line) => line.from === index)?.to;
    }
    if (key === 'ArrowUp') return box.parent ?? lines.find((line) => line.to === index)?.from;
    const level = boxes.flatMap((each, at) => (each.level === box.level ? [at] : [])).sort((a, b) => (boxes[a]?.column ?? 0) - (boxes[b]?.column ?? 0));
    return level[level.indexOf(index) + (key === 'ArrowLeft' ? -1 : 1)];
}

function move(event: KeyboardEvent): void {
    if (!['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    const to = neighbour(event.key, active.value);
    if (to !== undefined) focus(to);
}
</script>

<template>
    <section class="calls panel" :class="{ 'calls--memory': measure === 'memory' }" :aria-label="t('graph.title')">
        <p v-if="markedIndex !== -1" class="calls__bar">
            <button type="button" class="button" @click="bring">{{ t(measure === 'time' ? 'graph.showSlowest' : 'graph.showMemory') }}</button>
            <span class="calls__legend">{{ t('graph.legend') }}</span>
        </p>
        <div ref="frame" class="calls__frame">
            <div class="calls__graph" :style="{ width: `${layout.width}rem`, height: `${layout.height}rem` }" @keydown="move">
                <svg class="calls__lines" :viewBox="`0 0 ${layout.width} ${layout.height}`" :style="{ width: `${layout.width}rem`, height: `${layout.height}rem` }" aria-hidden="true">
                    <path v-for="(line, index) in layout.paths" :key="index" class="calls__line" :class="{ 'calls__line--marked': line.marked }" :d="line.d" />
                </svg>
                <span
                    v-for="each in layout.labels"
                    :key="each.key"
                    class="calls__label"
                    :class="{ 'calls__label--marked': each.marked }"
                    :style="{ left: `${each.x}rem`, top: `${each.y}rem`, width: `${WIDTH}rem` }"
                    :title="each.from === null ? each.figures : `${each.figures} ${t('graph.from')} ${each.from}`"
                    aria-hidden="true"
                >
                    <span class="calls__text">
                        <span class="calls__figures">{{ each.figures }}</span>
                        <template v-if="each.from !== null">
                            <span>{{ t('graph.from') }}</span>
                            <span class="calls__source"><span v-for="(part, at) in segments(each.from).reverse()" :key="at" class="calls__part">{{ part }}</span></span>
                        </template>
                    </span>
                </span>
                <button
                    v-for="(box, index) in drawing.boxes"
                    :key="box.key"
                    type="button"
                    class="calls__box"
                    :class="[`calls__box--${box.kind}`, { 'calls__box--path': box.onPath, 'calls__box--marked': box.marked, 'calls__box--chosen': chosen !== null && box.id === chosen }]"
                    :style="{ left: `${layout.place[index]?.x ?? 0}rem`, top: `${layout.place[index]?.y ?? 0}rem`, width: `${WIDTH}rem`, height: `${HEIGHT}rem` }"
                    :tabindex="index === active ? 0 : -1"
                    :data-box="index"
                    :aria-label="label(box, index)"
                    :aria-current="chosen !== null && box.id === chosen ? 'true' : undefined"
                    :title="box.kind === 'function' ? box.name : undefined"
                    :aria-disabled="box.kind === 'group' && full ? 'true' : undefined"
                    @focus="focused(box, index)"
                    @mouseenter="read = label(box, index)"
                    @click="choose(box)"
                >
                    <template v-if="box.kind === 'group'">
                        <span class="calls__mark"><FolderPlus class="calls__icon" aria-hidden="true" />{{ groupTitle(box) }}</span>
                        <span>{{ groupCalls(box) }}</span>
                        <span>{{ value(box.total) }}</span>
                        <span v-if="full">{{ t('graph.groupFull') }}</span>
                    </template>
                    <span v-else-if="box.kind === 'top'" class="calls__name">{{ t('graph.outside') }}</span>
                    <template v-else>
                        <span class="calls__name">
                            <span><template v-for="(part, at) in segments(keepEnd(box.name, 52))" :key="at"><wbr v-if="at > 0" />{{ part }}</template></span>
                        </span>
                        <span v-if="box.marked" class="calls__mark">
                            <component :is="measure === 'time' ? Flame : MemoryStick" class="calls__icon" aria-hidden="true" />{{
                                t(measure === 'time' ? 'graph.slowest' : 'graph.mostMemory')
                            }}
                        </span>
                        <span>{{ t('graph.total', { value: value(box.total) }) }}</span>
                        <span>{{ t('graph.self', { value: value(box.self) }) }}</span>
                        <span>{{ box.calls === null ? t('graph.unknownCalls') : callsText(box.calls) }}</span>
                        <span v-if="box.selfCalls !== undefined">{{ itself(box.selfCalls) }}</span>
                    </template>
                </button>
            </div>
        </div>
        <p class="calls__read">{{ read || t(chosen === null ? 'graph.hint' : 'graph.hintAround') }}</p>
    </section>
</template>

<style scoped>
.calls__bar {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-12);
    align-items: center;
    margin: 0 0 var(--space-8);
}

.calls__legend,
.calls__read {
    color: var(--muted);
}

.calls__read {
    overflow-x: auto;
    margin-block: var(--space-8) 0;
}

.calls__frame {
    position: relative;
    overflow: auto;
    max-height: 70vh;
    padding: var(--space-4);
}

.calls__graph {
    position: relative;
}

.calls__lines {
    position: absolute;
    inset: 0 auto auto 0;
    fill: none;
}

.calls__line {
    stroke: var(--faint);
    stroke-width: 0.0625;
}

.calls__line--marked {
    stroke: var(--text);
    stroke-width: 0.25;
}

.calls__label {
    position: absolute;
    display: flex;
    justify-content: center;
    height: 1.25rem;
    overflow: hidden;
    color: var(--muted);
    font-size: var(--text-small);
    line-height: 1.25rem;
    white-space: nowrap;
}

.calls__text {
    display: flex;
    gap: var(--space-4);
    min-width: 0;
    padding-inline: var(--space-4);
    background: var(--panel);
}

.calls__figures {
    flex: none;
}

.calls__source {
    display: flex;
    flex-direction: row-reverse;
    flex-wrap: wrap;
    justify-content: flex-end;
    min-width: 0;
    height: 1.25rem;
    overflow: hidden;
}

.calls__part {
    overflow: hidden;
    text-overflow: ellipsis;
}

.calls__label--marked {
    color: var(--text);
    font-weight: 600;
}

.calls__box {
    position: absolute;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    padding: var(--space-2) var(--space-8);
    border: var(--space-1) solid var(--border);
    border-radius: var(--radius);
    background: var(--panel);
    color: var(--text);
    font: inherit;
    font-size: var(--text-small);
    line-height: 1.125rem;
    text-align: left;
    white-space: nowrap;
    cursor: pointer;
}

.calls__box:hover {
    border-color: var(--blue);
}

.calls__box:focus-visible {
    outline: 0.1875rem solid var(--blue);
    outline-offset: 0;
}

.calls__box--path {
    border: var(--space-2) solid var(--text);
}

.calls__box--marked {
    border-width: var(--space-4);
    background: var(--hot);
}

.calls--memory .calls__box--marked {
    background: var(--memory);
}

.calls__box--chosen {
    box-shadow: 0 0 0 var(--space-2) var(--blue);
}

.calls__box[aria-disabled='true'] {
    cursor: default;
}

.calls__box--group,
.calls__box--top {
    border-style: dashed;
    border-color: var(--faint);
    background: var(--ground);
}

.calls__name {
    display: flex;
    flex: none;
    flex-direction: column;
    justify-content: flex-end;
    max-height: 2.25rem;
    overflow: hidden;
    overflow-wrap: anywhere;
    white-space: normal;
    font-weight: 600;
}

.calls__mark {
    display: inline-flex;
    gap: var(--space-4);
    align-items: center;
    font-weight: 600;
}

.calls__icon {
    width: 0.75rem;
    height: 0.75rem;
}
</style>
