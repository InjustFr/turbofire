import { constants } from 'node:os';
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
        outputDir: process.env.TURBOFIRE_OUTPUT_DIR ? resolve(process.env.TURBOFIRE_OUTPUT_DIR) : null,
        counts: process.env.TURBOFIRE_COUNTS === '1',
        label: scriptLabel(),
    });
    const kill = Reflect.get(process, '_kill');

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
        process.kill(process.pid, signal);
    };

    const beforeSelfKill = (pid, number) => {
        const signal = SIGNALS.find((name) => constants.signals[name] === number);
        if (pid === process.pid && signal !== undefined && !decidedByProgram(signal)) finish();
        return kill.call(process, pid, number);
    };

    const release = () => {
        for (const signal of SIGNALS) process.off(signal, onSignal);
        if (Reflect.get(process, '_kill') === beforeSelfKill) Reflect.set(process, '_kill', kill);
    };

    const control = {
        get recording() {
            return recorder.recording;
        },
        start(atLaunch = false) {
            recorder.start(atLaunch);
            for (const signal of SIGNALS) process.prependListener(signal, onSignal);
            Reflect.set(process, '_kill', beforeSelfKill);
        },
        stop(ending = false) {
            try {
                return recorder.stop(ending);
            } finally {
                release();
            }
        },
    };

    function finish() {
        if (!recorder.recording) return;
        try {
            control.stop(true);
        } catch (error) {
            warn('cannot write the profile', error);
        }
    }

    process.on('exit', finish);
    if (traced) {
        try {
            control.start(true);
        } catch (error) {
            warn('cannot record', error);
        }
    }
    if (token !== '') listen(control, token, process.env.TURBOFIRE_PORT || '7226');
}
