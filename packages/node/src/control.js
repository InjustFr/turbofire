import { createHash, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import { warn } from './warn.js';

const digest = (value, encoding) => createHash('sha256').update(value, encoding).digest();

function act(control, path) {
    const starting = path === '/start';
    if (control.recording === starting) {
        return [409, starting ? 'A recording is already running.' : 'No recording is running.'];
    }
    try {
        if (starting) {
            control.start();
            return [200, 'Recording.'];
        }
        return [200, control.stop()];
    } catch (error) {
        const failure = starting ? 'cannot record' : 'cannot write the profile';
        warn(failure, error);
        return [500, `Turbofire ${failure}.`];
    }
}

function route(control, expected, request) {
    const sent = request.headers['x-turbofire'];
    if (!timingSafeEqual(digest(typeof sent === 'string' ? sent : '', 'latin1'), expected)) return [403, 'Forbidden.'];
    const path = request.url?.split('?')[0];
    if (path !== '/start' && path !== '/stop') return [404, 'Not found.'];
    if (request.method !== 'POST') return [405, 'Use POST.'];
    return act(control, path);
}

export function listen(control, token, port) {
    if (!/^\d{1,5}$/.test(port) || Number(port) > 65535) {
        warn('TURBOFIRE_PORT is not a port number, no control listener');
        return;
    }
    const expected = digest(token, 'utf8');
    const server = createServer((request, response) => {
        const [status, text] = route(control, expected, request);
        response.writeHead(status, { 'content-type': 'text/plain; charset=utf-8', connection: 'close' });
        response.end(`${text}\n`);
    });
    server.on('connection', (socket) => socket.unref());
    server.on('error', (error) => warn(`cannot listen on port ${port}`, error));
    server.listen({ host: '127.0.0.1', port: Number(port), exclusive: true }, () => {
        const address = server.address();
        if (address !== null && typeof address === 'object') warn(`listening on http://127.0.0.1:${address.port}`);
    });
    server.unref();
}
