import { AppError } from './errors.mjs';
import { scanAndSave, loadReport } from './core.mjs';

export const SERVER_INFO = { name: 'mcp-grader', version: '0.1.0', title: 'MCP Grader' };

export const SUPPORTED_PROTOCOL_VERSIONS = ['2026-07-28', '2025-06-18', '2025-03-26'];

const ANNOTATIONS_READ = { destructiveHint: false, openWorldHint: false };

export const TOOLS = [
  {
    name: 'grade_mcp_server',
    title: 'Grade MCP server',
    description:
      'Grade a remote MCP server and return a quality report. Connects to the server over Streamable HTTP (or SSE), reads its tools/list, and returns a 0-100 score with subscores for clarity, schema, discovery, safety and token budget, plus top fixes, weakest tools and a shareable report link. Use when the user wants to audit, review, benchmark or improve an MCP server.',
    inputSchema: {
      type: 'object',
      properties: {
        url: {
          type: 'string',
          description: 'HTTPS URL of the remote MCP endpoint, for example https://mcp.example.com/mcp.',
        },
        token: {
          type: 'string',
          description: 'Optional Bearer token for MCP servers that require authorization. The token is used for this scan only and is not stored.',
        },
      },
      required: ['url'],
    },
    annotations: {
      title: 'Grade MCP server',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: true,
    },
  },
  {
    name: 'get_grade_report',
    title: 'Get grade report',
    description:
      'Fetch a previously generated MCP Grader report by its report id, including the sample report ("sample"). Returns the stored score, subscores, top fixes and weakest tools. Use when the user references an existing report id or share link.',
    inputSchema: {
      type: 'object',
      properties: {
        id: {
          type: 'string',
          description: 'Report id from a grade_mcp_server result or share link, for example "sample".',
        },
        include_tools: {
          type: 'boolean',
          description: 'Set true to include per-tool scores and issue rules for every tool instead of only the weakest five.',
        },
      },
      required: ['id'],
    },
    annotations: {
      title: 'Get grade report',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'get_grading_rubric',
    title: 'Get grading rubric',
    description:
      'Explain how MCP Grader scores an MCP server: the five weighted dimensions, the checks performed on tool names, descriptions and schemas, the selection test, the A-F grade thresholds and limitations. Use when the user asks how scoring works or what is checked.',
    inputSchema: { type: 'object', properties: {} },
    annotations: {
      title: 'Get grading rubric',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
];

const RUBRIC = {
  score: '0-100 weighted score minus a severity penalty',
  weights: { clarity: 0.35, schema: 0.25, discovery: 0.2, safety: 0.1, token_budget: 0.1 },
  severity_penalty: '3 points per critical issue (max 15) + 0.5 points per warning (max 10)',
  grades: { A: '85-100', B: '70-84', C: '55-69', D: '40-54', F: '0-39' },
  dimensions: {
    clarity: 'Description length, "use when..." trigger phrase, stated return value, placeholders, token bloat.',
    schema: 'inputSchema presence, parameter descriptions and types, valid required lists, parameter count.',
    discovery: 'Naming quality plus the selection test: intents derived from tool names are matched against the whole catalog.',
    safety: 'Coverage of tool annotations (readOnlyHint / destructiveHint / idempotentHint / openWorldHint).',
    token_budget: 'Estimated tokens of the full tools/list payload (JSON chars / 4) and total tool count.',
  },
  checks: [
    'name_empty', 'name_duplicate', 'name_generic', 'name_style', 'name_too_long',
    'desc_missing', 'desc_short', 'desc_placeholder', 'desc_too_long', 'desc_trigger',
    'schema_missing', 'param_desc_missing', 'param_type_missing', 'required_unknown',
    'too_many_params', 'required_without_properties', 'schema_type', 'annotations_missing',
  ],
  selection_test: 'Intents are derived from each tool name and matched against all tool names, titles and descriptions. Heuristic by default; when the operator configures an LLM, up to 10 intents are run through the model at temperature 0.',
  limitations: 'Heuristic analysis, not an official MCP certification. The selection test approximates model behavior and does not guarantee how any specific LLM will choose tools. Remote Streamable HTTP and SSE servers only.',
};

function textResult(text, isError = false) {
  const result = { content: [{ type: 'text', text }] };
  if (isError) result.isError = true;
  return result;
}

function jsonResult(payload, isError = false) {
  return textResult(JSON.stringify(payload, null, 2), isError);
}

function summarize(report, baseUrl) {
  const base = String(baseUrl || '').replace(/\/+$/, '');
  return {
    report_id: report.id,
    share_url: base ? `${base}/r/${report.id}` : undefined,
    server: { name: report.server.name, version: report.server.version || undefined },
    score: report.summary.score,
    grade: report.summary.grade,
    tool_count: report.summary.toolCount,
    token_estimate: report.summary.tokenEstimate,
    selection: {
      method: report.selection.method,
      rate: report.summary.selectionRate,
      hits: report.summary.selectionHits,
      total: report.summary.selectionTotal,
    },
    subscores: Object.fromEntries(report.subscores.map((s) => [s.key, s.score])),
    top_fixes: report.topFixes.slice(0, 4).map((f) => ({ severity: f.severity, title: f.title })),
    weakest_tools: report.tools.slice(0, 5).map((t) => ({
      name: String(t.name || '').slice(0, 64),
      score: t.score,
      grade: t.grade,
      top_issue: t.issues[0]?.rule || null,
    })),
  };
}

async function callTool(name, args, ctx) {
  if (name === 'grade_mcp_server') {
    if (ctx.canGrade && !ctx.canGrade()) {
      return jsonResult({ error: 'Rate limit reached (20 grades per hour per client). Try again later.' }, true);
    }
    try {
      const { id, report } = await scanAndSave({
        url: args.url,
        token: args.token,
        store: ctx.store,
        allowLocal: Boolean(ctx.allowLocal),
        dnsCheck: ctx.dnsCheck !== false,
        source: 'mcp',
        env: ctx.env || {},
      });
      report.id = id;
      return jsonResult(summarize(report, ctx.baseUrl));
    } catch (err) {
      if (err instanceof AppError) return jsonResult({ error: err.message, code: err.code }, true);
      console.error('[mcp-grader] grade_mcp_server failed:', err);
      return jsonResult({ error: 'Unexpected error while grading the MCP server.' }, true);
    }
  }

  if (name === 'get_grade_report') {
    const id = String(args.id || '').trim();
    if (!id) return jsonResult({ error: 'Provide a report id, for example "sample".' }, true);
    const report = await loadReport(ctx.store, id);
    if (!report) return jsonResult({ error: `Report not found or expired: ${id}` }, true);
    const payload = summarize(report, ctx.baseUrl);
    if (args.include_tools) {
      payload.tools = report.tools.map((t) => ({
        name: String(t.name || '').slice(0, 64),
        score: t.score,
        grade: t.grade,
        issues: t.issues.map((i) => ({ severity: i.severity, rule: i.rule })),
      }));
    }
    return jsonResult(payload);
  }

  if (name === 'get_grading_rubric') {
    return jsonResult(RUBRIC);
  }

  return jsonResult(
    { error: `Unknown tool: ${String(name).slice(0, 64)}. Available tools: ${TOOLS.map((t) => t.name).join(', ')}.` },
    true,
  );
}

/**
 * Stateless MCP JSON-RPC handler. Returns a JSON-RPC response object,
 * or null for notifications (HTTP 202).
 */
export async function handleRpc(message, ctx = {}) {
  if (!message || typeof message !== 'object' || Array.isArray(message)) {
    return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } };
  }
  const { id, method, params } = message;
  const isNotification = id === undefined;
  const reply = (result) => (isNotification ? null : { jsonrpc: '2.0', id, result });
  const fail = (code, msg) => (isNotification ? null : { jsonrpc: '2.0', id, error: { code, message: msg } });

  if (typeof method !== 'string') return fail(-32600, 'Invalid Request');

  switch (method) {
    case 'initialize': {
      const requested = params && typeof params.protocolVersion === 'string' ? params.protocolVersion : '';
      const protocolVersion = SUPPORTED_PROTOCOL_VERSIONS.includes(requested) ? requested : '2025-06-18';
      return reply({
        protocolVersion,
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER_INFO,
        instructions:
          'MCP Grader audits remote MCP servers. Call grade_mcp_server with an HTTPS MCP endpoint URL to get a quality score, top fixes and a shareable report link.',
      });
    }
    case 'ping':
      return reply({});
    case 'tools/list':
      return reply({ tools: TOOLS });
    case 'tools/call': {
      const name = params && typeof params.name === 'string' ? params.name : '';
      const args = params && params.arguments && typeof params.arguments === 'object' ? params.arguments : {};
      const result = await callTool(name, args, ctx);
      return reply(result);
    }
    default:
      if (method.startsWith('notifications/')) return null;
      return fail(-32601, `Method not found: ${method}`);
  }
}
