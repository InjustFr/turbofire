<?php
$vendor = getenv('BENCH_VENDOR') ?: exit(75);
require "$vendor/autoload.php";
$parser = (new PhpParser\ParserFactory())->createForHostVersion();
$printer = new PhpParser\PrettyPrinter\Standard();
foreach (array_slice(glob("$vendor/nikic/php-parser/lib/PhpParser/{*,Node/*,Builder/*}.php", GLOB_BRACE), 0, 60) as $file) {
    $printer->prettyPrint($parser->parse(file_get_contents($file)));
}
