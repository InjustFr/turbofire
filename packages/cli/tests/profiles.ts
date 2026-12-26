import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

export type Entry = [string, string | null, number];
export type Node = [number, number, number, number, number, number];

let written = 0;
export function writeProfile(folder: string, functions: Entry[], nodes: Node[], header: object = {}): string {
    const path = join(folder, `${written++}.json`);
    const time = nodes.reduce((total, node) => total + node[3], 0);
    writeFileSync(
        path,
        JSON.stringify({
            format: 'turbofire/1',
            runtime: 'php',
            runtimeVersion: '8.6.1',
            mode: 'trace',
            createdAt: 0,
            label: '/app/run.php',
            time,
            peakMemory: 2048,
            droppedCalls: 0,
            outside: [0, 0, 0],
            functions,
            nodes,
            ...header,
        }),
    );
    return path;
}
