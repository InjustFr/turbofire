import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const bin = join(import.meta.dirname, '../../../node_modules/.bin/turbofire');
const folder = mkdtempSync(join(tmpdir(), 'turbofire-journey-'));
const profiles = join(folder, 'profiles');

const graphed = `<?php
function cheap(): void {}
function load(): string { return str_repeat('x', 100000); }
function spin(): int { $n = 0; for ($i = 0; $i < 2000000; $i++) { $n += $i; } return $n; }
function work(): string { cheap(); spin(); return load(); }
work();
`;

function record(source: string, name: string): string {
    const path = join(folder, name);
    writeFileSync(path, source);
    writeFileSync(join(folder, 'php.ini'), `turbofire.output_dir=${profiles}\n`);
    const { stderr } = spawnSync(bin, ['run', path], { encoding: 'utf8', env: { ...process.env, PHPRC: folder, PHP_INI_SCAN_DIR: '' } });
    const found = /^turbofire: profile: (.+)$/m.exec(stderr)?.[1];
    if (found === undefined) throw new Error(stderr);
    return found;
}

function deep(levels: number, deepest = 1): string {
    const each = Array.from({ length: levels }, (_, level) => level);
    return JSON.stringify({
        format: 'turbofire/1',
        runtime: 'php',
        runtimeVersion: '8.5.0',
        mode: 'trace',
        createdAt: 1,
        label: 'deep.php',
        time: levels - 1 + deepest,
        peakMemory: 0,
        droppedCalls: 0,
        outside: [0, 0, 0],
        functions: each.map((level) => [`level${level}`, '/deep.php', level + 1]),
        nodes: each.map((level) => [level - 1, level, 1, level === levels - 1 ? deepest : 1, 0, 0]),
    });
}

const rarely = JSON.stringify({
    format: 'turbofire/1',
    runtime: 'php',
    runtimeVersion: '8.5.0',
    mode: 'trace',
    createdAt: 1,
    label: 'rarely.php',
    time: 103,
    peakMemory: 0,
    droppedCalls: 0,
    outside: [0, 0, 0],
    functions: [['rarely.php', '/rarely.php', 1], ['big', '/rarely.php', 2], ['leaf', '/rarely.php', 3]],
    nodes: [
        [-1, 0, 1, 1, 0, 0],
        [0, 1, 1, 1, 0, 0],
        [1, 2, 1, 100, 0, 0],
        [-1, 2, 1, 1, 0, 0],
    ],
});

const namespaced = 'App\\Infrastructure\\Persistence\\';
const longNames = JSON.stringify({
    format: 'turbofire/1',
    runtime: 'php',
    runtimeVersion: '8.5.0',
    mode: 'trace',
    createdAt: 1,
    label: 'long.php',
    time: 2,
    peakMemory: 0,
    droppedCalls: 0,
    outside: [0, 0, 0],
    functions: [
        [`${namespaced}OrderRepository::findAllMatchingCriteriaWithTranslations`, '/long.php', 1],
        [`${namespaced}Layer::handleTheRequestThroughMiddlewarePipelineNumberOne`, '/long.php', 2],
    ],
    nodes: [
        [-1, 0, 1, 1, 0, 0],
        [0, 1, 1, 1, 0, 0],
    ],
});

const longClass = 'App\\Billing\\InternationalSubscriptionRenewalInvoiceGenerator';
const sampled = (functions: string[], nodes: [number, number, number][]) =>
    JSON.stringify({
        format: 'turbofire/1',
        runtime: 'php',
        runtimeVersion: '8.5.0',
        mode: 'sample',
        createdAt: 1,
        label: 'sampled.php',
        timeInterval: 1000,
        memoryInterval: null,
        counts: false,
        time: nodes.reduce((total, node) => total + node[2], 0),
        idle: null,
        droppedSamples: functions.length === 0 ? 0 : 3,
        outside: [0, null],
        functions: functions.map((name) => [name, '/sampled.php', 1, null]),
        nodes: nodes.map((node) => [...node, null]),
    });

const orders = (createdAt: number, rules: number) =>
    JSON.stringify({
        format: 'turbofire/1',
        runtime: 'php',
        runtimeVersion: '8.5.0',
        mode: 'trace',
        createdAt,
        label: 'orders.php',
        time: 5_000_000 + rules * 400_000,
        peakMemory: 0,
        droppedCalls: 0,
        outside: [0, 0, 0],
        functions: [['orders.php', '/orders.php', 1], ['show', '/orders.php', 4], ['priceFor', '/orders.php', 3], ['matches', '/orders.php', 2]],
        nodes: [
            [-1, 0, 1, 100_000, 0, 0],
            [0, 1, 1, 900_000, 0, 0],
            [1, 2, 400, 4_000_000, 0, 0],
            [2, 3, rules * 400, rules * 400_000, 0, 0],
        ],
    });

let server: ChildProcess;
let address = '';
let before = '';
let after = '';
let graphs = '';
let outside: string[] = [];
let errors: string[] = [];

test.beforeAll(async () => {
    mkdirSync(profiles);
    before = join(profiles, 'orders-before.json');
    after = join(profiles, 'orders-after.json');
    writeFileSync(before, orders(Date.UTC(2025, 2, 15, 12), 100));
    writeFileSync(after, orders(Date.UTC(2025, 3, 15, 12), 50));
    graphs = basename(record(graphed, 'graphs.php'));
    writeFileSync(join(profiles, 'slow-deep.json'), deep(30, 1000));
    writeFileSync(join(profiles, 'broken.json'), '{"format":"turbofire/1","runtime":"php","mode":"trace",');
    writeFileSync(join(profiles, 'deep.json'), deep(20));
    writeFileSync(join(profiles, 'long.json'), longNames);
    writeFileSync(join(profiles, 'rarely.json'), rarely);
    writeFileSync(join(profiles, 'sampled.json'), sampled(['include /sampled.php', `${longClass}::run`, `${longClass}::format`], [[-1, 0, 1], [0, 1, 10], [1, 2, 900]]));
    writeFileSync(join(profiles, 'sampled-empty.json'), sampled([], []));
    const possible = [`${longClass}::computePrimesBelowTheGivenLimitForTheInvoice`, 3];
    const inlined = JSON.parse(sampled(['include /sampled.php', `${longClass}::run`, `${longClass}::format`], [[-1, 0, 1], [0, 1, 900], [1, 2, 10]])) as object;
    writeFileSync(join(profiles, 'inlined.json'), JSON.stringify({ ...inlined, runtime: 'node', lines: [[1, 10, [[3, 6, true, possible], [7, 4, false, null]]], [2, 4, [[7, 4, false, null]]]] }));
    server = spawn(bin, ['open', before]);
    address = await new Promise((done, failed) => {
        let output = '';
        server.stdout?.on('data', (data: Buffer) => {
            output += data.toString();
            const url = /open (http:\S+)/.exec(output)?.[1];
            if (url !== undefined) done(url);
        });
        server.on('close', () => {
            failed(new Error(output));
        });
    });
});

test.afterAll(() => {
    server.kill('SIGINT');
    rmSync(folder, { recursive: true, force: true });
});

test.beforeEach(({ page }) => {
    outside = [];
    errors = [];
    const origin = new URL(address).origin;
    page.context().on('request', (request) => {
        if (!request.url().startsWith(origin) && !request.url().startsWith('data:')) outside.push(request.url());
    });
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => {
        if (message.type() === 'error' && !message.text().includes('422') && !message.text().includes('403')) errors.push(message.text());
    });
});

test.afterEach(() => {
    expect(outside).toEqual([]);
    expect(errors).toEqual([]);
});

const headline = (page: Page) => page.getByRole('heading', { level: 1 });
const say = (page: Page) => page.locator('.say');
const firstRow = (page: Page) => page.locator('tbody tr').first();
const names = (page: Page) => page.locator('tbody td[data-column="name"] a');
const figure = (page: Page) => page.getByLabel('Main figures').getByRole('link', { name: 'matches' });
const block = (page: Page, name: string) => page.getByRole('region', { name: 'Flame graph' }).getByRole('button', { name: new RegExp(`^${name}:`) });

async function compared(page: Page): Promise<void> {
    await expect(page.locator('.verdict')).toContainText(/Faster by .+Largest change: matches/);
    await expect(page.getByRole('row', { name: /^Calls/ })).toContainText('-20,000');
    await expect(page.getByText('Neither profile dropped calls, so call count differences are exact.')).toBeVisible();
}

test('from the overview to the guilty function and a comparison', async ({ page }) => {
    await page.goto(address);
    await expect(headline(page)).toContainText('orders.php');
    await expect(say(page)).toContainText('matches takes');
    await expect(say(page)).toContainText('40,000');
    await expect(say(page)).toContainText('priceFor makes all of those calls.');
    await expect(names(page)).toHaveText(['orders.php', 'show', 'priceFor', 'matches']);

    await figure(page).click();
    await expect(headline(page)).toHaveText('matches');
    await expect(page.locator('code')).toContainText('orders.php:2');
    await expect(page.locator('.detail__stack li')).toHaveText(['orders.php', 'show', 'priceFor', 'matches']);
    await page.goBack();

    await block(page, 'matches').click();
    await expect(headline(page)).toHaveText('matches');
    await page.goBack();

    await page.getByRole('button', { name: 'Calls', exact: true }).click();
    await expect(page.getByRole('columnheader', { name: 'Calls' })).toHaveAttribute('aria-sort', 'descending');
    await expect(firstRow(page)).toContainText('40,000');
    await page.reload();
    await expect(page.getByRole('columnheader', { name: 'Calls' })).toHaveAttribute('aria-sort', 'descending');
    await page.getByRole('button', { name: 'Call order' }).click();
    await expect(page.getByRole('button', { name: 'Call order' })).toHaveAttribute('aria-pressed', 'true');
    await expect(names(page).first()).toHaveText('orders.php');

    await names(page).last().click();
    const callers = page.locator('.detail__callers');
    await expect(callers).toContainText('priceFor');
    await expect(callers).toContainText('40,000');

    await page.getByRole('link', { name: 'Compare' }).click();
    await page.getByLabel('Before').selectOption(basename(before));
    await page.getByLabel('After').selectOption(basename(after));
    await compared(page);
});

async function press(page: Page, name: string, role: 'link' | 'button', within = 'body'): Promise<void> {
    const wanted = page.locator(within).getByRole(role, { name, exact: true }).first();
    await expect(wanted).toBeVisible();
    for (let step = 0; step < 120; step++) {
        if (await wanted.evaluate((element) => element === document.activeElement)) {
            await page.keyboard.press('Enter');
            return;
        }
        await page.keyboard.press('Tab');
    }
    throw new Error(`${name} cannot be reached with the keyboard`);
}

test('the same path with the keyboard only', async ({ page }) => {
    await page.goto(address);
    await expect(say(page)).toContainText('matches takes');
    await press(page, 'matches', 'link', '.cards');
    await expect(headline(page)).toHaveText('matches');
    await press(page, 'Overview', 'link');

    const entry = block(page, 'orders.php');
    for (let step = 0; step < 40 && !(await entry.evaluate((element) => element === document.activeElement)); step++) {
        await page.keyboard.press('Tab');
    }
    await expect(entry).toBeFocused();
    for (let level = 0; level < 3; level++) await page.keyboard.press('ArrowDown');
    await expect(block(page, 'matches')).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(block(page, 'priceFor')).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(headline(page)).toHaveText('matches');
    await press(page, 'Overview', 'link');

    await press(page, 'Calls', 'button');
    await expect(firstRow(page)).toContainText('40,000');
    await press(page, 'Call order', 'button');
    await expect(names(page).first()).toHaveText('orders.php');
    await press(page, 'matches', 'link', 'tbody');
    await expect(page.locator('.detail__callers')).toContainText('priceFor');
    await press(page, 'Compare', 'link');
    const keys = await page.context().newCDPSession(page);
    for (const [label, path] of [
        ['Before', before],
        ['After', after],
    ] as const) {
        const select = page.getByLabel(label);
        for (let step = 0; step < 40 && !(await select.evaluate((element) => element === document.activeElement)); step++) {
            await page.keyboard.press('Tab');
        }
        await expect(select).toBeFocused();
        const wanted = basename(path);
        const initial = (await select.locator(`option[value="${wanted}"]`).textContent())?.trim()[0] ?? '';
        for (let step = 0; step < 10 && (await select.inputValue()) !== wanted; step++) {
            await keys.send('Input.dispatchKeyEvent', { type: 'keyDown', key: initial, text: initial });
            await keys.send('Input.dispatchKeyEvent', { type: 'keyUp', key: initial });
        }
        await expect(select).toHaveValue(wanted);
        await expect(select).toBeFocused();
    }
    await compared(page);
});

test('folding a deep graph with the keyboard keeps a way back into it', async ({ page }) => {
    await page.goto(`${address.split('#')[0] ?? ''}#/overview?profile=deep.json`);
    await press(page, 'Show all levels', 'button');
    await block(page, 'level0').focus();
    for (let level = 0; level < 15; level++) await page.keyboard.press('ArrowDown');
    await expect(block(page, 'level15')).toBeFocused();
    await press(page, 'Show 8 levels', 'button');
    await expect(block(page, 'level0')).toHaveAttribute('tabindex', '0');
});

const view = (page: Page, path: string, profile: string) => page.goto(`${address.split('#')[0] ?? ''}#/${path}?profile=${profile}`);
const box = (page: Page, name: string) => page.getByRole('region', { name: 'Call graph' }).getByRole('button', { name: new RegExp(`^${name}, `) });

test('the call graph and the flame graph page with the mouse', async ({ page }) => {
    await view(page, 'overview', graphs);
    await page.getByRole('link', { name: 'Call graph' }).click();
    await expect(box(page, 'spin')).toHaveAccessibleName(/Slowest/);
    await expect(box(page, 'cheap')).toHaveCount(0);
    await box(page, '2 more functions').click();
    await expect(box(page, 'cheap')).toBeFocused();
    await box(page, 'work').click();
    await expect(page.getByRole('heading', { name: 'Calls around work' })).toBeVisible();
    await expect(box(page, 'graphs.php')).toBeVisible();
    await page.getByRole('button', { name: 'Back to the whole graph' }).click();
    await expect(box(page, 'spin')).toBeVisible();

    await page.getByRole('link', { name: 'Flame graph' }).click();
    await block(page, 'work').click();
    await expect(page.getByRole('heading', { name: 'Zoomed block: work' })).toBeVisible();
    await page.getByLabel('Search by name or file').fill('cheap');
    await expect(page.getByRole('status')).toContainText('1 function and 1 call path match');
    await page.getByRole('button', { name: 'Clear the search' }).click();
    await page.goBack();
    await page.getByRole('button', { name: 'Back to the whole graph' }).click();
    await expect(page.getByRole('heading', { name: /^Zoomed block/ })).toHaveCount(0);
    await page.getByRole('button', { name: 'Memory' }).click();
    await expect(page).toHaveURL(/measure=memory/);
    await expect(page.getByText(/Dark outline: the function with the most memory, str_repeat/)).toBeVisible();
    await page.getByRole('link', { name: 'Call graph' }).click();
    await expect(box(page, 'str_repeat')).toHaveAccessibleName(/Most memory/);
    await view(page, 'calls', `${graphs}&fn=9999&measure=memory`);
    await expect(page.getByRole('link', { name: 'Back to the whole graph' })).toHaveAttribute('href', /measure=memory/);
});

async function tabTo(page: Page, wanted: ReturnType<typeof box>): Promise<void> {
    await expect(wanted).toBeVisible();
    for (let step = 0; step < 120 && !(await wanted.evaluate((element) => element === document.activeElement)); step++) {
        await page.keyboard.press('Tab');
    }
    await expect(wanted).toBeFocused();
}

test('the call graph and the flame graph page with the keyboard only', async ({ page }) => {
    await view(page, 'overview', graphs);
    await press(page, 'Call graph', 'link');
    await tabTo(page, box(page, 'graphs.php'));
    await page.keyboard.press('ArrowDown');
    await expect(box(page, 'work')).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(box(page, '2 more functions')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(box(page, 'cheap')).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(box(page, 'work')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: 'Calls around work' })).toBeVisible();
    await expect(box(page, 'work')).toBeFocused();
    await press(page, 'Back to the whole graph', 'button');
    await expect(page.getByRole('heading', { name: /^Calls around/ })).toHaveCount(0);

    await press(page, 'Flame graph', 'link');
    await tabTo(page, block(page, 'graphs.php'));
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: 'Zoomed block: work' })).toBeVisible();
    await expect(block(page, 'work')).toBeFocused();
    const search = page.getByLabel('Search by name or file');
    await tabTo(page, search);
    await page.keyboard.type('spin');
    await expect(page.getByRole('status')).toContainText('1 function and 1 call path match');
    await tabTo(page, block(page, 'work'));
    await page.keyboard.press('Escape');
    await expect(block(page, 'work')).toBeFocused();
    await expect(page.getByRole('heading', { name: 'Zoomed block: graphs.php' })).toBeVisible();
    await press(page, 'Memory', 'button');
    await expect(page).toHaveURL(/measure=memory/);
});

test('a caller revealed around a function takes the focus', async ({ page }) => {
    await view(page, 'calls', 'rarely.json&fn=2');
    await box(page, '1 more caller').focus();
    await page.keyboard.press('Enter');
    await expect(box(page, 'The script or request')).toBeFocused();
});

test('the call graph stays one tab stop with long names', async ({ page }) => {
    await view(page, 'calls', 'long.json');
    const graph = page.getByRole('region', { name: 'Call graph' });
    await graph.locator('button[data-box="0"]').focus();
    await page.keyboard.press('Tab');
    await expect(graph.locator('.calls__graph :focus')).toHaveCount(0);
});

test('the slowest function of a deep profile is on the overview, across the folded levels', async ({ page }) => {
    await view(page, 'overview', 'slow-deep.json');
    await expect(block(page, 'level29')).toBeVisible();
    await expect(page.getByText('23 levels folded')).toBeVisible();
    await block(page, 'level0').focus();
    await page.keyboard.press('ArrowDown');
    await expect(block(page, 'level24')).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(block(page, 'level0')).toBeFocused();
    await press(page, 'Show all levels', 'button');
    await expect(page.getByText(/The most expensive block of level29 is at level 30/)).toBeVisible();
    await expect(block(page, 'level10')).toBeVisible();
    await press(page, 'Show 8 levels', 'button');
    await expect(block(page, 'level10')).toHaveCount(0);
});

test('a deep call graph folds its chain, opens it and leads on from a function', async ({ page }) => {
    await view(page, 'calls', 'slow-deep.json');
    await expect(box(page, 'level29')).toBeInViewport();
    await page.getByRole('button', { name: /functions folded/ }).focus();
    await page.keyboard.press('Enter');
    await expect(box(page, 'level1')).toBeFocused();

    await view(page, 'functions', 'slow-deep.json&fn=29');
    await press(page, 'Show 21 more functions', 'button');
    await expect(page.locator('.detail__stack').getByRole('link', { name: 'level3', exact: true })).toBeFocused();
    await press(page, 'Show in the flame graph', 'link');
    await expect(page.getByRole('heading', { name: 'Zoomed block: level29' })).toBeVisible();
});

test('a sampled PHP profile shows estimated times and no memory, on a narrow screen with the keyboard', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    const fits = async (): Promise<void> => {
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    };
    const whole = async (selector: string): Promise<void> => {
        expect(await page.locator(selector).evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(0);
    };
    const noMemory = async (): Promise<void> => {
        await expect(page.getByText('3 samples did not fit (limit turbofire.max_nodes)')).toBeVisible();
        await expect(page.getByText('times are estimated, memory is not measured')).toBeVisible();
        await expect(page.getByRole('button', { name: 'Memory' })).toHaveCount(0);
        await expect(page.getByText(/allocated|\b0 B\b/i)).toHaveCount(0);
    };
    await view(page, 'overview', 'sampled.json');
    await expect(say(page)).toContainText('an estimated');
    await expect(page.getByLabel('Main figures')).toContainText('Sampling does not measure it.');
    await expect(page.getByLabel('Main figures')).toContainText('Sampling PHP does not count them.');
    await expect(page.getByRole('columnheader', { name: /calls|per call/i })).toHaveCount(0);
    await noMemory();
    await whole('.say');
    await fits();
    await press(page, `${longClass}::format`, 'link', '.cards');
    await expect(headline(page)).toContainText('::format');
    await expect(page.locator('.detail__figures')).not.toContainText(/memory|growth|calls|per call/i);
    await expect(page.getByText('A sampled PHP profile has no call counts and no time per call')).toBeVisible();
    await noMemory();
    await whole('h1');
    await fits();
    await press(page, 'Call graph', 'link');
    await expect(headline(page)).toHaveText('Call graph');
    await noMemory();
    await press(page, 'Flame graph', 'link');
    await expect(headline(page)).toHaveText('Flame graph');
    await noMemory();
    for (const path of ['calls', 'flame']) {
        await view(page, path, 'sampled.json&measure=memory');
        await expect(page.getByRole('columnheader', { name: /time/i }).first()).toBeVisible();
        await noMemory();
    }
    await view(page, 'functions', 'sampled.json&sort=memory');
    await expect(names(page)).toHaveText([/sampled\.php/, /run$/, /format$/]);
    await expect(page.getByRole('button', { name: 'Call order' })).toHaveAttribute('aria-pressed', 'true');
    await noMemory();
    for (const path of ['overview', 'functions', 'calls', 'flame']) {
        await view(page, path, 'sampled-empty.json&measure=memory');
        await expect(page.getByText('No function call was recorded.')).toBeVisible();
        await expect(page.getByText(/\b0 B\b/)).toHaveCount(0);
    }
});

test('the lines of the self time name inlined code, on a narrow screen with the keyboard', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    const fits = async (): Promise<void> => {
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    };
    await view(page, 'overview', 'inlined.json');
    await expect(say(page)).toContainText(/Most of the self time of .+run is in code V8 inlined into it, possibly .+ForTheInvoice\./);
    await fits();
    await view(page, 'functions', 'inlined.json&fn=1');
    const lines = page.getByRole('region', { name: 'Lines of self time' });
    await expect(lines.getByRole('row', { name: /^3 60%/ })).toContainText('Outside the function: this time is in code V8 inlined into it. Possibly');
    await expect(lines.getByRole('row', { name: /^7 40%/ })).not.toContainText('inlined');
    await lines.focus();
    await expect(lines).toBeFocused();
    await fits();
    await view(page, 'functions', 'inlined.json&fn=2');
    await expect(lines.getByRole('row', { name: /^7 100%/ })).toBeVisible();
    await expect(lines.getByRole('columnheader', { name: 'Inlined code' })).toHaveCount(0);
    await view(page, 'functions', 'inlined.json&fn=0');
    await expect(headline(page)).toContainText('sampled.php');
    await expect(lines).toHaveCount(0);
});

test('a broken file says why and leads back to the list', async ({ page }) => {
    await page.goto(`${address.split('#')[0] ?? ''}#/overview?profile=broken.json`);
    await expect(page.getByRole('alert')).toContainText('not valid JSON');
    await page.getByRole('link', { name: 'Back to the list of profiles' }).click();
    await expect(headline(page)).toHaveText('Recent profiles');
});

test('a folder the server cannot read is said, with a retry, on a narrow screen', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 640 });
    let asked = 0;
    await page.route('**/api/profiles', async (route) => {
        asked++;
        await route.fulfill({ status: 403, contentType: 'text/plain', body: 'permission denied' });
    });
    for (const path of ['', '#/compare']) {
        await page.goto(`${address.split('#')[0] ?? ''}${path}`);
        await expect(page.getByRole('alert')).toContainText('The server cannot read the profile folder.');
        await expect(page.getByRole('alert')).toContainText('permission denied');
        await expect(page.getByText('No profile yet.')).toHaveCount(0);
        const before = asked;
        await press(page, 'Retry', 'button');
        await expect.poll(() => asked).toBeGreaterThan(before);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    }
});

test.describe('in a French browser', () => {
    test.use({ locale: 'fr-FR' });

    test('stays in English', async ({ page }) => {
        await page.goto(address);
        await expect(say(page)).toContainText('matches takes');
        await expect(page.getByRole('link', { name: 'Compare' })).toBeVisible();
    });
});
