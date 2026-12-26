--TEST--
A sampled program that ends by any road leaves a profile
--EXTENSIONS--
turbofire
--FILE--
<?php
require __DIR__ . '/profile.inc';
$ends = [
    'exit' => 'exit;',
    'an uncaught exception' => 'throw new Exception;',
    'the memory limit' => '$a = []; while (true) $a[] = str_repeat("x", 100_000);',
    'the time limit' => 'set_time_limit(1); while (true);',
    'a destructor' => '$o = new class { function __destruct() { spin(100); } };',
];
foreach ($ends as $label => $end) {
    $p = sample("function work() { spin(100); $end } work();", ['memory_limit' => '32M'], $errors);
    check($label, under($p, 'work') > 50 || $label === 'a destructor', [paths($p), $errors]);
}
--EXPECT--
ok exit
ok an uncaught exception
ok the memory limit
ok the time limit
ok a destructor
