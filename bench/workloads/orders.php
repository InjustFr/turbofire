<?php
final class Order
{
    public function __construct(public readonly int $id, public readonly array $lines) {}
    public function total(): int { return array_sum(array_map(static fn (array $line): int => $line['cents'] * $line['quantity'], $this->lines)); }
}
function load(int $count): array
{
    mt_srand(7);
    $orders = [];
    for ($id = 0; $id < $count; $id++) {
        $lines = [];
        for ($i = 0; $i < 12; $i++) { $lines[] = ['cents' => mt_rand(100, 9000), 'quantity' => mt_rand(1, 5), 'label' => md5("$id-$i")]; }
        $orders[] = new Order($id, $lines);
    }
    return $orders;
}
function render(array $orders): string
{
    usort($orders, static fn (Order $a, Order $b): int => $b->total() <=> $a->total());
    $rows = '';
    foreach ($orders as $order) {
        $json = json_encode($order, JSON_THROW_ON_ERROR);
        $rows .= preg_replace('/"label":"([a-f0-9]+)"/', '<td>$1</td>', $json);
    }
    return hash('sha256', $rows);
}
for ($i = 0; $i < 5; $i++) { render(load(1000)); }
