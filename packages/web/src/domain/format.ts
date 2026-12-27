export interface Scaled {
    value: number;
    unit: number;
    digits: number;
}

export function scale(value: number, step: number, units: number): Scaled {
    let amount = value;
    let unit = 0;
    while (Math.abs(amount) >= step && unit < units - 1) {
        amount /= step;
        unit++;
    }
    const size = Math.abs(amount);
    return { value: amount, unit, digits: size < 10 ? 2 : size < 100 ? 1 : 0 };
}

export function segments(text: string): string[] {
    return text.split(/(?<=\/|\\|::)/);
}

export function shortName(name: string): string {
    const file = /^(include|include_once|require|require_once|module) (.*)$/.exec(name);
    if (file) return `${file[1]} ${(file[2] as string).split(/[/\\]/).at(-1) ?? ''}`;
    return name.replace(/[^\s{}:()]*[\\/]/g, '');
}

export function blockParts(name: string): string[] {
    const short = shortName(name);
    const brace = short.indexOf('{');
    const own = brace === -1 ? segments(short) : [short.slice(0, brace), short.slice(brace)];
    const prefix = brace === -1 && name.endsWith(short) ? segments(name.slice(0, -short.length)) : [];
    return [...prefix, ...own].filter(Boolean);
}

export function keepEnd(text: string, most: number): string {
    if (text.length <= most) return text;
    const parts = segments(text);
    let kept = parts.pop() ?? '';
    while (parts.length > 0 && kept.length + (parts.at(-1) as string).length < most) kept = (parts.pop() as string) + kept;
    return parts.length > 0 ? `…${kept}` : kept;
}

export function entryName(name: string, file: string | null, label: string): string {
    if (file === null || (name !== `include ${file}` && (name !== `module ${file}` || file !== label))) return name;
    return file.split(/[/\\]/).at(-1) || name;
}
