--TEST--
A recording that ends with little memory left is still saved as a whole profile
--EXTENSIONS--
turbofire
--FILE--
<?php
require __DIR__ . '/profile.inc';
$many = '$long = str_repeat("n", 2000); for ($i = 0; $i < 3000; $i++) { eval("function f{$long}$i(){}"); "f{$long}$i"(); } ';
$fill = '$kept = []; while (memory_get_usage() < 12_000_000) $kept[] = str_repeat("x", 10000); ';
$whole = fn (?array $p) => $p && count(preg_grep('/^fn+\d+$/', array_column($p['functions'], 0))) === 3000
    && !in_array('', array_column($p['functions'], 1), true);
$limit = ['memory_limit' => '16M'];

$p = profile($many . $fill . 'echo "done";', $limit, errors: $errors);
check('a trace that ends near the limit', $whole($p), $errors);
check('the output is untouched', $errors === 'done', $errors);

$p = profile($many . '$kept = []; while (true) $kept[] = str_repeat("x", 10000);', $limit, errors: $errors);
check('the script runs out of memory', str_contains($errors, 'Allowed memory size') && !str_contains($errors, 'turbofire:'), $errors);
check('a trace of a script out of memory', $whole($p), $errors);

$long = str_repeat('n', 2000);
$spin = '$long = str_repeat("n", 2000); for ($i = 0; $i < 3000; $i++) { eval("function f{$long}$i(){ spin(1); }"); "f{$long}$i"(); } ';
$p = sample($spin . $fill . 'echo "done";', $limit, $errors);
check('a sample that ends near the limit', count($p['functions']) > 1000 && !in_array('', array_column($p['functions'], 0), true), count($p['functions']));
?>
--EXPECT--
ok a trace that ends near the limit
ok the output is untouched
ok the script runs out of memory
ok a trace of a script out of memory
ok a sample that ends near the limit
