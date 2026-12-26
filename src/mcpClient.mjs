import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js';
import { assertSafeUrl } from './ssrf.mjs';
import { AppError } from './errors.mjs';

const MAX_TOOLS = 500;

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function sanitizeUrl(url) {
  return `${url.origin}${url.pathname}`;
}

async function connectVia(kind, url, token, timeoutMs) {
  const controller = new AbortController();
  let timedOut = false;
  let rejectOnAbort;
  const aborted = new Promise((_, reject) => {
    rejectOnAbort = reject;
  });
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
    rejectOnAbort(new Error('timeout'));
  }, timeoutMs);

  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;

  const client = new Client({ name: 'mcp-grader', version: '0.1.0' });
  let transport;

  if (kind === 'sse') {
    const authedFetch = (input, init = {}) => {
      const h = new Headers(init.headers || {});
      if (token) h.set('Authorization', `Bearer ${token}`);
      return fetch(input, { ...init, headers: h, redirect: 'error', signal: controller.signal });
    };
    transport = new SSEClientTransport(url, {
      eventSourceInit: { fetch: authedFetch },
      requestInit: { headers, redirect: 'error', signal: controller.signal },
      fetch: authedFetch,
    });
  } else {
    transport = new StreamableHTTPClientTransport(url, {
      requestInit: { headers, redirect: 'error', signal: controller.signal },
    });
  }

  try {
    await Promise.race([client.connect(transport), aborted]);

    const tools = [];
    let cursor;
    for (let page = 0; page < 20; page += 1) {
      const res = await Promise.race([
        client.listTools(cursor ? { cursor } : undefined),
        aborted,
      ]);
      if (Array.isArray(res?.tools)) tools.push(...res.tools);
      cursor = res?.nextCursor;
      if (!cursor || tools.length >= MAX_TOOLS) break;
    }

    const serverInfo = typeof client.getServerVersion === 'function' ? client.getServerVersion() || {} : {};
    const instructions = typeof client.getInstructions === 'function' ? client.getInstructions() || '' : '';
    return { tools: tools.slice(0, MAX_TOOLS), serverInfo, instructions, transport: kind };
  } catch (err) {
    if (timedOut) {
      throw new AppError('TIMEOUT', `Server did not answer within ${Math.round(timeoutMs / 1000)}s.`, 504);
    }
    throw err;
  } finally {
    clearTimeout(timer);
    try {
      await Promise.race([client.close(), wait(800)]);
    } catch {
      /* ignore close errors */
    }
  }
}

/**
 * Connects to a remote MCP server (Streamable HTTP first, SSE fallback)
 * and returns its tool definitions plus server metadata.
 */
export async function fetchTools(rawUrl, token = '', opts = {}) {
  const {
    allowLocal = false,
    dnsCheck = true,
    timeoutMs = Number((typeof process !== 'undefined' && process.env && process.env.SCAN_TIMEOUT_MS) || 12000),
  } = opts;

  const url = await assertSafeUrl(rawUrl, { allowLocal, dnsCheck });
  const cleanToken = typeof token === 'string' ? token.trim() : '';
  const order = url.pathname.toLowerCase().endsWith('/sse')
    ? ['sse', 'streamable-http']
    : ['streamable-http', 'sse'];

  const errors = [];
  for (const kind of order) {
    try {
      const res = await connectVia(kind, url, cleanToken, timeoutMs);
      return { ...res, url: sanitizeUrl(url) };
    } catch (err) {
      console.warn(`[mcp-grader] ${kind} transport failed:`, err?.message || err);
      if (err instanceof AppError && err.code === 'TIMEOUT') errors.push(`${kind}: timeout`);
      else errors.push(`${kind}: ${friendlyError(err)}`);
    }
  }

  const joined = errors.join(' | ');
  if (/\b(401|403)\b|unauthori[sz]ed|forbidden/i.test(joined)) {
    throw new AppError(
      'AUTH_FAILED',
      'The server rejected the request (401/403). Check whether it needs a Bearer token or OAuth.',
      502,
    );
  }
  throw new AppError(
    'CONNECT_FAILED',
    `Could not reach an MCP endpoint at this URL. Only remote Streamable HTTP / SSE servers are supported right now. (${joined})`,
    502,
  );
}

function friendlyError(err) {
  const msg = String(err?.message || err || 'unknown error');
  if (/redirect/i.test(msg)) return 'server redirected (redirects are blocked for safety; use the final URL)';
  if (/fetch failed|ENOTFOUND|ECONNREFUSED|ECONNRESET|network/i.test(msg)) return 'network error';
  if (/Unexpected token|JSON/i.test(msg)) return 'not an MCP endpoint (invalid JSON-RPC response)';
  return msg.slice(0, 140);
}
