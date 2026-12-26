import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { cpus, tmpdir } from 'node:os';
import { join } from 'node:path';

const rounds = Number(process.argv[2] ?? 15);
const out = mkdtempSync(join(tmpdir(), 'turbofire-bench-'));
const meter = new URL('node-meter.js', import.meta.url).href;
const agent = ['--import', new URL('../packages/node/src/agent.js', import.meta.url).href];
const modes = {
    off: [[], {}],
    idle: [agent, { TURBOFIRE_TOKEN: 'bench' }],
    sampling: [agent, { TURBOFIRE_TRACE: '1' }],
    counts: [agent, { TURBOFIRE_TRACE: '1', TURBOFIRE_COUNTS: '1' }],
};
const clean = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(TURBOFIRE_|NODE_OPTIONS$)/.test(key)));

function run(workload, mode) {
    const [options, env] = modes[mode];
    const done = spawnSync(process.execPath, [...options, '--import', meter, workload], {
        env: { ...clean, TURBOFIRE_OUTPUT_DIR: out, TURBOFIRE_PORT: '0', ...env },
        stdio: ['ignore', 'ignore', 'ignore', 'pipe'],
    });
    if (done.status !== 0) throw new Error(`${workload} failed in mode ${mode}`);
    return Number(done.output[3]);
}

const percent = (value, base) => `${value >= base ? '+' : ''}${((value / base - 1) * 100).toFixed(1)}%`;

console.log(`Node ${process.versions.node}, ${cpus()[0].model}, ${rounds} interleaved rounds.`);
console.log('CPU time of the whole process in ms: fastest run, then median run.');
try {
    for (const name of ['tiny-calls', 'orders']) {
        const workload = new URL(`workloads/${name}.js`, import.meta.url).pathname;
        const times = Object.fromEntries(Object.keys(modes).map((mode) => [mode, []]));
        for (let round = 0; round < rounds; round++) {
            const order = Object.keys(modes).map((mode) => [Math.random(), mode]);
            for (const [, mode] of order.sort()) times[mode].push(run(workload, mode));
        }
        for (const list of Object.values(times)) list.sort((a, b) => a - b);
        console.log(`\n${name}`);
        const median = (list) => list[Math.floor(list.length / 2)];
        for (const [mode, list] of Object.entries(times)) {
            const best = `${list[0].toFixed(1).padStart(8)} ${percent(list[0], times.off[0]).padStart(8)}`;
            const middle = `${median(list).toFixed(1).padStart(8)} ${percent(median(list), median(times.off)).padStart(8)}`;
            console.log(`  ${mode.padEnd(9)} ${best}   ${middle}`);
        }
    }
} finally {
    rmSync(out, { recursive: true, force: true });
}
