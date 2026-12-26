import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AppError } from './src/errors.mjs';
import { saveReport, getReport, appendLead } from './src/store.mjs';
import { scanAndSave, loadReport, validateLead, renderMarkdown } from './src/core.mjs';
import { handleRpc } from './src/mcpServer.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(ROOT, 'public');
const PORT = Number(process.env.PORT || 8787);
const ALLOW_LOCAL = process.env.ALLOW_LOCAL === '1' || (process.env.ALLOW_LOCAL !== '0' && process.env.NODE_ENV !== 'production');

const store = { saveReport, getReport, appendLead };
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  );
  next();
});

app.use(express.json({ limit: '16kb' }));

function rateLimit(name, max, windowMs) {
  const hits = new Map();
  return (req, res, next) => {
    const key = `${name}:${req.ip || 'unknown'}`;
    const now = Date.now();
    const recent = (hits.get(key) || []).filter((t) => now - t < windowMs);
    if (recent.length >= max) {
      return res.status(429).json({ error: { code: 'RATE_LIMITED', message: 'Too many requests. Please wait a bit and try again.' } });
    }
    recent.push(now);
    hits.set(key, recent);
    if (hits.size > 5000) hits.clear();
    return next();
  };
}

app.get('/api/health', (req, res) => {
  res.json({ ok: true, service: 'mcp-grader', runtime: 'node', time: new Date().toISOString() });
});

app.post('/api/scan', rateLimit('scan', 20, 60 * 60 * 1000), async (req, res) => {
  const body = req.body || {};
  const result = await scanAndSave({
    url: body.url,
    token: body.token,
    store,
    allowLocal: ALLOW_LOCAL,
    env: process.env,
  });
  res.json(result);
});

app.get('/api/report/:id.md', async (req, res) => {
  const report = await loadReport(store, req.params.id);
  if (!report) throw new AppError('NOT_FOUND', 'Report not found or expired.', 404);
  res.type('text/markdown; charset=utf-8');
  if (req.query.download === '1') {
    res.setHeader('Content-Disposition', `attachment; filename="mcp-report-${report.id}.md"`);
  }
  res.send(renderMarkdown(report));
});

app.get('/api/report/:id', async (req, res) => {
  const report = await loadReport(store, req.params.id);
  if (!report) throw new AppError('NOT_FOUND', 'Report not found or expired.', 404);
  res.json({ report });
});

app.post('/api/lead', rateLimit('lead', 10, 60 * 60 * 1000), async (req, res) => {
  const lead = validateLead(req.body || {});
  await appendLead(lead);
  res.json({ ok: true });
});

app.post('/mcp', rateLimit('mcp', 120, 60 * 60 * 1000), async (req, res) => {
  const baseUrl = `${req.protocol}://${req.get('host')}`;
  const result = await handleRpc(req.body, {
    store,
    env: process.env,
    allowLocal: ALLOW_LOCAL,
    dnsCheck: true,
    baseUrl,
    canGrade: () => true,
  });
  if (result === null) return res.status(202).end();
  return res.json(result);
});

app.get('/mcp', (req, res) => {
  res.status(405).json({ error: { code: 'METHOD_NOT_ALLOWED', message: 'Stateless MCP endpoint: send JSON-RPC 2.0 over POST.' } });
});

app.get('/r/:id', (req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
});

app.use(express.static(PUBLIC_DIR, { maxAge: '1h', index: 'index.html' }));

app.use((req, res) => {
  res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Not found' } });
});

app.use((err, req, res, next) => {
  if (err instanceof AppError) {
    return res.status(err.status).json({ error: { code: err.code, message: err.message } });
  }
  if (err?.type === 'entity.too.large') {
    return res.status(413).json({ error: { code: 'TOO_LARGE', message: 'Request body is too large.' } });
  }
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ error: { code: 'INVALID_JSON', message: 'Invalid JSON body.' } });
  }
  console.error('[mcp-grader] unexpected error:', err);
  return res.status(500).json({ error: { code: 'INTERNAL', message: 'Something went wrong on our side.' } });
});

app.listen(PORT, () => {
  console.log(`MCP Grader running at http://localhost:${PORT}`);
  console.log(`Sample report: http://localhost:${PORT}/r/sample`);
  console.log(`Localhost scanning: ${ALLOW_LOCAL ? 'allowed (dev)' : 'blocked (production)'}`);
});
