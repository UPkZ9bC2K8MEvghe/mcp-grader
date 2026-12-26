import { AppError } from './errors.mjs';

const TOOL_NAME_RE = /^[A-Za-z0-9_-]{1,64}$/;

export function llmConfig(env = typeof process !== 'undefined' && process.env ? process.env : {}) {
  const apiKey = env.LLM_API_KEY;
  const model = env.LLM_MODEL;
  if (!apiKey || !model) return null;
  const baseUrl = String(env.LLM_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, '');
  return { apiKey, model, baseUrl };
}

function toOpenAiTool(tool) {
  const schema =
    tool.inputSchema && typeof tool.inputSchema === 'object'
      ? tool.inputSchema
      : { type: 'object', properties: {} };
  return {
    type: 'function',
    function: {
      name: tool.name,
      description: tool.description || '',
      parameters: schema,
    },
  };
}

async function askOnce(config, fnTools, query, timeoutMs) {
  const res = await fetch(`${config.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.apiKey}`,
    },
    body: JSON.stringify({
      model: config.model,
      temperature: 0,
      max_tokens: 80,
      messages: [
        {
          role: 'system',
          content:
            'You are an MCP client. Pick the single best tool for the user request. Call that tool; do not answer the question yourself.',
        },
        { role: 'user', content: query },
      ],
      tools: fnTools,
      tool_choice: 'auto',
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`LLM HTTP ${res.status}`);
  const data = await res.json();
  const msg = data?.choices?.[0]?.message || {};
  let predicted = msg.tool_calls?.[0]?.function?.name || null;
  if (!predicted && typeof msg.content === 'string') {
    try {
      const parsed = JSON.parse(msg.content);
      predicted = parsed.tool || parsed.name || null;
    } catch {
      /* not JSON */
    }
  }
  return predicted;
}

async function mapPool(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next;
      next += 1;
      results[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return results;
}

/**
 * Run a real LLM tool-selection test: for each intent, ask an OpenAI-compatible
 * chat model to choose a tool from the catalog, then compare with the expected tool.
 */
export async function evaluateWithLlm(tools, intents, opts = {}) {
  const config = opts.config || llmConfig();
  if (!config) {
    throw new AppError('LLM_NOT_CONFIGURED', 'LLM evaluation is not configured (set LLM_API_KEY and LLM_MODEL).', 400);
  }
  const timeoutMs = opts.timeoutMs || Number((typeof process !== 'undefined' && process.env && process.env.LLM_TIMEOUT_MS) || 20000);
  const maxIntents = opts.maxIntents || 10;

  const usable = tools.filter((t) => t && typeof t.name === 'string' && TOOL_NAME_RE.test(t.name)).slice(0, 30);
  const validNames = new Set(usable.map((t) => t.name));
  const fnTools = usable.map(toOpenAiTool);
  const chosen = intents.filter((i) => validNames.has(i.expected)).slice(0, maxIntents);
  if (!fnTools.length || !chosen.length) {
    throw new AppError('LLM_NO_INTENTS', 'No valid intents to evaluate with an LLM.', 400);
  }

  let failures = 0;
  const results = await mapPool(chosen, 3, async (intent) => {
    try {
      const raw = await askOnce(config, fnTools, intent.query, timeoutMs);
      const predicted = raw && validNames.has(raw) ? raw : null;
      return { query: intent.query, expected: intent.expected, predicted, hit: predicted === intent.expected };
    } catch {
      failures += 1;
      return { query: intent.query, expected: intent.expected, predicted: null, hit: false, error: true };
    }
  });

  if (failures > chosen.length / 2) {
    throw new AppError('LLM_FAILED', `LLM evaluation failed on ${failures}/${chosen.length} calls.`, 502);
  }

  const hits = results.filter((r) => r.hit).length;
  return {
    method: 'llm',
    model: config.model,
    rate: hits / results.length,
    hits,
    total: results.length,
    intents: results,
  };
}
