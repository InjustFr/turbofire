<script setup lang="ts">
import { Flame, MemoryStick } from '@lucide/vue';
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import type { Box, CallDrawing, Line, Measure, More } from '../../domain/model.ts';
import { segments, shortName } from '../../domain/format.ts';
import { useFormat } from '../useFormat.ts';

const WIDTH = 15;
const APART = 1;
const BETWEEN = 1.5;
const LABEL = 1.25;
const ROW = 1.125;
const PADDING = 0.75;
const MORE_WIDTH = 9;
const MORE_HEIGHT = 1.25;
const LETTERS = 27;

const props = defineProps<{ drawing: CallDrawing; chosen: number | null; measure: Measure; total: number; sampled: boolean; full: boolean }>();
const emit = defineEmits<{ choose: [id: number]; open: [key: string] }>();
const { t } = useI18n();
const { count, figure, share } = useFormat();

const frame = ref<HTMLElement>();
const current = ref('');
const focusedKey = ref('');
const hovered = ref('');

const spoken = (amount: number): string => {
    const text = figure(amount, props.measure);
    return props.sampled ? t('graph.estimated', { value: text }) : text;
};
const written = (amount: number): string => {
    const text = figure(amount, props.measure);
    return props.sampled ? t('graph.approx', { value: text }) : text;
};
const callsText = (calls: number | null): string => (calls === null ? '' : t('graph.calls', { count: count(calls) }, calls));
const figures = (line: Line, value = spoken): string => [callsText(line.calls), value(line.value)].filter(Boolean).join(' · ');
const nameOf = (box: Box | undefined): string => (box?.kind === 'function' ? box.name : t('graph.outside'));
const itself = (calls: number | null): string => (calls === null ? t('graph.recursive') : t('graph.itself', { count: count(calls) }, calls));
const othersText = (others: number): string => (others === 0 ? '' : t('graph.others', { count: count(others) }, others));
const foldText = (box: Box): string => t('graph.folded', { count: count(box.folded.length) }, box.folded.length);

function nameLines(name: string): string[] {
    const short = shortName(name);
    if (short.length <= LETTERS) return [short];
    const parts = segments(short);
    let first = '';
    while (parts.length > 1 && first.length + (parts[0] as string).length <= LETTERS) first += parts.shift() as string;
    first ||= short.slice(0, LETTERS);
    if (short.length <= 2 * LETTERS && short.length - first.length > LETTERS) first = short.slice(0, short.length - LETTERS);
    const rest = short.slice(first.length);
    return [first, rest.length <= LETTERS ? rest : `…${rest.slice(1 - LETTERS)}`];
}

function content(box: Box) {
    if (box.kind !== 'function') return { name: [box.kind === 'fold' ? foldText(box) : t('graph.outside')], rows: [] as string[], mark: false };
    const calls = box.calls === null ? t('graph.unknownCalls') : callsText(box.calls);
    const rows = [
        `${t('graph.total', { value: written(box.total) })} · ${t('graph.self', { value: written(box.self) })}`,
        `${t('graph.share', { share: share(box.total / props.total) })} · ${calls}`,
        box.selfCalls === undefined ? '' : itself(box.selfCalls),
        othersText(box.others),
    ].filter(Boolean);
    return { name: nameLines(box.name), rows, mark: box.marked };
}

interface Node {
    key: string;
    at: number;
    side: 'box' | 'above' | 'below' | 'top';
    more: More | null;
    level: number;
    x: number;
    y: number;
    width: number;
    height: number;
}

type Place = { x: number; y: number; height: number; bottom: number };

function gutter(place: Place[], line: Line): string {
    const from = place[line.from] as Place;
    const to = place[line.to] as Place;
    const over = Math.max(APART / 8, to.y - LABEL - 0.25);
    return `M${from.x + WIDTH / 2} ${from.y + from.height} V${from.bottom + 0.375} H${to.x - APART / 2} V${over} H${to.x + WIDTH / 2} V${to.y}`;
}

const layout = computed(() => {
    const { boxes, lines, top } = props.drawing;
    const contents = boxes.map(content);
    const heights = contents.map(({ name, rows, mark }) => PADDING + ROW * (name.length + rows.length + Number(mark)));
    const levels = boxes.reduce((most, box) => Math.max(most, box.level + 1), 0);
    const tallest = new Array<number>(levels).fill(0);
    boxes.forEach((box, index) => (tallest[box.level] = Math.max(tallest[box.level] ?? 0, heights[index] ?? 0)));
    const upper = new Array<number>(levels).fill(0);
    const lower = new Array<number>(levels).fill(0);
    const across = (line: Line): boolean => !line.under && (props.chosen === null || line.to !== 0);
    for (const line of lines) {
        if (line.under || across(line)) upper[(boxes[line.to] as Box).level] = LABEL;
        else lower[(boxes[line.from] as Box).level] = LABEL;
    }
    for (const line of props.drawing.others) upper[(boxes[line.to] as Box).level] = LABEL;
    const tops: number[] = [];
    let y = boxes.some((box) => box.above) ? MORE_HEIGHT / 2 : 0;
    for (let level = 0; level < levels; level++) {
        y += (level === 0 ? 0 : BETWEEN + (lower[level - 1] ?? 0)) + (upper[level] ?? 0);
        tops.push(y);
        y += tallest[level] ?? 0;
    }
    const left = (column: number): number => APART + column * (WIDTH + APART);
    const place = boxes.map((box, index) => ({ x: left(box.column), y: tops[box.level] ?? 0, height: heights[index] ?? 0, bottom: (tops[box.level] ?? 0) + (tallest[box.level] ?? 0) }));

    const nodes: Node[] = [];
    const button = (at: number, side: 'above' | 'below', more: More): Node => {
        const { x, y, height } = place[at] as (typeof place)[number];
        const edge = side === 'above' ? y : y + height;
        return { key: `more ${more.key}`, at, side, more, level: (boxes[at] as Box).level, x: x + (WIDTH - MORE_WIDTH) / 2, y: edge - MORE_HEIGHT / 2, width: MORE_WIDTH, height: MORE_HEIGHT };
    };
    boxes.forEach((box, at) => {
        const { x, y, height } = place[at] as (typeof place)[number];
        if (box.above) nodes.push(button(at, 'above', box.above));
        nodes.push({ key: box.key, at, side: 'box', more: null, level: box.level, x, y, width: WIDTH, height });
        if (box.below) nodes.push(button(at, 'below', box.below));
    });
    let columns = boxes.reduce((most, box) => Math.max(most, box.column + 1), 0);
    if (top) {
        const at = boxes.reduce((most, box) => (box.level === 0 ? Math.max(most, box.column + 1) : most), 0);
        nodes.push({ key: 'more top', at: -1, side: 'top', more: top, level: 0, x: left(at), y: tops[0] ?? 0, width: MORE_WIDTH, height: MORE_HEIGHT });
        columns = Math.max(columns, at + 1);
    }

    const labels = lines.flatMap((line) => {
        if (across(line)) return [];
        const at = place[line.under ? line.to : line.from] as (typeof place)[number];
        return [{ key: `${line.from} ${line.to}`, x: at.x, y: line.under ? at.y - LABEL : at.y + at.height, text: figures(line, written), marked: line.marked }];
    });
    const structure = lines.map((line) => {
        const from = place[line.from] as (typeof place)[number];
        const to = place[line.to] as (typeof place)[number];
        if (across(line)) return { d: gutter(place, line), marked: line.marked };
        const start = `M${from.x + WIDTH / 2} ${from.y + from.height}`;
        return { d: `${start} V${from.bottom + 0.75} H${to.x + WIDTH / 2} V${to.y}`, marked: line.marked };
    });
    const height = boxes.reduce((most, box, index) => Math.max(most, (place[index]?.bottom ?? 0) + (lower[box.level] ?? 0)), MORE_HEIGHT) + MORE_HEIGHT / 2;
    return { contents, place, nodes, labels, structure, width: columns * (WIDTH + APART) + APART, height };
});

const shownKey = computed(() => hovered.value || focusedKey.value);
const reached = computed(() => layout.value.nodes.find((node) => node.key === shownKey.value));
const others = computed(() => {
    const node = reached.value;
    if (node?.side !== 'box') return [];
    return props.drawing.others.filter((line) => line.to === node.at).map((line) => gutter(layout.value.place, line));
});

const incoming = computed(() => {
    const found = props.drawing.boxes.map(() => [] as string[]);
    const drawn = props.drawing.boxes.map(() => 0);
    const { boxes, lines } = props.drawing;
    const calledBy = (line: Line): void => {
        if (boxes[line.from]?.kind !== 'fold') found[line.to]?.push(t('graph.calledBy', { name: nameOf(boxes[line.from]), figures: figures(line) }));
    };
    lines.forEach(calledBy);
    for (const line of props.drawing.others) {
        calledBy(line);
        drawn[line.to] = (drawn[line.to] ?? 0) + 1;
    }
    boxes.forEach((box, index) => {
        const hidden = box.others - (drawn[index] ?? 0) - lines.filter((line) => line.to === index && !line.under).length;
        if (hidden > 0) found[index]?.push(t('graph.notDrawn', { count: count(hidden) }, hidden));
    });
    return found;
});

const moreText = (more: More): string => {
    const text = t(more.key === 'callers' ? 'graph.moreCallers' : 'graph.more', { count: count(more.count) }, more.count);
    return props.full ? t('graph.moreFull', { text }) : text;
};

function moreLabel({ at, more }: Node): string {
    const { key, count: hidden, calls, value } = more as More;
    const owner = at === -1 ? t('graph.outside') : nameOf(props.drawing.boxes[at]);
    const made =
        calls === null
            ? t('graph.unknownCalls')
            : key === 'callers'
              ? t('graph.callerCalls', { count: count(calls), name: owner }, calls)
              : t('graph.groupCalls', { count: count(calls) }, calls);
    return [
        t(key === 'callers' ? 'graph.callers' : 'graph.group', { count: count(hidden) }, hidden),
        key === 'callers' ? '' : t('graph.groupOf', { name: owner }),
        made,
        spoken(value),
        t(props.full ? 'graph.groupFull' : 'graph.openGroup'),
    ]
        .filter(Boolean)
        .join(', ');
}

function label(node: Node): string {
    if (node.side !== 'box') return moreLabel(node);
    const box = props.drawing.boxes[node.at] as Box;
    if (box.kind === 'top') return [t('graph.outside'), ...outgoing(node.at)].join(', ');
    if (box.kind === 'fold') return [foldText(box), t('graph.unfold')].join(', ');
    return [
        box.name,
        box.marked ? t(props.measure === 'time' ? 'graph.slowest' : 'graph.mostMemory') : '',
        box.onPath && !box.marked ? t(props.measure === 'time' ? 'graph.onPathSlowest' : 'graph.onPathMemory') : '',
        t('graph.total', { value: spoken(box.total) }),
        t('graph.self', { value: spoken(box.self) }),
        t('graph.share', { share: share(box.total / props.total) }),
        box.calls === null ? t('graph.unknownCalls') : callsText(box.calls),
        box.selfCalls === undefined ? '' : itself(box.selfCalls),
        othersText(box.others),
        ...(incoming.value[node.at] ?? []),
    ]
        .filter(Boolean)
        .join(', ');
}

function outgoing(index: number): string[] {
    return props.drawing.lines.filter((line) => line.from === index).map((line) => `${nameOf(props.drawing.boxes[line.to])}: ${figures(line)}`);
}

const active = computed(() => {
    const found = layout.value.nodes.findIndex((node) => node.key === current.value);
    return found === -1 ? 0 : found;
});
const nodeWhere = (wanted: (box: Box) => boolean): number => layout.value.nodes.findIndex((node) => node.side === 'box' && wanted(props.drawing.boxes[node.at] as Box));
const markedIndex = computed(() => nodeWhere((box) => box.marked));

const element = (index: number): HTMLElement | null => frame.value?.querySelector<HTMLElement>(`[data-box="${index}"]`) ?? null;

function show(index: number): void {
    const box = element(index);
    if (!box || !frame.value) return;
    frame.value.scrollLeft = box.offsetLeft - APART * 8;
    frame.value.scrollTop = box.offsetTop - frame.value.clientHeight / 3;
}

function reveal(): void {
    const view = frame.value;
    if (!view) return;
    view.scrollLeft = 0;
    view.scrollTop = 0;
    const box = element(markedIndex.value);
    if (!box) return;
    if (box.offsetLeft + box.offsetWidth > view.clientWidth) view.scrollLeft = box.offsetLeft - (view.clientWidth - box.offsetWidth) / 2;
    if (box.offsetTop + box.offsetHeight > view.clientHeight) view.scrollTop = box.offsetTop + box.offsetHeight + APART * 16 - view.clientHeight;
}

function focus(index: number): void {
    element(index)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    element(index)?.focus();
}

function bring(): void {
    show(markedIndex.value);
    focus(markedIndex.value);
}

onMounted(() => {
    if (props.chosen === null) reveal();
    else show(nodeWhere((box) => box.id === props.chosen));
});

let opening = '';
let seen = props.chosen;
let measured = props.measure;
watch(
    () => props.drawing,
    async (_, before) => {
        hovered.value = '';
        focusedKey.value = '';
        const target = props.chosen ?? seen;
        const moved = props.chosen !== seen;
        const remeasured = props.measure !== measured;
        seen = props.chosen;
        measured = props.measure;
        await nextTick();
        if (moved) {
            const index = Math.max(0, nodeWhere((box) => box.id === target));
            show(index);
            focus(index);
        } else if (opening.startsWith('fold ')) {
            focus(nodeWhere((box) => box.key === opening.slice(5)));
        } else if (opening) {
            const known = new Set(before.boxes.flatMap((box) => [box.key, ...box.folded.map(String)]));
            const added = nodeWhere((box) => box.kind !== 'fold' && !known.has(box.key));
            if (added !== -1) focus(added);
        } else if (remeasured && props.chosen === null) reveal();
        opening = '';
    },
);

function choose(node: Node): void {
    const box = props.drawing.boxes[node.at];
    if (node.more) {
        if (props.full) return;
        opening = node.more.key;
        emit('open', node.more.key);
    } else if (box?.kind === 'fold') {
        opening = box.key;
        emit('open', box.key);
    } else if (box && box.id !== null && box.id !== props.chosen) emit('choose', box.id);
}

function focused(node: Node): void {
    current.value = node.key;
    focusedKey.value = node.key;
}

function neighbour(key: string, index: number): number {
    const { boxes, lines } = props.drawing;
    const { nodes } = layout.value;
    const node = nodes[index] as Node;
    const boxNode = (at: number | null | undefined): number => nodes.findIndex((each) => each.side === 'box' && each.at === at);
    const sideNode = (side: Node['side']): number => nodes.findIndex((each) => each.side === side && each.at === node.at);
    if (key === 'ArrowLeft' || key === 'ArrowRight') {
        const row = nodes.flatMap((each, at) => (each.level === node.level ? [at] : [])).sort((a, b) => (nodes[a]?.x ?? 0) - (nodes[b]?.x ?? 0) || a - b);
        return row[row.indexOf(index) + (key === 'ArrowLeft' ? -1 : 1)] ?? -1;
    }
    if (node.side === 'top') return -1;
    const box = boxes[node.at] as Box;
    const child = nodes.findIndex((each) => each.side === 'box' && boxes[each.at]?.parent === node.at && each.level > box.level);
    const caller = boxNode(lines.find((line) => line.to === node.at)?.from);
    if (key === 'ArrowDown') {
        if (node.side === 'above') return boxNode(node.at);
        if (node.side === 'below') return child;
        if (child !== -1) return child;
        return sideNode('below') !== -1 ? sideNode('below') : boxNode(lines.find((line) => line.from === node.at)?.to);
    }
    if (node.side === 'below') return boxNode(node.at);
    if (node.side === 'above') return caller;
    if (box.parent !== null) return boxNode(box.parent);
    return caller !== -1 ? caller : sideNode('above');
}

function move(event: KeyboardEvent): void {
    if (!['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    const to = neighbour(event.key, active.value);
    if (to !== -1) focus(to);
}
</script>

<template>
    <section class="calls panel" :class="{ 'calls--memory': measure === 'memory' }" :aria-label="t('graph.title')">
        <p v-if="markedIndex !== -1" class="calls__bar">
            <button type="button" class="button" @click="bring">{{ t(measure === 'time' ? 'graph.showSlowest' : 'graph.showMemory') }}</button>
            <span class="calls__legend">{{ t('graph.legend') }}</span>
        </p>
        <p v-if="sampled" class="calls__legend">{{ t('graph.approxNote') }}</p>
        <div ref="frame" class="calls__frame">
            <div class="calls__graph" :style="{ width: `${layout.width}rem`, height: `${layout.height}rem` }" @keydown="move">
                <svg class="calls__lines" :viewBox="`0 0 ${layout.width} ${layout.height}`" :style="{ width: `${layout.width}rem`, height: `${layout.height}rem` }" aria-hidden="true">
                    <path v-for="(line, index) in layout.structure" :key="index" class="calls__line" :class="{ 'calls__line--marked': line.marked }" :d="line.d" />
                    <path v-for="(line, index) in others" :key="`other ${index}`" class="calls__line calls__line--other" :d="line" />
                </svg>
                <span
                    v-for="each in layout.labels"
                    :key="each.key"
                    class="calls__label"
                    :class="{ 'calls__label--marked': each.marked }"
                    :style="{ left: `${each.x}rem`, top: `${each.y}rem`, width: `${WIDTH}rem` }"
                    :title="each.text"
                    aria-hidden="true"
                >
                    <span class="calls__text">{{ each.text }}</span>
                </span>
                <button
                    v-for="(node, index) in layout.nodes"
                    :key="node.key"
                    type="button"
                    :class="
                        node.more
                            ? 'calls__more'
                            : [
                                  'calls__box',
                                  `calls__box--${drawing.boxes[node.at]?.kind}`,
                                  {
                                      'calls__box--path': drawing.boxes[node.at]?.onPath,
                                      'calls__box--marked': drawing.boxes[node.at]?.marked,
                                      'calls__box--chosen': chosen !== null && drawing.boxes[node.at]?.id === chosen,
                                  },
                              ]
                    "
                    :style="{ left: `${node.x}rem`, top: `${node.y}rem`, width: `${node.width}rem`, height: `${node.height}rem` }"
                    :tabindex="index === active ? 0 : -1"
                    :data-box="index"
                    :aria-label="label(node)"
                    :aria-current="!node.more && chosen !== null && drawing.boxes[node.at]?.id === chosen ? 'true' : undefined"
                    :title="node.more ? label(node) : drawing.boxes[node.at]?.name || undefined"
                    :aria-disabled="node.more && full ? 'true' : undefined"
                    @focus="focused(node)"
                    @blur="focusedKey = ''"
                    @mouseenter="hovered = node.key"
                    @mouseleave="hovered = ''"
                    @click="choose(node)"
                >
                    <template v-if="node.more">{{ moreText(node.more) }}</template>
                    <template v-else>
                        <span v-for="(part, at) in layout.contents[node.at]?.name" :key="at" class="calls__name">{{ part }}</span>
                        <span v-if="layout.contents[node.at]?.mark" class="calls__mark">
                            <component :is="measure === 'time' ? Flame : MemoryStick" class="calls__icon" aria-hidden="true" />{{
                                t(measure === 'time' ? 'graph.slowest' : 'graph.mostMemory')
                            }}
                        </span>
                        <span v-for="(row, at) in layout.contents[node.at]?.rows" :key="`row ${at}`" class="calls__row">{{ row }}</span>
                    </template>
                </button>
            </div>
        </div>
        <p class="calls__read">{{ reached ? label(reached) : t(chosen === null ? 'graph.hint' : 'graph.hintAround') }}</p>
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

.calls__line--other {
    stroke: var(--blue);
    stroke-width: 0.125;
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
    overflow: hidden;
    padding-inline: var(--space-4);
    background: var(--panel);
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

.calls__box--fold,
.calls__box--top {
    justify-content: center;
    border-style: dashed;
    background: var(--ground);
}

.calls__name,
.calls__row {
    flex: none;
    overflow: hidden;
    text-overflow: ellipsis;
}

.calls__name {
    font-weight: 600;
}

.calls__more {
    position: absolute;
    z-index: 1;
    overflow: hidden;
    padding: 0 var(--space-4);
    border: var(--space-1) solid var(--faint);
    border-radius: var(--radius);
    background: var(--ground);
    color: var(--text);
    font: inherit;
    font-size: var(--text-small);
    white-space: nowrap;
    cursor: pointer;
}

.calls__more:hover {
    border-color: var(--blue);
}

.calls__more[aria-disabled='true'] {
    cursor: default;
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
