--TEST--
The mode picks a trace or a sample, and a sample counts no calls and no memory
--EXTENSIONS--
turbofire
--SKIPIF--
<?php if (PHP_VERSION_ID < 80500 && !is_file(ini_get('extension_dir') . '/opcache.so')) die('skip no opcache'); ?>
--FILE--
<?php
require __DIR__ . '/profile.inc';
foreach (['absent' => null, 'empty' => '', 'trace' => 'trace'] as $label => $mode) {
    check("$label mode traces", profile('strrev("a");', mode: $mode)['mode'] === 'trace');
}
check('a mode alone records nothing', profile('strrev("a");', trace: false, mode: 'sample') === null);
$p = profile('echo "ran";', mode: 'S3cret', errors: $errors);
check('an unknown mode records nothing, runs and says which modes exist', $p === null && str_contains($errors, 'ran') && str_contains($errors, 'expected trace or sample') && !str_contains($errors, 'S3cret'), $errors);
$p = sample('function work(string $secret) { spin(30); } work("hidden");');
check('the header of a PHP sample', [$p['format'], $p['runtime'], $p['timeInterval'], $p['memoryInterval'], $p['counts'], $p['idle'], $p['droppedSamples'], $p['outside'][1]] === ['turbofire/1', 'php', 1000000, null, false, null, 0, null], $p);
check('no calls and no memory', array_unique(array_column($p['functions'], 3)) === [null] && array_unique(array_column($p['nodes'], 3)) === [null], $p);
check('no argument in the profile', !str_contains(json_encode($p), 'hidden'));
$p = profile('', mode: 'sample');
check('a program that ends before any sample is all outside', $p['nodes'] === [] && $p['functions'] === [] && $p['outside'][0] === $p['time'], $p);
$jit = ['opcache.jit' => 'function', 'opcache.jit_buffer_size' => '16M'] + (PHP_VERSION_ID < 80500 && is_file(ini_get('extension_dir') . '/opcache.so') ? ['zend_extension' => 'opcache'] : []);
$p = profile('echo "ran";', ['opcache.enable_cli' => 1] + $jit, mode: 'sample', errors: $errors);
check('the function JIT is refused and the program runs', $p === null && str_contains($errors, 'ran') && str_contains($errors, 'function JIT'), $errors);
foreach (['opcache.enable_cli', 'opcache.enable'] as $off) {
    check("the function JIT is no concern with $off=0", profile('', [$off => 0] + $jit + ['opcache.enable_cli' => 1], mode: 'sample', errors: $errors) !== null, $errors);
}
--EXPECT--
ok absent mode traces
ok empty mode traces
ok trace mode traces
ok a mode alone records nothing
ok an unknown mode records nothing, runs and says which modes exist
ok the header of a PHP sample
ok no calls and no memory
ok no argument in the profile
ok a program that ends before any sample is all outside
ok the function JIT is refused and the program runs
ok the function JIT is no concern with opcache.enable_cli=0
ok the function JIT is no concern with opcache.enable=0
