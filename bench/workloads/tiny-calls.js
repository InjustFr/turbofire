const fib = (n) => (n < 2 ? n : fib(n - 1) + fib(n - 2));
process.stdout.write(`${fib(35)}\n`);
