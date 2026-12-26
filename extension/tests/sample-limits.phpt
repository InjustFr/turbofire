--TEST--
A sample keeps the innermost frames and says what did not fit
--EXTENSIONS--
turbofire
--FILE--
<?php
require __DIR__ . '/profile.inc';
$p = sample('function down(int $n) { if ($n === 0) { spin(200); return; } down($n - 1); } down(50_000);');
$longest = max(array_map(fn ($path) => substr_count($path, '>') + 1, array_keys(paths($p))));
check('a deep stack keeps its innermost 1024 frames', $longest === 1024 && !str_starts_with(array_key_last(paths($p)), 'main') && under($p, 'spin') > 120, [$longest, $p['time']]);
$p = sample('function b() { spin(200); } function a() { b(); } a();', ['turbofire.max_nodes' => 3]);
check('a sample that does not fit goes to its closest caller', array_keys(paths($p)) === ['main', 'main>a'] && under($p, 'main>a') > 120 && $p['droppedSamples'] > 0, $p);
--EXPECT--
ok a deep stack keeps its innermost 1024 frames
ok a sample that does not fit goes to its closest caller
