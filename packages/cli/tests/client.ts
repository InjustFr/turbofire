import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { BIN } from './turbofire.ts';

export interface Message {
    id?: number;
    result?: Record<string, unknown>;
    error?: { message: string };
}

export interface Answer {
    text: string;
    failed: boolean;
}

export function start(args: string[], options: { cwd?: string; env?: NodeJS.ProcessEnv } = {}) {
    const child = spawn(BIN, ['mcp', ...args], options);
    const waiting = new Map<number, (message: Message) => void>();
    const printed: string[] = [];
    createInterface({ input: child.stdout }).on('line', (line) => {
        printed.push(line);
        const message = JSON.parse(line) as Message;
        waiting.get(message.id ?? -1)?.(message);
    });
    let errors = '';
    child.stderr.on('data', (data: Buffer) => (errors += data.toString()));
    const exited = once(child, 'exit') as Promise<[number | null]>;
    let sent = 0;

    const notify = (method: string, params: object = {}): void => {
        child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method, params })}\n`);
    };
    const request = (method: string, params: object = {}): Promise<Message> => {
        const id = ++sent;
        const answered = new Promise<Message>((done) => waiting.set(id, done));
        child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
        return Promise.race([
            answered,
            exited.then(([status]) => Promise.reject(new Error(`the server stopped with ${String(status)}: ${errors}`))),
        ]);
    };

    return {
        printed,
        request,
        notify,
        async open(protocolVersion = '2025-11-25') {
            const answer = await request('initialize', { protocolVersion, capabilities: {}, clientInfo: { name: 'test', version: '1' } });
            notify('notifications/initialized');
            return answer;
        },
        async call(name: string, args: object = {}): Promise<Answer> {
            const { result, error } = await request('tools/call', { name, arguments: args });
            if (!result) return { text: error?.message ?? '', failed: true };
            const [content] = result['content'] as [{ text: string }];
            return { text: content.text, failed: result['isError'] === true };
        },
        async close() {
            child.stdin.end();
            const [status] = await exited;
            return { status, errors };
        },
    };
}
