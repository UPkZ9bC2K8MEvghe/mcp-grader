import { AppError } from './errors.mjs';
import { fetchTools } from './mcpClient.mjs';
import { analyze, simulateSelection } from './analyzer.mjs';
import { llmConfig, evaluateWithLlm } from './llmEval.mjs';
import { SAMPLE_TOOLS, SAMPLE_SERVER_INFO } from './fixtures.mjs';
import { toMarkdown } from './markdown.mjs';

const ID_RE = /^[A-Za-z0-9_-]{2,32}$/;

export function buildSampleReport() {
  return {
    ...analyze(SAMPLE_TOOLS, {
      serverInfo: SAMPLE_SERVER_INFO,
      transport: 'demo',
      url: 'https://mcp.acme-shop.example.com/mcp',
    }),
    id: 'sample',
  };
}

/**
 * Fetch tools from a remote MCP server, analyze them, optionally run the LLM
 * selection test, and persist the report. `store` is { saveReport, getReport, appendLead }.
 */
export async function scanAndSave({ url, token, store, allowLocal = false, dnsCheck = true, source = 'unknown', env = {} }) {
  if (typeof url !== 'string' || !url.trim()) {
    throw new AppError('INVALID_URL', 'Enter an MCP server URL, e.g. https://mcp.example.com/mcp');
  }
  const cleanUrl = url.trim().slice(0, 2048);
  const cleanToken = typeof token === 'string' ? token.slice(0, 4096) : '';

  const fetched = await fetchTools(cleanUrl, cleanToken, { allowLocal, dnsCheck });

  let selectionOverride;
  const llm = llmConfig(env);
  if (llm) {
    try {
      const { intents } = simulateSelection(fetched.tools);
      selectionOverride = await evaluateWithLlm(fetched.tools, intents, { config: llm });
    } catch (err) {
      console.warn('[mcp-grader] LLM selection eval failed, using heuristic:', err.message);
    }
  }

  const report = analyze(fetched.tools, {
    serverInfo: fetched.serverInfo,
    transport: fetched.transport,
    url: fetched.url,
    selectionOverride,
  });
  if (fetched.instructions) report.server.instructions = String(fetched.instructions).slice(0, 2000);

  const saved = await store.saveReport(report, { source });
  return { id: saved.id, report: saved };
}

export async function loadReport(store, id) {
  if (id === 'sample') return buildSampleReport();
  if (!ID_RE.test(String(id || ''))) return null;
  return store.getReport(id);
}

export function validateLead(body) {
  const email = String(body?.email || '').trim();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new AppError('INVALID_EMAIL', 'Enter a valid email address.');
  }
  return { email, reportId: String(body?.reportId || '').slice(0, 32), at: new Date().toISOString() };
}

export function renderMarkdown(report) {
  return toMarkdown(report);
}
