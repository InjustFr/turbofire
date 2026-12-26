import { useI18n } from 'vue-i18n';
import { scale } from '../domain/format.ts';
import type { Measure } from '../domain/model.ts';

const TIME = ['ns', 'us', 'ms', 's'] as const;
const SIZE = ['b', 'kb', 'mb'] as const;

export function useFormat() {
    const { t, locale } = useI18n();
    const number = (value: number, digits = 0): string =>
        new Intl.NumberFormat(locale.value, { maximumFractionDigits: digits }).format(value);
    const scaled = (value: number, step: number, units: readonly string[]): string => {
        const found = scale(value, step, units.length);
        return `${number(found.value, found.digits)}\u00a0${t(`units.${units[found.unit] ?? ''}`)}`;
    };
    const signed = (value: number, format: (value: number) => string): string => `${value > 0 ? '+' : ''}${format(value)}`;
    const duration = (ns: number | null): string => (ns === null ? '' : scaled(ns, 1000, TIME));
    const size = (bytes: number | null): string => (bytes === null ? '' : scaled(bytes, 1024, SIZE));
    return {
        duration,
        size,
        figure: (value: number, measure: Measure): string => (measure === 'time' ? duration(value) : size(value)),
        count: (value: number | null): string => (value === null ? '' : number(value)),
        share: (part: number): string => new Intl.NumberFormat(locale.value, { style: 'percent', maximumFractionDigits: part < 0.01 ? 1 : 0 }).format(part),
        date: (ms: number): string => {
            const date = new Date(ms);
            return Number.isNaN(date.getTime())
                ? t('units.unknownDate')
                : new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeStyle: 'medium' }).format(date);
        },
        signed,
    };
}
