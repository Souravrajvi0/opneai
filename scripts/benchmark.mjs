import { createOpneai } from '../dist/index.js';
const opneai = createOpneai().fallback('benchmark');
const count = 1000;
const start = performance.now();
try {
  for (let i = 0; i < count; i++) {
    const response = await opneai.fetch(
      'https://api.openai.com/v1/chat/completions',
      {
        method: 'POST',
        body: JSON.stringify({
          model: 'benchmark',
          messages: [{ role: 'user', content: 'hi' }],
        }),
      },
    );
    if (response.status !== 200) throw new Error('Benchmark request failed');
    await response.text();
  }
  const ms = performance.now() - start;
  console.log(
    JSON.stringify(
      {
        requests: count,
        elapsedMs: Math.round(ms),
        requestsPerSecond: Math.round((count / ms) * 1000),
        historyEntries: opneai.callCount(),
      },
      null,
      2,
    ),
  );
} finally {
  opneai.stop();
}
