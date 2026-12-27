#!/usr/bin/env -S node --experimental-strip-types --disable-warning=ExperimentalWarning --max-old-space-size=8192 --max-semi-space-size=128
import { parseArgs, type ParseArgsOptionsConfig } from 'node:util';
import { reportComparison } from './compare.ts';
import { address, open } from './open.ts';
import { report } from './report.ts';
import { run } from './run.ts';
import { visible } from './text.ts';

const USAGE = `Usage:
  turbofire run <script.php> [args]   trace a PHP script; every argument after it goes to the script
  turbofire open [profile]            browse the profiles of /tmp/turbofire, or of the folder of this one,
                                      in the web interface; stop it with Ctrl+C
      --listen <IPv4 address>:<port>  listen there instead of a free port of 127.0.0.1. Only the Host
                                      127.0.0.1 is answered, with any port, but that is no password:
                                      whoever reaches the port can read the profiles. Meant for a
                                      container whose port is published on 127.0.0.1
  turbofire report <profile> [options]
                                      print a summary of a profile
  turbofire report --compare <before> <after> [options]
                                      print what changed between two profiles
      --json                          print it as JSON
      --limit <n>                     lines in each ranking (default 10)
  turbofire mcp [folder]              serve the profiles of a folder to an AI assistant (MCP over stdio)
  turbofire --help
`;

const REPORT_OPTIONS = {
    compare: { type: 'boolean' },
    json: { type: 'boolean' },
    limit: { type: 'string' },
    help: { type: 'boolean', short: 'h' },
} as const;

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

function openCommand(args: string[]): Promise<number> | number {
    const { values, positionals } = parse(args, { help: { type: 'boolean', short: 'h' }, listen: { type: 'string' } });
    if (values['help'] === true) return help();
    const [path, extra] = positionals;
    if (extra !== undefined) throw new UsageError(`unexpected argument ${extra}`);
    const given = values['listen'];
    const listen = typeof given === 'string' ? address(given) : undefined;
    if (listen === null) throw new UsageError('--listen needs <IPv4 address>:<port from 0 to 65535>');
    return open(path, listen);
}

function reportCommand(args: string[]): number {
    const { values, positionals } = parse(args, REPORT_OPTIONS);
    if (values.help === true) return help();
    const comparing = values.compare === true;
    const [path, second] = positionals;
    if (comparing && positionals.length !== 2) throw new UsageError('--compare needs two profiles: before and after');
    if (path === undefined) throw new UsageError('report needs a profile');
    const extra = positionals[comparing ? 2 : 1];
    if (extra !== undefined) throw new UsageError(`unexpected argument ${extra}`);
    const limit = values.limit ?? '10';
    if (!/^\d+$/.test(limit) || !Number.isSafeInteger(Number(limit)) || Number(limit) < 1) {
        throw new UsageError('--limit needs a whole number of at least 1');
    }
    const json = values.json === true;
    return comparing ? reportComparison(path, second as string, Number(limit), json) : report(path, Number(limit), json);
}

function parse<T extends ParseArgsOptionsConfig>(args: string[], options: T) {
    try {
        return parseArgs({ args, allowPositionals: true, options });
    } catch (error) {
        throw new UsageError((error as Error).message.replaceAll('\n', ' '));
    }
}

async function mcpCommand(args: string[]): Promise<number> {
    const { values, positionals } = parse(args, { help: { type: 'boolean', short: 'h' } });
    if (values.help === true) return help();
    const [folder, extra] = positionals;
    if (extra !== undefined) throw new UsageError(`unexpected argument ${extra}`);
    process.once('SIGTERM', () => process.exit(0));
    const { serve } = await import('./mcp.ts');
    return serve(folder);
}

async function main([command, ...args]: string[]): Promise<number> {
    if (command === '--help' || command === '-h') return help();
    if (command === 'run') return runCommand(args);
    if (command === 'open') return openCommand(args);
    if (command === 'report') return reportCommand(args);
    if (command === 'mcp') return mcpCommand(args);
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
