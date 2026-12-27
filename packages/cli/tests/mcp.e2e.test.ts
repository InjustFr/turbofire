import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { start } from './client.ts';
import { turbofire } from './turbofire.ts';

const folder = realpathSync(mkdtempSync(join(tmpdir(), 'turbofire-mcp-run-')));
const profiles = join(folder, 'profiles');
const TIMEOUT = 60_000;
afterAll(() => {
    rmSync(folder, { recursive: true, force: true });
});

const script = (lines: number): string => `<?php
function slow_line(int $cents): string { return str_repeat((string) $cents, 50); }
function order_line(int $i): string { return slow_line($i); }
function order(int $lines): void { for ($i = 0; $i < $lines; $i++) order_line($i); }
for ($i = 0; $i < 4; $i++) order(${lines});
`;

describe('mcp', () => {
    it('goes from the list to the guilty function, its callers and a comparison', async () => {
        writeFileSync(join(folder, 'php.ini'), `turbofire.output_dir=${profiles}`);
        const env = { ...process.env, PHPRC: folder, PHP_INI_SCAN_DIR: '' };
        const trace = (lines: number): string => {
            writeFileSync(join(folder, 'script.php'), script(lines));
            const { stderr, status } = turbofire(['run', 'script.php'], { cwd: folder, env, timeout: TIMEOUT });
            expect(status).toBe(0);
            return /^turbofire: profile: (.+)$/m.exec(stderr)?.[1] ?? '';
        };
        const client = start([], { cwd: folder, env, timeout: TIMEOUT });
        await client.open();
        expect((await client.call('list_profiles')).text).toContain(`No profile in \`${profiles}\``);

        const before = trace(500);
        const after = trace(1500);
        const list = (await client.call('list_profiles')).text;
        expect(list).toContain(`2 of 2 profiles in \`${profiles}\``);
        const [newest, oldest] = Array.from(list.matchAll(/^\| `([\w-]+)` \|/gm), (match) => match[1] ?? '');
        expect([oldest, newest]).toEqual([basename(before, '.json'), basename(after, '.json')]);

        const hottest = (await client.call('hottest_functions', { id: oldest })).text;
        expect(hottest).toContain('Call counts are exact.');
        expect(hottest).toContain('| `slow_line` | 2000 |');

        const slow = (await client.call('function_detail', { id: oldest, name: 'slow_line' })).text;
        expect(slow).toContain('| `order_line` | `');
        expect(slow).toMatch(/\| `order_line` \| `[^`]+script\.php:3` \| 2000 \|/);
        expect(slow).toMatch(/\| `str_repeat` \| built in \| 2000 \|/);
        const middle = (await client.call('function_detail', { id: oldest, name: 'order_line' })).text;
        expect(middle).toMatch(/\| `order` \| `[^`]+script\.php:4` \| 2000 \|/);

        const compared = (await client.call('compare_profiles', { before: oldest, after: newest })).text;
        expect(compared).toContain('2000 → 6000 (+4000)');
        expect(compared).toContain('Neither profile dropped calls, so call count differences are exact.');
        expect(await client.close()).toEqual({ status: 0, errors: '' });
        expect(readFileSync(before, 'utf8')).toContain('slow_line');
    }, TIMEOUT);
});
