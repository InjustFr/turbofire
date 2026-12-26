<?php
declare(strict_types=1);

function fail(string $reason): never
{
    fwrite(STDERR, "$reason\n");
    exit(1);
}

const FUNCTIONS = 6;
[$programs, $seed] = [(int) ($argv[1] ?? 40), (int) ($argv[2] ?? 1)];
$extension = realpath(__DIR__ . '/../extension/modules/turbofire.so') ?: fail("build the extension first");

function body(int $depth, array $path, array &$truth, int &$budget): string
{
    $code = '';
    for ($i = mt_rand(0, $depth > 5 ? 0 : 3); $i > 0 && $budget > 0; $i--) {
        $budget--;
        $name = 'f' . mt_rand(1, FUNCTIONS);
        $times = mt_rand(1, 4);
        $kind = mt_rand(0, 9);
        $inner = [...$path, $name];
        $children = [];
        $nested = body($depth + 1, $inner, $children, $budget);
        $key = implode('>', $inner);
        $throws = $kind < 2 ? 'throw new LogicException;' : '';
        $children[$key] = ($children[$key] ?? 0) + 1;
        if ($throws) {
            $children["$key>Exception::__construct"] = ($children["$key>Exception::__construct"] ?? 0) + 1;
        }
        foreach ($children as $child => $calls) {
            $truth[$child] = ($truth[$child] ?? 0) + $calls * $times;
        }
        $call = "$name(function () { $nested $throws });";
        $code .= "for (\$i = 0; \$i < $times; \$i++) { try { $call } catch (LogicException) {} }\n";
    }
    return $code;
}

function run(string $script, string $extension, bool $trace, string $dir): string
{
    $process = proc_open([PHP_BINARY, '-n', '-d', "extension=$extension", '-d', "turbofire.output_dir=$dir", $script], [1 => ['pipe', 'w']], $pipes, null, ['TURBOFIRE_TRACE' => $trace ? '1' : '0']);
    $output = stream_get_contents($pipes[1]);
    proc_close($process) === 0 || fail("program failed: $script\n$output");
    return $output;
}

function paths(array $profile): array
{
    $paths = $found = [];
    foreach ($profile['nodes'] as $i => [$parent, $function, $calls]) {
        $name = $profile['functions'][$function][0];
        $above = $parent < 0 ? '' : $paths[$parent];
        $paths[$i] = str_starts_with($name, 'include ') || str_starts_with($name, '{closure') ? $above : ($above === '' ? $name : "$above>$name");
        if ($paths[$i] !== $above) {
            $found[$paths[$i]] = ($found[$paths[$i]] ?? 0) + $calls;
        }
    }
    ksort($found);
    return $found;
}

$dir = sys_get_temp_dir() . '/turbofire-accuracy-' . bin2hex(random_bytes(4));
$calls = $nodes = $wrong = 0;
for ($program = 0; $program < $programs; $program++) {
    mt_srand($seed + $program);
    $truth = [];
    $budget = 40;
    $code = "<?php\n";
    foreach (range(1, FUNCTIONS) as $i) {
        $code .= "function f$i(Closure \$body): void { \$body(); }\n";
    }
    $code .= body(0, [], $truth, $budget);
    $script = "$dir.php";
    file_put_contents($script, $code);
    run($script, $extension, true, $dir);
    $profile = json_decode(file_get_contents(glob("$dir/*.json")[0]), true, 512, JSON_THROW_ON_ERROR);
    array_map(unlink(...), glob("$dir/*.json"));
    ksort($truth);
    $found = paths($profile);
    $sum = fn (int $column) => array_sum(array_column($profile['nodes'], $column)) + $profile['outside'][$column - 3];
    if ($found != $truth || $sum(3) !== $profile['time'] || min([0, ...array_column($profile['nodes'], 3)]) < 0) {
        $wrong++;
        echo 'seed ', $seed + $program, ': ', json_encode(['expected' => array_diff_assoc($truth, $found), 'found' => array_diff_assoc($found, $truth), 'time' => $profile['time'] - $sum(3)]), "\n";
    }
    $calls += array_sum($truth);
    $nodes += count($truth);
}
printf("call counts: %d random programs, %d call paths, %s calls, %d programs wrong\n", $programs, $nodes, number_format($calls), $wrong);

$sizes = [1_000, 100_000, 3_000_000, 50_000_000];
foreach ($sizes as $size) {
    file_put_contents($script, '<?php function keep(int $n): string { return str_repeat("x", $n); } $kept = [0]; $kept[] = 0; $start = memory_get_usage(); $value = keep(' . $size . '); $end = memory_get_usage(); echo $end - $start;');
    $php = (int) run($script, $extension, false, $dir);
    run($script, $extension, true, $dir);
    $profile = json_decode(file_get_contents(glob("$dir/*.json")[0]), true);
    array_map(unlink(...), glob("$dir/*.json"));
    $ours = 0;
    foreach ($profile['nodes'] as [, $function, , , $memory]) {
        $ours += in_array($profile['functions'][$function][0], ['keep', 'str_repeat'], true) ? $memory : 0;
    }
    $wrong += $ours === $php ? 0 : 1;
    printf("memory: PHP says %s bytes, Turbofire says %s\n", number_format($php), number_format($ours));
}

foreach ([200, 1_000, 5_000, 20_000] as $micro) {
    file_put_contents($script, '<?php function spin(int $ns): void { $end = hrtime(true) + $ns; while (hrtime(true) < $end); } $t = 0; for ($i = 0; $i < 10; $i++) { $s = hrtime(true); spin(' . $micro * 1000 . '); $t += hrtime(true) - $s; } echo $t;');
    $errors = [];
    for ($run = 0; $run < 5; $run++) {
        $php = (int) run($script, $extension, true, $dir);
        $profile = json_decode(file_get_contents(glob("$dir/*.json")[0]), true);
        array_map(unlink(...), glob("$dir/*.json"));
        $ours = 0;
        foreach ($profile['nodes'] as $i => [$parent, $function, , $time]) {
            $name = $profile['functions'][$function][0];
            $ours += $name === 'spin' || ($parent >= 0 && $profile['functions'][$profile['nodes'][$parent][1]][0] === 'spin') ? $time : 0;
        }
        $errors[] = abs($ours - $php) / $php * 100;
    }
    sort($errors);
    $wrong += $errors[2] > 1 ? 1 : 0;
    printf("time: 10 x %d us, 5 runs, difference from PHP's clock %.3f%% (median), %.3f%% (worst)\n", $micro, $errors[2], $errors[4]);
}
unlink($script);
is_dir($dir) && rmdir($dir);
exit($wrong ? 1 : 0);
