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

function run(string $script, string $extension, bool $trace, string $dir, string $mode = 'trace'): string
{
    $process = proc_open([PHP_BINARY, '-n', '-d', "extension=$extension", '-d', "turbofire.output_dir=$dir", $script], [1 => ['pipe', 'w']], $pipes, null, ['TURBOFIRE_TRACE' => $trace ? '1' : '0', 'TURBOFIRE_MODE' => $mode]);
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
const SHARE_POINTS = 5;

function shares(array $profile, array $names): array
{
    $paths = [];
    $spent = array_fill_keys($names, 0);
    foreach ($profile['nodes'] as $i => [$parent, $function]) {
        $paths[$i] = [...($parent < 0 ? [] : $paths[$parent]), $profile['functions'][$function][0]];
        $time = $profile['nodes'][$i][$profile['mode'] === 'sample' ? 2 : 3];
        foreach ($names as $name) {
            $spent[$name] += array_diff(explode('>', $name), $paths[$i]) ? 0 : $time;
        }
    }
    return array_map(fn (int $time) => $time / $profile['time'] * 100, $spent);
}

function recorded(string $script, string $extension, string $dir, string $mode): array
{
    $output = run($script, $extension, true, $dir, $mode);
    $profile = json_decode(file_get_contents(glob("$dir/*.json")[0]), true);
    array_map(unlink(...), glob("$dir/*.json"));
    return [json_decode($output, true), $profile];
}

const CLOCK = <<<'P'
<?php
$spent = [];
function spin(int $ms): void { $end = hrtime(true) + $ms * 1_000_000; while (hrtime(true) < $end); }
function timed(string $name, Closure $work): void { global $spent; $start = hrtime(true); $work(); $spent[$name] = ($spent[$name] ?? 0) + hrtime(true) - $start; }
$begin = hrtime(true);

P;
const REPORT = <<<'P'

$total = hrtime(true) - $begin;
echo json_encode(array_map(fn ($time) => $time / $total * 100, $spent));
P;

$programs = [
    'unequal shares' => ['function large() { spin(60); } function middle() { spin(30); } function small() { spin(10); } for ($i = 0; $i < 12; $i++) { timed("large", large(...)); timed("middle", middle(...)); timed("small", small(...)); }', ['large' => 'large', 'middle' => 'middle', 'small' => 'small']],
    'two callers' => ['function work(int $ms) { spin($ms); } function often() { work(70); } function rare() { work(30); } for ($i = 0; $i < 11; $i++) { timed("often", often(...)); timed("rare", rare(...)); }', ['often' => 'often>work', 'rare' => 'rare>work']],
    'long built-in call' => ['function waits() { usleep(60_000); } function works() { spin(40); } for ($i = 0; $i < 11; $i++) { timed("waits", waits(...)); timed("works", works(...)); }', ['waits' => PHP_VERSION_ID >= 80400 ? 'waits>usleep' : 'waits', 'works' => 'works']],
    'fibers' => ['function inFiber() { while (true) { timed("inFiber", fn () => spin(30)); Fiber::suspend(); } } function outside() { spin(70); } $fiber = new Fiber(inFiber(...)); $fiber->start(); timed("outside", outside(...)); for ($i = 0; $i < 11; $i++) { $fiber->resume(); timed("outside", outside(...)); }', ['inFiber' => 'inFiber', 'outside' => 'outside']],
];
foreach ($programs as $label => [$code, $names]) {
    file_put_contents($script, CLOCK . $code . REPORT);
    [$truth, $profile] = recorded($script, $extension, $dir, 'sample');
    $found = shares($profile, array_values($names));
    foreach ($names as $name => $path) {
        $error = abs($found[$path] - $truth[$name]);
        $wrong += $error > SHARE_POINTS || $profile['time'] < 1e9 ? 1 : 0;
        printf("sampled, %s: %s had %.1f%% of %.2f s, Turbofire says %.1f%%\n", $label, $name, $truth[$name], $profile['time'] / 1e9, $found[$path]);
    }
}

$code = 'function leaf(int $x): int { return $x + 1; } function many() { $x = 0; for ($i = 0; $i < 10_000_000; $i++) { $x = leaf($x); } } function none() { $x = 0; for ($i = 0; $i < 40_000_000; $i++) { $x = $x + 1; } } for ($r = 0; $r < 8; $r++) { timed("many", many(...)); timed("none", none(...)); }';
file_put_contents($script, CLOCK . $code . REPORT);
$runs = [];
for ($i = 0; $i < 3; $i++) {
    $runs['off'][] = json_decode(shell_exec(escapeshellarg(PHP_BINARY) . ' -n ' . escapeshellarg($script)), true);
    foreach (['sample', 'trace'] as $mode) {
        [, $profile] = recorded($script, $extension, $dir, $mode);
        $runs[$mode][] = shares($profile, ['many', 'none']);
        $wrong += $profile['time'] < 1e9 ? 1 : 0;
    }
}
$median = function (array $values): float { sort($values); return $values[1]; };
foreach (['many', 'none'] as $name) {
    [$truth, $sampled, $traced] = array_map(fn (string $mode) => $median(array_column($runs[$mode], $name)), ['off', 'sample', 'trace']);
    $wrong += abs($sampled - $truth) > SHARE_POINTS ? 1 : 0;
    printf("tiny calls, median of 3: %s has %.1f%% without the extension, sampling says %.1f%%, tracing %.1f%%\n", $name, $truth, $sampled, $traced);
}
unlink($script);
is_dir($dir) && rmdir($dir);
exit($wrong ? 1 : 0);
