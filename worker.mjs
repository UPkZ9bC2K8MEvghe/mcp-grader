import { AppError } from './src/errors.mjs';
import { createKvStore } from './src/store-kv.mjs';
import { scanAndSave, loadReport, validateLead, renderMarkdown } from './src/core.mjs';
import { handleRpc } from './src/mcpServer.mjs';

const JSON_HEADERS = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Content-Security-Policy':
    "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: JSON_HEADERS });
}

function withSecurityHeaders(res) {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) headers.set(k, v);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

async function readJson(request) {
  const text = await request.text();
  if (text.length > 16384) throw new AppError('TOO_LARGE', 'Request body is too large.', 413);
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    throw new AppError('INVALID_JSON', 'Invalid JSON body.');
  }
}

// Best-effort per-isolate rate limit (Cloudflare runs many isolates; not a global quota).
function createLimiter(max, windowMs) {
  const hits = new Map();
  return (key) => {
    const now = Date.now();
    const recent = (hits.get(key) || []).filter((t) => now - t < windowMs);
    if (recent.length >= max) {
      hits.set(key, recent);
      return false;
    }
    recent.push(now);
    hits.set(key, recent);
    if (hits.size > 5000) hits.clear();
    return true;
  };
}

const scanLimit = createLimiter(20, 60 * 60 * 1000);
const leadLimit = createLimiter(10, 60 * 60 * 1000);

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const store = createKvStore(env.REPORTS);
    const ip = request.headers.get('CF-Connecting-IP') || 'unknown';

    try {
      if (url.pathname === '/api/health') {
        return json({ ok: true, service: 'mcp-grader', runtime: 'cloudflare-workers', time: new Date().toISOString() });
      }

      if (url.pathname === '/api/scan') {
        if (request.method !== 'POST') return json({ error: { code: 'METHOD_NOT_ALLOWED', message: 'Use POST.' } }, 405);
        if (!scanLimit(ip)) {
          return json({ error: { code: 'RATE_LIMITED', message: 'Too many requests. Please wait a bit and try again.' } }, 429);
        }
        const body = await readJson(request);
        if (!env.REPORTS) throw new AppError('NOT_CONFIGURED', 'KV binding REPORTS is missing.', 500);
        const result = await scanAndSave({
          url: body.url,
          token: body.token,
          store,
          allowLocal: env.ALLOW_LOCAL === '1',
          dnsCheck: false,
          env,
        });
        return json(result);
      }

      const reportMatch = url.pathname.match(/^\/api\/report\/([A-Za-z0-9_-]{2,32})(\.md)?$/);
      if (reportMatch && request.method === 'GET') {
        const report = await loadReport(store, reportMatch[1]);
        if (!report) return json({ error: { code: 'NOT_FOUND', message: 'Report not found or expired.' } }, 404);
        if (reportMatch[2]) {
          const headers = { 'Content-Type': 'text/markdown; charset=utf-8', 'Cache-Control': 'no-store', ...SECURITY_HEADERS };
          if (url.searchParams.get('download') === '1') {
            headers['Content-Disposition'] = `attachment; filename="mcp-report-${report.id}.md"`;
          }
          return new Response(renderMarkdown(report), { headers });
        }
        return json({ report });
      }

      if (url.pathname === '/api/lead') {
        if (request.method !== 'POST') return json({ error: { code: 'METHOD_NOT_ALLOWED', message: 'Use POST.' } }, 405);
        if (!leadLimit(ip)) {
          return json({ error: { code: 'RATE_LIMITED', message: 'Too many requests. Please wait a bit and try again.' } }, 429);
        }
        const body = await readJson(request);
        const lead = validateLead(body);
        if (!env.REPORTS) throw new AppError('NOT_CONFIGURED', 'KV binding REPORTS is missing.', 500);
        await store.appendLead(lead);
        return json({ ok: true });
      }

      if (url.pathname === '/mcp') {
        if (request.method !== 'POST') {
          return json({ error: { code: 'METHOD_NOT_ALLOWED', message: 'Stateless MCP endpoint: send JSON-RPC 2.0 over POST.' } }, 405);
        }
        let body;
        try {
          body = await readJson(request);
        } catch (err) {
          if (err instanceof AppError && err.code === 'INVALID_JSON') {
            return json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }, 400);
          }
          throw err;
        }
        const result = await handleRpc(body, {
          store,
          env,
          allowLocal: env.ALLOW_LOCAL === '1',
          dnsCheck: false,
          baseUrl: url.origin,
          canGrade: () => scanLimit(ip),
        });
        if (result === null) return new Response(null, { status: 202, headers: SECURITY_HEADERS });
        return new Response(JSON.stringify(result), { status: 200, headers: { ...JSON_HEADERS, ...SECURITY_HEADERS } });
      }

      if (/^\/r\/[A-Za-z0-9_-]{2,32}\/?$/.test(url.pathname)) {
        const res = await env.ASSETS.fetch(new Request(new URL('/', url).toString(), { method: 'GET' }));
        return withSecurityHeaders(res);
      }

      return withSecurityHeaders(await env.ASSETS.fetch(request));
    } catch (err) {
      if (err instanceof AppError) return json({ error: { code: err.code, message: err.message } }, err.status);
      console.error('[mcp-grader] unexpected error:', err);
      return json({ error: { code: 'INTERNAL', message: 'Something went wrong on our side.' } }, 500);
    }
  },
};
