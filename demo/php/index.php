<?php
function vatRate(string $country): int
{
    return $country === 'BE' ? 21 : 20;
}

function totalAskingTheRateOfEachLine(int $lines): int
{
    $total = 0;
    for ($line = 0; $line < $lines; $line++) {
        $total += (100 + $line % 900) * (100 + vatRate($line % 4 ? 'FR' : 'BE'));
    }
    return $total;
}

function totalAskingEachRateOnce(int $lines): int
{
    $rates = ['FR' => vatRate('FR'), 'BE' => vatRate('BE')];
    $total = 0;
    for ($line = 0; $line < $lines; $line++) {
        $total += (100 + $line % 900) * (100 + $rates[$line % 4 ? 'FR' : 'BE']);
    }
    return $total;
}

$pages = [
    '/slow' => ['totalAskingTheRateOfEachLine', 'This slow page asks for the VAT rate again on each of its 20000 lines.'],
    '/fixed' => ['totalAskingEachRateOnce', 'This fixed page asks for each VAT rate once, then reuses it.'],
];
$page = $pages[explode('?', $_SERVER['REQUEST_URI'])[0]] ?? null;
header('Content-Type: text/plain; charset=utf-8');
if ($page === null) {
    http_response_code(404);
    echo "Ask for /slow or /fixed.\n";
    return;
}
[$total, $sentence] = $page;
echo 'Total with VAT of 20000 order lines, in cents: ', $total(20000), "\n", $sentence, "\n";
