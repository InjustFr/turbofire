import { createServer } from 'node:http';

const POSITION = 35;

function fibonacciByRecomputingEverything(position) {
    if (position < 2) return position;
    return fibonacciByRecomputingEverything(position - 1) + fibonacciByRecomputingEverything(position - 2);
}

function fibonacciByAddingOnce(position) {
    let [current, next] = [0, 1];
    for (let step = 0; step < position; step++) [current, next] = [next, current + next];
    return current;
}

const PAGES = {
    '/slow': [fibonacciByRecomputingEverything, 'This slow page computes the same smaller numbers again millions of times.'],
    '/fixed': [fibonacciByAddingOnce, 'This fixed page adds each number once.'],
};

createServer((request, response) => {
    const page = PAGES[request.url.split('?')[0]];
    response.setHeader('Content-Type', 'text/plain; charset=utf-8');
    if (page === undefined) {
        response.statusCode = 404;
        response.end('Ask for /slow or /fixed.\n');
        return;
    }
    const [fibonacci, sentence] = page;
    response.end(`Fibonacci number ${POSITION}: ${fibonacci(POSITION)}\n${sentence}\n`);
}).listen(8001, '0.0.0.0');
