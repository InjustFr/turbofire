import { describe, expect, it } from 'vitest';
import { PHP_PROFILE } from '../../profile/tests/php-profile.ts';
import { readProfile } from '../../profile/src/index.ts';
import { comparisonFacts } from '../../cli/src/compare.ts';
import { en } from '../src/i18n/en.ts';
import { fr } from '../src/i18n/fr.ts';

function fill(message: string, values: Record<string, string | number>): string {
    return message.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key]));
}

function keys(messages: object, prefix = ''): string[] {
    return Object.entries(messages).flatMap(([key, value]: [string, unknown]) =>
        typeof value === 'object' && value !== null ? keys(value, `${prefix}${key}.`) : [`${prefix}${key}`],
    );
}

describe('the words of the page', () => {
    it('are all in French too', () => {
        expect(keys(fr)).toEqual(keys(en));
    });

    it('are those of turbofire report --compare', () => {
        const profile = readProfile(PHP_PROFILE);
        const other = { ...profile, label: 'other', runtimeVersion: '8.5.0', droppedCalls: 3 };
        const { notes, warnings } = comparisonFacts(profile, other, 1);
        expect(notes).toEqual([en.compare.single, en.compare.noiseRule]);
        expect(comparisonFacts(profile, profile, 1).notes[0]).toBe(en.compare.exact);
        expect(warnings.map((warning) => warning.replaceAll('`', ''))).toEqual([
            fill(en.compare.dropped, { name: en.compare.sideAfter, dropped: 3 }),
            fill(en.compare.labels, { before: profile.label, after: 'other' }),
            fill(en.compare.versions, { before: profile.runtimeVersion, after: '8.5.0' }),
        ]);
    });
});
