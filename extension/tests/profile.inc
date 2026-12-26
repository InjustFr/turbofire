<?php
function profile(string $code, array $ini = [], bool $trace = true, ?string $mode = null, ?string &$errors = null): ?array
{
    $dir = sys_get_temp_dir() . '/turbofire-test-' . bin2hex(random_bytes(6));
    $script = $dir . '.php';
    file_put_contents($script, "<?php\n" . $code);
    $extension = dirname(__DIR__) . '/modules/turbofire.so';
    $command = [PHP_BINARY, '-n', '-d', "extension=$extension", '-d', "turbofire.output_dir=$dir"];
    foreach ($ini as $key => $value) {
        array_push($command, '-d', "$key=$value");
    }
    $env = ['TURBOFIRE_TRACE' => $trace ? '1' : '0'] + array_diff_key(getenv(), ['TURBOFIRE_MODE' => 1]);
    if ($mode !== null) {
        $env['TURBOFIRE_MODE'] = $mode;
    }
    $log = $dir . '.log';
    $process = proc_open([...$command, $script], [1 => ['file', $log, 'a'], 2 => ['file', $log, 'a']], $pipes, null, $env);
    proc_close($process);
    $errors = file_get_contents($log);
    unlink($log);
    $files = glob("$dir/*.json");
    if (count($files) > 1) {
        throw new Exception(count($files) . ' profiles');
    }
    $profile = $files ? json_decode(file_get_contents($files[0]), true, 512, JSON_THROW_ON_ERROR) : null;
    if ($files && (fileperms($files[0]) & 0777) !== 0600) {
        throw new Exception('the profile is not 0600');
    }
    array_map('unlink', $files);
    is_dir($dir) && rmdir($dir);
    unlink($script);
    return $profile;
}

function edges(array $profile): array
{
    $name = fn (int $node) => $node < 0 ? 'root' : preg_replace('/^include .*/', 'main', $profile['functions'][$profile['nodes'][$node][1]][0]);
    $edges = [];
    foreach ($profile['nodes'] as $index => $node) {
        $edges[] = $name($node[0]) . ' > ' . $name($index) . ' x' . $node[2];
    }
    return $edges;
}

function sample(string $code, array $ini = [], ?string &$errors = null): array
{
    $busy = 'function spin(int $ms): void { $end = hrtime(true) + $ms * 1_000_000; while (hrtime(true) < $end); } ';
    $p = profile($busy . $code, $ini, mode: 'sample', errors: $errors) ?? throw new Exception("no profile: $errors");
    if ($p['mode'] !== 'sample' || $p['time'] !== $p['outside'][0] + array_sum(array_column($p['nodes'], 2))) {
        throw new Exception('the sample does not add up');
    }
    return $p;
}

function paths(array $profile): array
{
    $paths = $times = [];
    foreach ($profile['nodes'] as $i => [$parent, $function, $time]) {
        $name = preg_replace('/^include .*/', 'main', $profile['functions'][$function][0]);
        $paths[$i] = $parent < 0 ? $name : "$paths[$parent]>$name";
        $times[$paths[$i]] = $time;
    }
    return $times;
}

function under(array $profile, string $path): float
{
    $total = 0;
    foreach (paths($profile) as $found => $time) {
        if (str_contains(">$found>", ">$path>")) {
            $total += $time;
        }
    }
    return $total / 1e6;
}

function check(string $what, bool $holds, mixed $seen = null): void
{
    echo $holds ? 'ok' : 'WRONG ' . json_encode($seen), " $what\n";
}
