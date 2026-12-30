import { readFileSync, statSync } from 'node:fs';
import { Session } from 'node:inspector';
import { isAbsolute } from 'node:path';
import { buildProfile, listFunctions } from './build.js';
import { writeProfile } from './write.js';

const TIME_INTERVAL_US = 1000;
const MEMORY_INTERVAL = 32768;
const LARGEST_SOURCE = 16 * 1024 * 1024;
const MOST_BREAKPOINTS = 1000;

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

function attempt(session, method, params) {
    try {
        return post(session, method, params);
    } catch {
        return null;
    }
}

function list(session, listed) {
    listFunctions(listed, attempt(session, 'Profiler.getBestEffortCoverage')?.result ?? []);
}

function recompile(session) {
    attempt(session, 'Debugger.disable');
    attempt(session, 'Profiler.startPreciseCoverage', { callCount: false, detailed: false });
    attempt(session, 'Profiler.stopPreciseCoverage');
}

function begin(session, counts, correcting, listed) {
    post(session, 'Profiler.enable');
    if (listed !== null) list(session, listed);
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

function onDisk(file) {
    try {
        const stats = isAbsolute(file) ? statSync(file) : null;
        if (!stats?.isFile() || stats.size > LARGEST_SOURCE) return null;
        return readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
    } catch {
        return null;
    }
}

export function debuggerReaders(session) {
    attempt(session, 'Debugger.enable');
    return {
        source: (scriptId) => attempt(session, 'Debugger.getScriptSource', { scriptId })?.scriptSource ?? null,
        lastLine: (scriptId, lineNumber, columnNumber) => {
            const start = { scriptId, lineNumber, columnNumber };
            const found = attempt(session, 'Debugger.getPossibleBreakpoints', { start, restrictToFunction: true });
            const last = found && found.locations.length < MOST_BREAKPOINTS ? found.locations.at(-1) : null;
            return last ? last.lineNumber + 1 : null;
        },
    };
}

function diskReaders() {
    return { source: (scriptId, file) => onDisk(file), lastLine: () => null };
}

export function createRecorder({ outputDir, counts, label }) {
    const covered = !counts && Boolean(process.env.NODE_V8_COVERAGE);
    const correcting = !counts && !covered;
    let session = null;
    let kept = null;
    const listed = new Map();

    const release = (used) => {
        if (covered) kept = used;
        else used.disconnect();
    };

    return {
        get recording() {
            return session !== null;
        },
        start(atLaunch) {
            const next = kept ?? connect();
            try {
                begin(next, counts, correcting, atLaunch ? null : listed);
            } catch (error) {
                if (correcting && !atLaunch) recompile(next);
                release(next);
                throw error;
            }
            session = next;
        },
        stop(ending) {
            const current = session;
            session = null;
            try {
                const { profile: cpu } = post(current, 'Profiler.stop');
                const { profile: heap } = post(current, 'HeapProfiler.stopSampling');
                let coverage = null;
                if (counts) {
                    coverage = post(current, 'Profiler.takePreciseCoverage').result;
                    post(current, 'Profiler.stopPreciseCoverage');
                    listFunctions(listed, coverage);
                }
                list(current, listed);
                const readers = covered || (ending && !counts) ? diskReaders() : debuggerReaders(current);
                const created = Date.now();
                const profile = buildProfile({ cpu, heap, coverage, listed, ...readers });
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
                if (correcting && !ending) recompile(current);
                release(current);
            }
        },
    };
}
