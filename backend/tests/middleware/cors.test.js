const express = require('express');
const request = require('supertest');
const { createCorsMiddleware } = require('../../middleware/cors');

const buildTestApp = (corsOrigin) => {
  const app = express();
  app.use(createCorsMiddleware(corsOrigin));
  app.get('/api/health', (req, res) => res.json({ status: 'ok' }));
  return app;
};

describe('CORS allowlist middleware', () => {
  test('allows configured Vercel origin (normalizing trailing slash)', async () => {
    const app = buildTestApp('https://jobpilot-tracker.vercel.app/');

    const res = await request(app)
      .get('/api/health')
      .set('Origin', 'https://jobpilot-tracker.vercel.app');

    expect(res.status).toBe(200);
    expect(res.headers['access-control-allow-origin']).toBe('https://jobpilot-tracker.vercel.app');
    expect(res.headers['access-control-allow-credentials']).toBe('true');
  });

  test('omits Access-Control-Allow-Origin for untrusted origins without returning 500', async () => {
    const app = buildTestApp('https://jobpilot-tracker.vercel.app');

    const res = await request(app)
      .get('/api/health')
      .set('Origin', 'https://evil.example.com');

    expect(res.status).toBe(200);
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });

  test('supports comma-separated origins', async () => {
    const app = buildTestApp('https://jobpilot-tracker.vercel.app, http://localhost:3000');

    const res = await request(app)
      .get('/api/health')
      .set('Origin', 'http://localhost:3000');

    expect(res.status).toBe(200);
    expect(res.headers['access-control-allow-origin']).toBe('http://localhost:3000');
  });

  test('allows non-browser requests with no Origin header', async () => {
    const app = buildTestApp('https://jobpilot-tracker.vercel.app');

    const res = await request(app).get('/api/health');

    expect(res.status).toBe(200);
  });

  test('allows preflight OPTIONS for allowed origin and omits header for untrusted origin', async () => {
    const app = buildTestApp('https://jobpilot-tracker.vercel.app');

    const allowed = await request(app)
      .options('/api/health')
      .set('Origin', 'https://jobpilot-tracker.vercel.app')
      .set('Access-Control-Request-Method', 'GET');
    expect(allowed.status).toBe(204);
    expect(allowed.headers['access-control-allow-origin']).toBe('https://jobpilot-tracker.vercel.app');

    const blocked = await request(app)
      .options('/api/health')
      .set('Origin', 'https://evil.example.com')
      .set('Access-Control-Request-Method', 'GET');
    expect(blocked.headers['access-control-allow-origin']).toBeUndefined();
  });
});
