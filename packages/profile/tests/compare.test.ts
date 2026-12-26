import { describe, expect, it } from 'vitest';
import { compare, ProfileError, readProfile, type TraceProfile } from '../src/index.ts';
import { PHP_PROFILE } from './php-profile.ts';

const php = readProfile(PHP_PROFILE) as TraceProfile;

function renamed(text: (value: string) => string): TraceProfile {
    return {
        ...php,
        functions: php.functions.map(({ name, file, line }) => ({
            name: text(name),
            file: file === null ? null : text(file),
            line,
        })),
    };
}

describe('compare', () => {
    it('ignores the line numbers PHP writes in names and files', () => {
        const names = (line: number) =>
            renamed(
                (value) =>
                    `{closure:class@anonymous\0${value}(${line}) : eval()'d code:${line}$a1::go():${line}}`,
            );
        const result = compare(names(5), names(7));

        expect(result.functions.map((entry) => entry.status)).not.toContain('new');
        expect(result.functions.every((entry) => entry.status === 'both')).toBe(true);
        expect(result.calls.difference).toBe(0);
    });

    it('refuses another runtime', () => {
        expect(() => compare(php, { ...php, runtime: 'node' })).toThrow(ProfileError);
    });
});
