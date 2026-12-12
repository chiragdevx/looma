import app, { initApp } from '../server/index.js';

let isInitialized = false;

export default async function handler(req, res) {
  let bootstrapDuration = 0;
  if (!isInitialized) {
    const started = performance.now();
    try {
      await initApp();
      isInitialized = true;
    } catch (err) {
      console.error('Vercel serverless init error:', err);
    }
    bootstrapDuration = performance.now() - started;
  }
  if (process.env.LOOMA_CLIENT_TEST_DATABASE === 'true') {
    res.setHeader('Server-Timing', `bootstrap;dur=${bootstrapDuration.toFixed(1)}`);
  }
  return app(req, res);
}
