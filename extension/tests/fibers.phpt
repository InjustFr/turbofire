--TEST--
Each fiber keeps its own stack
--EXTENSIONS--
turbofire
--FILE--
<?php
require __DIR__ . '/profile.inc';
echo implode("\n", edges(profile('function a() {} function b() {} function body() { a(); Fiber::suspend(); a(); } $f = new Fiber("body"); $f->start(); b(); $f->resume(); b();')));
--EXPECT--
root > main x1
main > Fiber::__construct x1
main > Fiber::start x1
Fiber::start > body x1
body > a x2
body > Fiber::suspend x1
main > b x2
main > Fiber::resume x1
