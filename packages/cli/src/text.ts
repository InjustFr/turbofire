const UNPRINTABLE = /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/gu;
const NAMED: Partial<Record<string, string>> = { '\n': '\\n', '\r': '\\r', '\t': '\\t' };
const CHARACTERS = 200;
const BYTES = 300;

function escape(character: string): string {
    const code = character.codePointAt(0) ?? 0;
    const hex = code.toString(16);
    return NAMED[character] ?? (code < 256 ? `\\x${hex.padStart(2, '0')}` : `\\u{${hex}}`);
}

export function visible(text: string): string {
    return text.replace(UNPRINTABLE, escape);
}

function cost(character: string): number {
    if (character === '`') return 3;
    return character === '|' ? 2 : Buffer.byteLength(JSON.stringify(character)) - 2;
}

function fitting(characters: string[], most: number, bytes: number): number {
    let count = 0;
    let used = 0;
    for (const character of characters) {
        used += cost(character);
        if (count === most || used > bytes) break;
        count++;
    }
    return count;
}

export function shorten(text: string, keep: 'ends' | 'end'): string {
    const characters = Array.from(visible(text.length > 4000 ? `${text.slice(0, 2000)}${text.slice(-2000)}` : text));
    if (text.length <= 4000 && fitting(characters, CHARACTERS, BYTES) === characters.length) return characters.join('');
    const share = keep === 'end' ? 1 : 2;
    const reversed = characters.toReversed();
    const tail = fitting(reversed, Math.floor((CHARACTERS - 1) / share), Math.floor((BYTES - 3) / share));
    const end = characters.slice(characters.length - tail).join('');
    if (keep === 'end') return `…${end}`;
    const head = fitting(characters, CHARACTERS - 1 - tail, Math.floor((BYTES - 3) / share));
    return `${characters.slice(0, head).join('')}…${end}`;
}
