--TEST--
An exception and exit close their frames
--EXTENSIONS--
turbofire
--SKIPIF--
<?php if (PHP_VERSION_ID < 80400) die('skip exit is a function since PHP 8.4'); ?>
--FILE--
<?php
require __DIR__ . '/profile.inc';
echo implode("\n", edges(profile('function bad() { throw new Exception; } function after() {} function stop() { exit; } try { bad(); } catch (Exception) {} after(); stop();')));
--EXPECT--
root > main x1
main > bad x1
bad > Exception::__construct x1
main > after x1
main > stop x1
stop > exit x1
