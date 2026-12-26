# Interface rules

Vue 3, `<script setup lang="ts">`, Reka UI for interactive widgets, Lucide icons, vue-i18n (English only).

## Layers

| Layer | Holds | May import |
|---|---|---|
| `presentation/` | pages, components, layouts, interface composables | `application/`, `domain/`, `i18n/` |
| `application/` | state and use cases | `infrastructure/`, `domain/`, `i18n/` |
| `infrastructure/` | HTTP, storage; returns domain types | `domain/` |
| `domain/` | types and rules (aggregation, comparison, thresholds) | `domain/` only, no package |

ESLint enforces the directions. Pages are thin: layout, components, composables, no rule of their own. A composable returns at most 10 members.

## Types

`strict`, plus `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`, `noImplicitReturns`, `noFallthroughCasesInSwitch`, `noPropertyAccessFromIndexSignature`. No `any`. A profile goes through a runtime guard before it becomes a domain type.

## Styles

- BEM classes, `<style scoped>`, tokens for every colour, space and font size. Never hardcode one.
- `rem`, `vw` and `vh` only, never `px` or `em`. Spacing on the scale 1, 2, 4, 8, 12, 16, 24, 32, 48, 64 px.
- The accent marks a state or an action, never decoration. Colour never carries a meaning alone.

## Behaviour

- Filters, sort and selected function live in the URL.
- Data tables go through one `DataTable`: one figure per column, numbers right-aligned and tabular, an empty cell stays blank.
- Default order is call order: from the first call to the last, down the call stack from the entry script. It holds for tables, flame graph, call graph and callees. Sorting is one click away and never the default, except in a comparison, which starts with the largest change.
- Every word on screen is a profiling word: function, call, caller, call stack, self time. Never a word from what inspired a design.
- A failed load shows a retry, never an empty page. An empty list says what to do next.
- No hardcoded text; numbers and dates are written in English whatever the browser.
- Everything works with the keyboard, graphs included, and respects reduced motion.

## Before a pull request

Open each changed screen at 390, 1024, 1280 and 1440 px, with a large profile, long names and the empty state.
