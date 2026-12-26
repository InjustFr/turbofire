import type { ComparisonDetail, ComparisonSummary, Detail, DifferenceKey, Difference, Direction, Failure, Only, Overview, Page, Row, SortKey, Summary } from '../domain/model.ts';

export interface Methods {
    overview: [{ profile: string; sort: SortKey; dir: Direction }, Overview];
    table: [{ profile: string; sort: SortKey; dir: Direction; search: string; page: number }, { summary: Summary; table: Page<Row> }];
    detail: [{ profile: string; fn: number; callers: number; callees: number }, Detail];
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
