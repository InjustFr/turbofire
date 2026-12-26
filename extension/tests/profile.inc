<?php
function profile(string $code, array $ini = [], bool $trace = true): ?array
{
    $dir = sys_get_temp_dir() . '/turbofire-test-' . bin2hex(random_bytes(6));
    $script = $dir . '.php';
    file_put_contents($script, "<?php\n" . $code);
    $extension = dirname(__DIR__) . '/modules/turbofire.so';
    $command = [PHP_BINARY, '-n', '-d', "extension=$extension", '-d', "turbofire.output_dir=$dir"];
    foreach ($ini as $key => $value) {
        array_push($command, '-d', "$key=$value");
    }
    $env = ['TURBOFIRE_TRACE' => $trace ? '1' : '0'] + getenv();
    $process = proc_open([...$command, $script], [1 => ['file', '/dev/null', 'w'], 2 => ['file', '/dev/null', 'w']], $pipes, null, $env);
    proc_close($process);
    $files = glob("$dir/*.json");
    $profile = $files ? json_decode(file_get_contents($files[0]), true, 512, JSON_THROW_ON_ERROR) : null;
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
