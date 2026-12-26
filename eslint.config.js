import eslint from '@eslint/js';
import { defineConfig } from 'eslint/config';
import tseslint from 'typescript-eslint';

export default defineConfig(
    {
        files: ['**/*.ts'],
        extends: [eslint.configs.recommended, tseslint.configs.strictTypeChecked],
        linterOptions: { noInlineConfig: true },
        languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } },
        rules: {
            '@typescript-eslint/no-explicit-any': 'error',
            '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
        },
    },
    {
        files: ['packages/**/*.js'],
        extends: [eslint.configs.recommended],
        linterOptions: { noInlineConfig: true },
        rules: { 'no-undef': 'off' },
    },
    {
        files: ['packages/profile/src/**/*.ts'],
        rules: {
            'no-restricted-imports': ['error', { patterns: [{ regex: '^[^.]', message: 'The domain imports no package.' }] }],
        },
    },
);
