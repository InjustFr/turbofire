import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const bin = join(import.meta.dirname, '../../../node_modules/.bin/turbofire');
const folder = mkdtempSync(join(tmpdir(), 'turbofire-journey-'));
const profiles = join(folder, 'profiles');

const script = (rules: number) => `<?php
function matches(int $rule, int $line): bool { for ($i = 0; $i < 20; $i++) { $rule = ($rule * 31 + $line) % 1000003; } return $rule < 0; }
function priceFor(int $line): int { for ($rule = 0; $rule < ${rules}; $rule++) { matches($rule, $line); } return $line; }
function show(): int { $total = 0; for ($line = 0; $line < 400; $line++) { $total += priceFor($line); } return $total; }
show();
`;

function record(rules: number): string {
    const path = join(folder, 'orders.php');
    writeFileSync(path, script(rules));
    writeFileSync(join(folder, 'php.ini'), `turbofire.output_dir=${profiles}\n`);
    const { stderr } = spawnSync(bin, ['run', path], { encoding: 'utf8', env: { ...process.env, PHPRC: folder, PHP_INI_SCAN_DIR: '' } });
    const found = /^turbofire: profile: (.+)$/m.exec(stderr)?.[1];
    if (found === undefined) throw new Error(stderr);
    return found;
}

function deep(levels: number): string {
    const each = Array.from({ length: levels }, (_, level) => level);
    return JSON.stringify({
        format: 'turbofire/1',
        runtime: 'php',
        runtimeVersion: '8.5.0',
        mode: 'trace',
        createdAt: 1,
        label: 'deep.php',
        time: levels,
        peakMemory: 0,
        droppedCalls: 0,
        outside: [0, 0, 0],
        functions: each.map((level) => [`level${level}`, '/deep.php', level + 1]),
        nodes: each.map((level) => [level - 1, level, 1, 1, 0, 0]),
    });
}

let server: ChildProcess;
let address = '';
let before = '';
let after = '';
let outside: string[] = [];
let errors: string[] = [];

test.beforeAll(async () => {
    mkdirSync(profiles);
    before = record(100);
    after = record(50);
    writeFileSync(join(profiles, 'broken.json'), '{"format":"turbofire/1","runtime":"php","mode":"trace",');
    writeFileSync(join(profiles, 'deep.json'), deep(20));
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
        if (message.type() === 'error' && !message.text().includes('422')) errors.push(message.text());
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
    await press(page, 'Show 12 levels', 'button');
    await expect(block(page, 'level0')).toHaveAttribute('tabindex', '0');
});

test('a broken file says why and leads back to the list', async ({ page }) => {
    await page.goto(`${address.split('#')[0] ?? ''}#/overview?profile=broken.json`);
    await expect(page.getByRole('alert')).toContainText('not valid JSON');
    await page.getByRole('link', { name: 'Back to the list of profiles' }).click();
    await expect(headline(page)).toHaveText('Recent profiles');
});

test.describe('in a French browser', () => {
    test.use({ locale: 'fr-FR' });

    test('stays in English', async ({ page }) => {
        await page.goto(address);
        await expect(say(page)).toContainText('matches takes');
        await expect(page.getByRole('link', { name: 'Compare' })).toBeVisible();
    });
});
