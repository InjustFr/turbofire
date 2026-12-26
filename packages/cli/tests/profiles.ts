import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

export type Entry = [string, string | null, number];
export type Node = [number, number, number, number, number, number];

let written = 0;
export function writeProfile(folder: string, functions: Entry[], nodes: Node[], header: object = {}): string {
    const path = join(folder, `${written++}.json`);
    const time = nodes.reduce((total, node) => total + node[3], 0);
    const { functions: entries = functions, nodes: links = nodes, ...fields } = header as { functions?: unknown; nodes?: unknown };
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
            ...fields,
            functions: entries,
            nodes: links,
        }),
    );
    return path;
}

export type SampleEntry = [string, string | null, number, number | null];
export type SampleNode = [number, number, number, number];

export function writeSample(folder: string, functions: SampleEntry[], nodes: SampleNode[], header: object = {}): string {
    const outside = (header as { outside?: [number, number] }).outside ?? [0, 0];
    return writeProfile(folder, [], [], {
        runtime: 'node',
        mode: 'sample',
        counts: false,
        idle: 0,
        timeInterval: 1_000_000,
        memoryInterval: 32_768,
        time: nodes.reduce((total, node) => total + node[2], outside[0]),
        outside,
        functions,
        nodes,
        ...header,
    });
}
