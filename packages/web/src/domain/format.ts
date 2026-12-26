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

export function keepEnd(text: string, most: number): string {
    const characters = Array.from(text.length > most * 4 ? text.slice(-most * 4) : text);
    return text.length <= most || characters.length <= most ? text : `…${characters.slice(1 - most).join('')}`;
}
