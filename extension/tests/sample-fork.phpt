--TEST--
Signals still arrive and a forked child writes no profile
--EXTENSIONS--
turbofire
--SKIPIF--
<?php if (!function_exists('pcntl_fork') || !function_exists('posix_kill')) die('skip pcntl and posix needed'); ?>
--FILE--
<?php
require __DIR__ . '/profile.inc';
$p = sample('function work() { spin(200); } $hits = 0; pcntl_async_signals(true); pcntl_signal(SIGUSR1, function () use (&$hits) { $hits++; }); posix_kill(getmypid(), SIGUSR1); work(); echo "hits $hits\n"; $pid = pcntl_fork(); if ($pid === 0) { spin(50); echo "child done\n"; exit; } pcntl_waitpid($pid, $status); echo "status $status\n"; work();', is_file(ini_get('extension_dir') . '/pcntl.so') ? ['extension' => 'pcntl'] : [], errors: $output);
check('a signal is handled', str_contains($output, 'hits 1'), $output);
check('the child ends normally', str_contains($output, 'child done') && str_contains($output, 'status 0'), $output);
check('the only profile is the whole parent', under($p, 'work') > 300, paths($p));
--EXPECT--
ok a signal is handled
ok the child ends normally
ok the only profile is the whole parent
