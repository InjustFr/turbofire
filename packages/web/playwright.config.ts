import { defineConfig } from '@playwright/test';

export default defineConfig({
    testDir: 'journey',
    testMatch: '*.journey.ts',
    outputDir: '../../var/journey',
    timeout: 60_000,
    workers: 1,
    reporter: 'line',
    use: { locale: 'en-US', viewport: { width: 1440, height: 900 } },
});
