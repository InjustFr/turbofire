import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

export const BIN = join(import.meta.dirname, '../../../node_modules/.bin/turbofire');

export function turbofire(args: string[], options: { cwd?: string; input?: string; env?: NodeJS.ProcessEnv; timeout?: number } = {}) {
    return spawnSync(BIN, args, { encoding: 'utf8', ...options });
}
