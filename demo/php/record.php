<?php
$path = $argv[1] ?? '/slow';
$before = glob('/tmp/turbofire/*.json');
$context = stream_context_create(['http' => ['header' => 'X-Turbofire: ' . getenv('TURBOFIRE_TOKEN')]]);
echo file_get_contents("http://127.0.0.1:8000$path", false, $context);
foreach (array_diff(glob('/tmp/turbofire/*.json'), $before) as $profile) {
    echo "Profile: $profile\n";
}
