#!/usr/bin/env -S node --experimental-strip-types --disable-warning=ExperimentalWarning
import { parseArgs } from 'node:util';
import { report } from './report.ts';
import { run } from './run.ts';
import { visible } from './text.ts';

const USAGE = `Usage:
  turbofire run <script.php> [args]   trace a PHP script; every argument after it goes to the script
  turbofire report <profile> [options]
                                      print a summary of a profile
      --json                          print it as JSON
      --limit <n>                     lines in each ranking (default 10)
  turbofire --help
`;

class UsageError extends Error {}

function help(): number {
    process.stdout.write(USAGE);
    return 0;
}

function runCommand(args: string[]): Promise<number> | number {
    if (args[0] === '--help' || args[0] === '-h') return help();
    const separated = args[0] === '--';
    const [script, ...rest] = separated ? args.slice(1) : args;
    if (script === undefined) throw new UsageError('run needs a script');
    if (!separated && script.startsWith('-')) throw new UsageError(`unknown option ${script}`);
    return run(script, rest);
}

function reportCommand(args: string[]): number {
    const { values, positionals } = parse(args);
    if (values.help === true) return help();
    const [path, extra] = positionals;
    if (path === undefined) throw new UsageError('report needs a profile');
    if (extra !== undefined) throw new UsageError(`unexpected argument ${extra}`);
    const limit = values.limit ?? '10';
    if (!/^\d+$/.test(limit) || !Number.isSafeInteger(Number(limit)) || Number(limit) < 1) {
        throw new UsageError('--limit needs a whole number of at least 1');
    }
    return report(path, Number(limit), values.json === true);
}

function parse(args: string[]) {
    try {
        return parseArgs({
            args,
            allowPositionals: true,
            options: { json: { type: 'boolean' }, limit: { type: 'string' }, help: { type: 'boolean', short: 'h' } },
        });
    } catch (error) {
        throw new UsageError((error as Error).message.replaceAll('\n', ' '));
    }
}

async function main([command, ...args]: string[]): Promise<number> {
    if (command === '--help' || command === '-h') return help();
    if (command === 'run') return runCommand(args);
    if (command === 'report') return reportCommand(args);
    throw new UsageError(command === undefined ? 'no command' : `unknown command ${command}`);
}

process.stdout.on('error', (error: NodeJS.ErrnoException) => {
    if (error.code !== 'EPIPE') throw error;
});

try {
    process.exitCode = await main(process.argv.slice(2));
} catch (error) {
    if (!(error instanceof UsageError)) throw error;
    process.stderr.write(`turbofire: ${visible(error.message)}\n\n${USAGE}`);
    process.exitCode = 2;
}
