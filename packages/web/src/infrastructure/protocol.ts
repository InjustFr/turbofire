import type { CallsPage, FlamePage, LinkSortKey, ComparisonDetail, ComparisonSummary, Detail, DifferenceKey, Difference, Direction, Failure, Only, Overview, Page, Row, SortKey, Summary } from '../domain/model.ts';

import type { CallsWanted, FlameWanted } from './graphs.ts';

export interface LinkOrder {
    page: number;
    sort: LinkSortKey;
    dir: Direction;
}

export interface Methods {
    overview: [{ profile: string; sort: SortKey; dir: Direction; least: number }, Overview];
    table: [{ profile: string; sort: SortKey; dir: Direction; search: string; page: number }, { summary: Summary; table: Page<Row>; slowest: number | null }];
    detail: [{ profile: string; fn: number; callers: LinkOrder; callees: LinkOrder }, Detail];
    calls: [{ profile: string } & CallsWanted, CallsPage];
    flame: [{ profile: string } & FlameWanted, FlamePage];
    compare: [{ before: string; after: string }, ComparisonSummary];
    differences: [{ before: string; after: string; sort: DifferenceKey; dir: Direction; only: Only; page: number }, Page<Difference>];
    difference: [{ before: string; after: string; fn: number; page: number }, ComparisonDetail];
}

export type Method = keyof Methods;

export interface Request {
    id: number;
    method: Method;
    args: unknown;
}

export type Answer = { id: number } & ({ value: unknown } | { failure: Failure });
