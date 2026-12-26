const names = ['Ada', 'Grace', 'Alan', 'Edsger', 'Barbara', 'Donald'];

function order(id) {
    const lines = Array.from({ length: 1 + (id % 5) }, (_, n) => ({ price: ((id * 31 + n * 17) % 500) + 1, quantity: 1 + (n % 3) }));
    return { id, customer: names[id % names.length], lines };
}

const total = ({ lines }) => lines.reduce((sum, line) => sum + line.price * line.quantity, 0);
const render = (entry) => `<tr><td>${entry.id}</td><td>${entry.customer}</td><td>${(total(entry) / 100).toFixed(2)}</td></tr>`;

let size = 0;
for (let round = 0; round < 20; round++) {
    const orders = Array.from({ length: 10_000 }, (_, id) => order(id + round));
    orders.sort((a, b) => total(b) - total(a) || a.customer.localeCompare(b.customer));
    size += JSON.stringify(JSON.parse(JSON.stringify(orders))).length + orders.map(render).join('').length;
}
process.stdout.write(`${size}\n`);
