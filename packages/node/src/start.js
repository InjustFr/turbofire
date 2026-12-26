import { isAbsolute, resolve } from 'node:path';
import { listen } from './control.js';
import { createRecorder } from './recorder.js';
import { warn } from './warn.js';

const SIGNALS = [];
SIGNALS.push('SIGINT', 'SIGTERM');

function scriptLabel() {
    const inline = process.execArgv.some((option) => /^(-e|-p|-pe|--eval|--print)(=|$)/.test(option));
    const script = process.argv[1];
    return !inline && script !== undefined && isAbsolute(script) ? script : 'node';
}

export function start(traced, token) {
    const recorder = createRecorder({
        outputDir: resolve(process.env.TURBOFIRE_OUTPUT_DIR || '/tmp/turbofire'),
        counts: process.env.TURBOFIRE_COUNTS === '1',
        label: scriptLabel(),
    });
    const kill = process.kill;

    const decidedByProgram = (signal) => process.listeners(signal).some((listener) => listener !== onSignal);

    const onSignal = (signal) => {
        if (decidedByProgram(signal)) {
            process.off(signal, onSignal);
            queueMicrotask(() => {
                if (recorder.recording) process.prependListener(signal, onSignal);
            });
            return;
        }
        finish();
        kill.call(process, process.pid, signal);
    };

    const beforeSelfKill = (pid, signal = 'SIGTERM') => {
        if (pid === process.pid && SIGNALS.includes(signal) && !decidedByProgram(signal)) finish();
        return kill.call(process, pid, signal);
    };

    const release = () => {
        for (const signal of SIGNALS) process.off(signal, onSignal);
        if (process.kill === beforeSelfKill) process.kill = kill;
    };

    const control = {
        get recording() {
            return recorder.recording;
        },
        start() {
            recorder.start();
            for (const signal of SIGNALS) process.prependListener(signal, onSignal);
            process.kill = beforeSelfKill;
        },
        stop() {
            try {
                return recorder.stop();
            } finally {
                release();
            }
        },
    };

    function finish() {
        if (!recorder.recording) return;
        try {
            control.stop();
        } catch (error) {
            warn('cannot write the profile', error);
        }
    }

    process.on('exit', finish);
    if (traced) {
        try {
            control.start();
        } catch (error) {
            warn('cannot record', error);
        }
    }
    if (token !== '') listen(control, token, process.env.TURBOFIRE_PORT || '7226');
}
