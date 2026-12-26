import eslint from '@eslint/js';
import { defineConfig } from 'eslint/config';
import vue from 'eslint-plugin-vue';
import tseslint from 'typescript-eslint';

const layer = (name, ...forbidden) => ({
    files: [`packages/web/src/${name}/**/*.{ts,vue}`],
    rules: {
        'no-restricted-imports': [
            'error',
            { patterns: [{ regex: `/(${forbidden.join('|')})/`, message: `${name} does not import this layer.` }] },
        ],
    },
});

export default defineConfig(
    { ignores: ['**/dist/**'] },
    {
        files: ['**/*.ts', '**/*.vue'],
        extends: [eslint.configs.recommended, tseslint.configs.strictTypeChecked],
        linterOptions: { noInlineConfig: true },
        languageOptions: {
            parserOptions: {
                projectService: { allowDefaultProject: ['packages/web/*.config.ts'] },
                tsconfigRootDir: import.meta.dirname,
                extraFileExtensions: ['.vue'],
            },
        },
        rules: {
            '@typescript-eslint/no-explicit-any': 'error',
            '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
        },
    },
    ...vue.configs['flat/essential'].map((config) => ({ ...config, files: ['packages/web/**/*.vue'] })),
    {
        files: ['packages/web/**/*.vue'],
        languageOptions: { parserOptions: { parser: tseslint.parser } },
        rules: { 'no-undef': 'off', 'vue/block-lang': ['error', { script: { lang: 'ts' } }] },
    },
    {
        files: ['packages/web/src/domain/**/*.ts'],
        rules: {
            'no-restricted-imports': [
                'error',
                { patterns: [{ regex: '^(?!\\./)', message: 'The domain imports the domain only, and no package.' }] },
            ],
        },
    },
    layer('infrastructure', 'presentation', 'application', 'i18n'),
    layer('application', 'presentation'),
    layer('presentation', 'infrastructure'),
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
