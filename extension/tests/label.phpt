--TEST--
A traced script is labelled by its path, whatever REQUEST_URI the environment has
--EXTENSIONS--
turbofire
--FILE--
<?php
require __DIR__ . '/profile.inc';
putenv('REQUEST_URI=/slow-page');
var_dump(str_ends_with(profile('strrev("a");')['label'], '.php'));
--EXPECT--
bool(true)
