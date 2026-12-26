const path = process.argv[2] ?? '/slow';

async function control(action) {
    const answer = await fetch(`http://127.0.0.1:7226/${action}`, { method: 'POST', headers: { 'X-Turbofire': process.env.TURBOFIRE_TOKEN } });
    const text = (await answer.text()).trim();
    if (!answer.ok) throw new Error(text);
    return text;
}

await control('start');
try {
    process.stdout.write(await (await fetch(`http://127.0.0.1:8001${path}`)).text());
} finally {
    console.log(`Profile: ${await control('stop')}`);
}
