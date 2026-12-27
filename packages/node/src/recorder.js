import { Session } from 'node:inspector';
import { setFlagsFromString } from 'node:v8';
import { buildProfile } from './build.js';
import { writeProfile } from './write.js';

const TIME_INTERVAL_US = 1000;
const MEMORY_INTERVAL = 32768;
const INLINING = ['turbo-inlining', 'maglev-inlining'];

function post(session, method, params) {
    const answers = [];
    session.post(method, params, (error, result) => {
        answers.push({ error, result });
    });
    const [{ error, result }] = answers;
    if (error) throw new Error(`${method}: ${error.message}`);
    return result;
}

function connect() {
    const session = new Session();
    session.connect();
    return session;
}

function begin(session, counts, correcting) {
    post(session, 'Profiler.enable');
    post(session, 'Profiler.setSamplingInterval', { interval: TIME_INTERVAL_US });
    if (counts) {
        post(session, 'Profiler.startPreciseCoverage', { callCount: true, detailed: false });
        post(session, 'Profiler.takePreciseCoverage');
    } else if (correcting) {
        post(session, 'Profiler.startPreciseCoverage', { callCount: false, detailed: false });
        post(session, 'Profiler.stopPreciseCoverage');
    }
    post(session, 'HeapProfiler.enable');
    post(session, 'HeapProfiler.startSampling', {
        samplingInterval: MEMORY_INTERVAL,
        includeObjectsCollectedByMajorGC: true,
        includeObjectsCollectedByMinorGC: true,
    });
    post(session, 'Profiler.start');
}

export function createRecorder({ outputDir, counts, label }) {
    const covered = !counts && Boolean(process.env.NODE_V8_COVERAGE);
    const correcting = !counts && !covered;
    const given = process.execArgv.map((option) => option.replaceAll('_', '-').replace(/^--no-?/, '--no-'));
    const toggled = correcting ? INLINING.filter((flag) => !given.includes(`--no-${flag}`)) : [];
    let session = null;
    let kept = null;

    const release = (used) => {
        for (const flag of toggled) setFlagsFromString(`--${flag}`);
        if (covered) kept = used;
        else used.disconnect();
    };

    return {
        get recording() {
            return session !== null;
        },
        start() {
            const next = kept ?? connect();
            try {
                for (const flag of toggled) setFlagsFromString(`--no-${flag}`);
                begin(next, counts, correcting);
            } catch (error) {
                release(next);
                throw error;
            }
            session = next;
        },
        stop() {
            const current = session;
            session = null;
            try {
                const { profile: cpu } = post(current, 'Profiler.stop');
                const { profile: heap } = post(current, 'HeapProfiler.stopSampling');
                let coverage = null;
                if (counts) {
                    coverage = post(current, 'Profiler.takePreciseCoverage').result;
                    post(current, 'Profiler.stopPreciseCoverage');
                    post(current, 'Debugger.enable');
                }
                const source = (scriptId) => {
                    try {
                        return post(current, 'Debugger.getScriptSource', { scriptId }).scriptSource;
                    } catch {
                        return null;
                    }
                };
                const created = Date.now();
                const profile = buildProfile({ cpu, heap, coverage, source });
                const header = {
                    format: 'turbofire/1',
                    runtime: 'node',
                    runtimeVersion: process.versions.node,
                    mode: 'sample',
                    createdAt: created,
                    label,
                    timeInterval: TIME_INTERVAL_US * 1000,
                    memoryInterval: MEMORY_INTERVAL,
                    counts,
                };
                return writeProfile(outputDir, created, `${JSON.stringify({ ...header, ...profile })}\n`);
            } finally {
                release(current);
            }
        },
    };
}
