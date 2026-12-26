import { isMainThread } from 'node:worker_threads';

const traced = process.env.TURBOFIRE_TRACE === '1';
const token = process.env.TURBOFIRE_TOKEN ?? '';

if (isMainThread && (traced || token !== '')) {
    const { start } = await import('./start.js');
    start(traced, token);
}
