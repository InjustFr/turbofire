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
                            <ArrowUpDown v-else class="table__icon table__icon--idle" aria-hidden="true" />
                        </button>
                        <template v-else>{{ column.label }}</template>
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
                        <slot name="cell" :row="row" :column="column" />
                    </td>
                </tr>
            </tbody>
        </table>
    </div>
</template>

<style scoped>
.table {
    overflow-x: auto;
    max-width: 100%;
}

.table__grid {
    width: 100%;
    border-collapse: collapse;
    font-size: var(--text-base);
}

.table__head {
    padding: var(--space-8) var(--space-12);
    border-bottom: 0.1875rem solid var(--navy);
    color: var(--muted);
    font-size: var(--text-small);
    font-weight: 600;
    text-align: left;
    white-space: nowrap;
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

.table__sort--on {
    color: var(--navy);
    font-weight: 800;
}

.table__icon {
    width: 1rem;
    height: 1rem;
}

.table__icon--idle {
    opacity: 0.5;
}

.table__cell {
    padding: var(--space-8) var(--space-12);
    border-bottom: 0.0625rem solid var(--rule);
    vertical-align: top;
}

.table__cell--number {
    white-space: nowrap;
}

.table__cell--name {
    min-width: 11rem;
}

.table__row--hot .table__cell:first-child {
    box-shadow: inset 0.5rem 0 var(--red);
    padding-left: var(--space-24);
}

@media (width < 48rem) {
    .table__head,
    .table__cell {
        padding-inline: var(--space-8);
    }

    .table__cell--name {
        min-width: 9rem;
    }

    .table__row--hot .table__cell:first-child {
        padding-left: var(--space-16);
    }
}
</style>
