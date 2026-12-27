import { randomBytes } from 'node:crypto';
import { chmodSync, closeSync, fchmodSync, lstatSync, mkdirSync, openSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const DEFAULT_FOLDER = '/tmp/turbofire';

function guard(folder, made) {
    const user = process.geteuid?.();
    if (user === undefined) return;
    const entry = lstatSync(folder, { throwIfNoEntry: false });
    const found = entry?.uid === user ? statSync(folder, { throwIfNoEntry: false }) : entry;
    if (found === undefined && !made) return;
    let reason;
    if (found === undefined) reason = 'cannot be checked';
    else if (found.uid !== user) reason = 'belongs to another user';
    else if (found.mode & 0o022) reason = 'is writable by others';
    if (reason) throw new Error(`${folder} ${reason}; choose a folder with TURBOFIRE_OUTPUT_DIR`);
}

function prepare(chosen) {
    const folder = chosen ?? DEFAULT_FOLDER;
    let made = false;
    try {
        if (mkdirSync(folder, { recursive: true, mode: 0o700 }) !== undefined) chmodSync(folder, 0o700);
        made = true;
    } finally {
        if (chosen === null) guard(folder, made);
    }
    return folder;
}

export function writeProfile(chosen, created, text) {
    const directory = prepare(chosen);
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
