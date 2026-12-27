<script setup lang="ts" generic="Row">
import { ArrowDown, ArrowUp, ArrowUpDown } from '@lucide/vue';
import type { Direction } from '../../domain/model.ts';
import type { Column } from '../columns.ts';

defineProps<{
    label: string;
    columns: Column[];
    rows: Row[];
    rowKey: (row: Row) => string | number;
    sort?: string | undefined;
    direction?: Direction | undefined;
    hot?: ((row: Row) => boolean) | undefined;
}>();
const emit = defineEmits<{ sort: [key: string] }>();
defineSlots<{ cell: (props: { row: Row; column: Column }) => unknown }>();
</script>

<template>
    <div class="table" role="region" :aria-label="label" tabindex="0">
        <table class="table__grid">
            <caption class="visually-hidden">{{ label }}</caption>
            <thead>
                <tr>
                    <th
                        v-for="column in columns"
                        :key="column.key"
                        scope="col"
                        class="table__head"
                        :class="{ 'table__head--number': column.numeric }"
                        :data-column="column.key"
                        :title="column.hint"
                        :aria-sort="sort === column.key ? (direction === 'asc' ? 'ascending' : 'descending') : undefined"
                    >
                        <button
                            v-if="column.sortable"
                            type="button"
                            class="table__sort"
                            :class="{ 'table__sort--on': sort === column.key }"
                            @click="emit('sort', column.key)"
                        >
                            {{ column.label }}
                            <ArrowUp v-if="sort === column.key && direction === 'asc'" class="table__icon" aria-hidden="true" />
                            <ArrowDown v-else-if="sort === column.key" class="table__icon" aria-hidden="true" />
                            <ArrowUpDown v-else class="table__icon" aria-hidden="true" />
                        </button>
                        <template v-else>{{ column.label }}</template>
                        <span v-if="column.hint" class="visually-hidden">{{ column.hint }}</span>
                    </th>
                </tr>
            </thead>
            <tbody>
                <tr v-for="row in rows" :key="rowKey(row)" class="table__row" :class="{ 'table__row--hot': hot?.(row) }">
                    <td
                        v-for="column in columns"
                        :key="column.key"
                        class="table__cell"
                        :class="[`table__cell--${column.key}`, { 'table__cell--number': column.numeric }]"
                        :data-column="column.key"
                    >
                        <div :class="`table__box table__box--${column.key}`">
                            <slot name="cell" :row="row" :column="column" />
                        </div>
                    </td>
                </tr>
            </tbody>
        </table>
    </div>
</template>

<style scoped>
.table {
    position: relative;
    overflow-x: auto;
    max-width: 100%;
}

.table__grid {
    width: 100%;
    border-collapse: collapse;
}

.table__head {
    padding: var(--space-8);
    border-bottom: var(--space-1) solid var(--border);
    color: var(--faint);
    font-weight: 500;
    text-align: left;
}

.table__head--number,
.table__cell--number {
    text-align: right;
}

.table__sort {
    display: inline-flex;
    gap: var(--space-4);
    align-items: center;
    padding: var(--space-4) 0;
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    cursor: pointer;
}

.table__sort:hover {
    color: var(--blue);
}

.table__sort--on {
    color: var(--text);
    font-weight: 600;
}

.table__icon {
    width: 0.875rem;
    height: 0.875rem;
}

.table__cell {
    padding: var(--space-4) var(--space-8);
    border-bottom: var(--space-1) solid var(--line);
    vertical-align: middle;
    height: 2.75rem;
}

.table__row:hover {
    background: var(--blue-soft);
}

.table__cell--number {
    white-space: nowrap;
}

.table__cell--name {
    min-width: 11rem;
}

.table__box--name,
.table__box--caller {
    overflow-x: auto;
    margin: calc(-1 * var(--space-4));
    padding: var(--space-4);
}

.table__box--name {
    max-width: min(24rem, 26vw);
}

.table__box--caller {
    max-width: min(14rem, 16vw);
}

.table__row--hot {
    background: var(--hot-soft);
}

.table__row--hot .table__cell--selfTime {
    color: var(--hot-text);
    font-weight: 600;
}

@media (width < 48rem) {
    .table__head,
    .table__cell {
        padding-inline: var(--space-4);
    }

    .table__cell--name {
        min-width: 7rem;
    }

    .table__box--name {
        max-width: 40vw;
    }

    .table__box--caller {
        min-width: 7rem;
        max-width: 30vw;
    }
}
</style>
