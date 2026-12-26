<?php
declare(strict_types=1);

function fail(string $reason): never
{
    fwrite(STDERR, "$reason\n");
    exit(1);
}
$rounds = (int) ($argv[1] ?? 15);
$extension = realpath(__DIR__ . '/../extension/modules/turbofire.so') ?: fail("build the extension first");
$dir = sys_get_temp_dir() . '/turbofire-bench-' . bin2hex(random_bytes(4));
$load = ['-d', "extension=$extension", '-d', "turbofire.output_dir=$dir"];
$modes = ['off' => [[], []], 'installed' => [$load, []], 'armed' => [$load, ['TURBOFIRE_TRACE' => '0']], 'tracing' => [$load, ['TURBOFIRE_TRACE' => '1']], 'sampling' => [$load, ['TURBOFIRE_TRACE' => '1', 'TURBOFIRE_MODE' => 'sample']]];
$counts = PHP_OS_FAMILY === 'Darwin';
$run = function (string $workload, string $mode) use ($modes, $counts): ?array {
    [$options, $env] = $modes[$mode];
    $before = getrusage(1);
    $process = proc_open([...($counts ? ['/usr/bin/time', '-l'] : []), PHP_BINARY, '-n', '-d', 'memory_limit=-1', '-d', 'opcache.enable_cli=1', '-d', 'error_reporting=0', ...$options, $workload], [1 => ['file', '/dev/null', 'w'], 2 => ['pipe', 'w']], $pipes, null, $env + array_diff_key(getenv(), ['TURBOFIRE_TRACE' => 1, 'TURBOFIRE_MODE' => 1]));
    $report = stream_get_contents($pipes[2]);
    if (proc_close($process) !== 0) { return null; }
    $after = getrusage(1);
    $cpu = 0;
    foreach (['ru_utime', 'ru_stime'] as $key) { $cpu += ($after["$key.tv_sec"] - $before["$key.tv_sec"]) * 1000 + ($after["$key.tv_usec"] - $before["$key.tv_usec"]) / 1000; }
    return ['cpu' => $cpu, 'instructions' => preg_match('/(\d+)\s+instructions retired/', $report, $found) ? $found[1] / 1e6 : null];
};
printf("PHP %s, %d interleaved rounds. Whole process, start-up and writing the profile included.\ncpu = fastest run in ms%s\n", PHP_VERSION, $rounds, $counts ? ', instr = median millions of instructions' : '');
$median = function (array $values): float { sort($values); return $values[intdiv(count($values), 2)]; };
foreach (glob(__DIR__ . '/workloads/*.php') as $workload) {
    $name = basename($workload, '.php');
    if ($run($workload, 'off') === null) { echo "$name skipped\n"; continue; }
    $times = [];
    for ($i = 0; $i < $rounds; $i++) {
        $order = array_keys($modes);
        shuffle($order);
        foreach ($order as $mode) { $times[$mode][] = $run($workload, $mode) ?? fail("$name failed in mode $mode"); }
    }
    $files = glob("$dir/*.json");
    foreach ($files as $file) {
        $profile = json_decode(file_get_contents($file), true);
        if ($profile['mode'] === 'trace') {
            $calls = array_sum(array_column($profile['nodes'], 2));
            break;
        }
    }
    array_map(unlink(...), $files);
    printf("\n%s, %s calls\n", $name, number_format($calls));
    foreach ($times as $mode => $_) { $cpu[$mode] = min(array_column($times[$mode], 'cpu')); $instructions[$mode] = $counts ? $median(array_column($times[$mode], 'instructions')) : null; }
    foreach (array_keys($modes) as $mode) {
        printf("  %-10s cpu %7.1f %+6.1f%%   %5.1f ns/call", $mode, $cpu[$mode], ($cpu[$mode] / $cpu['off'] - 1) * 100, ($cpu[$mode] - $cpu['off']) * 1e6 / $calls);
        echo $counts ? sprintf("   instr %8.1f %+6.1f%%\n", $instructions[$mode], ($instructions[$mode] / $instructions['off'] - 1) * 100) : "\n";
    }
}
rmdir($dir);
