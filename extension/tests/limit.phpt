--TEST--
The node limit drops calls and says so
--EXTENSIONS--
turbofire
--FILE--
<?php
require __DIR__ . '/profile.inc';
$p = profile('function a() {} function b() {} a(); b(); b();', ['turbofire.max_nodes' => 3]);
echo implode("\n", edges($p)), "\n", $p['droppedCalls'];
--EXPECT--
root > main x1
main > a x1
2
