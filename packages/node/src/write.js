import { randomBytes } from 'node:crypto';
import { chmodSync, closeSync, fchmodSync, mkdirSync, openSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export function writeProfile(directory, created, text) {
    if (mkdirSync(directory, { recursive: true, mode: 0o700 }) !== undefined) chmodSync(directory, 0o700);
    const name = `${created}-${randomBytes(8).toString('hex')}`;
    const temporary = join(directory, `.${name}.tmp`);
    const final = join(directory, `${name}.json`);
    const file = openSync(temporary, 'wx', 0o600);
    try {
        try {
            fchmodSync(file, 0o600);
            writeFileSync(file, text);
        } finally {
            closeSync(file);
        }
        renameSync(temporary, final);
    } catch (error) {
        rmSync(temporary, { force: true });
        throw error;
    }
    return final;
}
