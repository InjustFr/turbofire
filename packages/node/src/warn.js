import { writeSync } from 'node:fs';

export function warn(message, error) {
    const reason = error === undefined ? '' : `: ${error.code ?? error.message}`;
    try {
        writeSync(2, `turbofire: ${message}${reason}\n`.replace(/\n(?!$)/g, ' '));
    } catch {
        return;
    }
}
