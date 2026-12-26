--TEST--
A sample charges the function that spends the time
--EXTENSIONS--
turbofire
--FILE--
<?php
require __DIR__ . '/profile.inc';
$p = sample('function shared(int $ms) { spin($ms); } function often() { shared(300); } function rare() { shared(100); } often(); rare();');
$often = under($p, 'often>shared');
$rare = under($p, 'rare>shared');
check('each caller has its share', $often > 200 && $rare > 60 && $often > 2 * $rare, paths($p));

$p = sample('function after() {} function before() { usleep(200_000); after(); } before();');
$builtin = PHP_VERSION_ID >= 80400 ? under($p, 'before>usleep') : under($p, 'before') - under($p, 'after');
check('a long built-in call is charged to it, or to its caller on 8.3', $builtin > 180 && under($p, 'after') < 20, paths($p));

$p = sample('function copier(string $s) { $c = $s; $c[0] = "b"; } function innocent() {} function run(string $s) { for ($i = 0; $i < 100; $i++) { copier($s); innocent(); } } run(str_repeat("a", 30_000_000));');
check('a function called after a long copy is not charged for it', under($p, 'run') > 50 && under($p, 'innocent') < under($p, 'run') / 5, paths($p));

$p = sample('function copier(string $s) { $c = $s; $c[0] = "b"; } function innocent() { do { $x = 1; } while ($x < 1); } function run(string $s) { for ($i = 0; $i < 100; $i++) { copier($s); innocent(); } } run(str_repeat("a", 30_000_000));');
check('nor is one that starts with its loop', under($p, 'run') > 50 && under($p, 'innocent') < under($p, 'run') / 5, paths($p));

$p = sample('function dowhile() { do { $i = ($i ?? 0) + 1; } while ($i < 8_000_000); } function forever() { for (;;) { $n = ($n ?? 0) + 1; if ($n > 8_000_000) return; } } function withArgument(int $n) { do { $n--; } while ($n > 0); $done = true; } function caller() { dowhile(); forever(); withArgument(8_000_000); } $s = hrtime(true); caller();');
$all = under($p, 'caller');
$inside = under($p, 'dowhile') + under($p, 'forever') + under($p, 'withArgument');
check('a function that starts with its loop is charged', under($p, 'dowhile') > 3 && under($p, 'forever') > 3 && under($p, 'withArgument') > 3 && $inside > 0.9 * $all, paths($p));

$p = sample('function scan(int $n) { do { if ($n < 0) { $msg = "negative"; } $n = $n + 1 - 1 + 1 - 1 + 1 - 1 + 1 - 1 + 1 - 1 + 1 - 1 + 1 - 1 + 1 - 1 - 1; } while ($n > 0); } function caller() { scan(8_000_000); } caller();');
check('so is one whose loop only assigns under a condition', under($p, 'scan') > 3 && under($p, 'scan') > 0.9 * under($p, 'caller'), paths($p));

$p = sample('function inFiber() { spin(150); Fiber::suspend(); spin(150); } function between() { spin(200); } function driver() { $f = new Fiber("inFiber"); $f->start(); between(); $f->resume(); } driver();');
check('a fiber is charged under what started or resumed it', under($p, 'driver>Fiber::start>inFiber') > 100 && under($p, 'driver>Fiber::resume>inFiber') > 100 && under($p, 'driver>between') > 140 && under($p, 'inFiber>between') == 0 && !preg_grep('/>main/', array_keys(paths($p))), paths($p));

$p = sample('function deep() { spin(50); throw new Exception; } function middle() { deep(); } function later() { spin(250); } try { middle(); } catch (Exception) {} later();');
check('a function left by an exception gets no later time', under($p, 'middle') < 150 && under($p, 'main>later') > 160 && under($p, 'middle>later') == 0, paths($p));
--EXPECT--
ok each caller has its share
ok a long built-in call is charged to it, or to its caller on 8.3
ok a function called after a long copy is not charged for it
ok nor is one that starts with its loop
ok a function that starts with its loop is charged
ok so is one whose loop only assigns under a condition
ok a fiber is charged under what started or resumed it
ok a function left by an exception gets no later time
