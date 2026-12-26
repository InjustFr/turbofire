--TEST--
Nothing is written unless a trace is requested
--EXTENSIONS--
turbofire
--FILE--
<?php
require __DIR__ . '/profile.inc';
var_dump(profile('strrev("a");', trace: false));
--EXPECT--
NULL
