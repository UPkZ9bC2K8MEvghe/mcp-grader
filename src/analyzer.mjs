const GENERIC_NAMES = new Set([
  'get', 'search', 'query', 'fetch', 'run', 'execute', 'do', 'tool', 'tools', 'call',
  'request', 'list', 'data', 'get_data', 'search_data', 'query_data', 'execute_tool',
  'run_tool', 'get_info', 'info', 'help', 'process', 'handle', 'api', 'mcp',
]);

const TRIGGER_RE = /\b(use (this|when|it)|when (the user|you|asked)|call (this|when)|for (when|getting|searching|finding|creating|updating)|helps? (you|the model|to))\b|用于|当用户|适用于|用来/i;

const STOP_WORDS = new Set([
  'a', 'an', 'the', 'to', 'of', 'for', 'and', 'or', 'in', 'on', 'by', 'with', 'from', 'at',
  'is', 'are', 'be', 'this', 'that', 'it', 'as', 'its', 'your', 'you', 'will', 'can', 'into',
  'data', 'tool', 'mcp', 'api', 'returns', 'using', 'via', 'all', 'any',
]);

const VERB_MAP = {
  get: 'get', fetch: 'fetch', retrieve: 'get', list: 'list', search: 'search for',
  find: 'find', query: 'query', create: 'create', add: 'add', update: 'update',
  edit: 'edit', delete: 'delete', remove: 'remove', send: 'send', calculate: 'calculate',
  compute: 'calculate', run: 'run', execute: 'run', read: 'read', write: 'write',
  check: 'check', track: 'track', analyze: 'analyze', convert: 'convert', generate: 'generate',
  validate: 'validate', classify: 'classify', parse: 'parse', extract: 'extract',
  summarize: 'summarize', compare: 'compare', resolve: 'resolve', classify_hs_code: 'classify',
};

const VERB_SYNONYMS = {
  get: ['fetch', 'retrieve', 'lookup', 'look', 'up', 'check', 'show'],
  fetch: ['get', 'retrieve', 'lookup', 'load'],
  list: ['show', 'all', 'enumerate', 'browse'],
  search: ['find', 'lookup', 'query', 'match'],
  find: ['search', 'lookup', 'discover'],
  create: ['make', 'new', 'add', 'insert'],
  add: ['create', 'insert'],
  update: ['edit', 'modify', 'change', 'patch'],
  delete: ['remove', 'drop'],
  remove: ['delete'],
  calculate: ['compute', 'calc', 'estimate'],
  send: ['post', 'deliver', 'submit', 'notify', 'email'],
  read: ['get', 'load', 'open'],
  write: ['save', 'store', 'update', 'create'],
  check: ['validate', 'verify', 'test'],
  track: ['monitor', 'watch', 'follow'],
  analyze: ['review', 'inspect', 'audit'],
};

function clamp(n, lo = 0, hi = 100) {
  return Math.max(lo, Math.min(hi, Math.round(n)));
}

function avg(nums) {
  if (!nums.length) return 0;
  return nums.reduce((a, b) => a + b, 0) / nums.length;
}

export function estimateTokens(value) {
  const s = typeof value === 'string' ? value : JSON.stringify(value ?? '');
  return Math.ceil(s.length / 4);
}

function splitWords(name) {
  return String(name || '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .split(/[^a-zA-Z0-9\u4e00-\u9fa5]+/)
    .filter(Boolean)
    .map((w) => w.toLowerCase());
}

function humanizeName(name) {
  const words = splitWords(name);
  if (!words.length) return 'this';
  const first = words[0];
  if (VERB_MAP[first]) {
    return `${VERB_MAP[first]} ${words.slice(1).join(' ')}`.trim();
  }
  return words.join(' ');
}

function tokenize(text) {
  const out = new Set();
  for (const raw of String(text || '').toLowerCase().split(/[^a-z0-9\u4e00-\u9fa5]+/)) {
    if (raw.length < 2 || STOP_WORDS.has(raw)) continue;
    out.add(raw);
  }
  return out;
}

function overlap(a, b) {
  let n = 0;
  for (const x of a) if (b.has(x)) n += 1;
  return n;
}

function isGenericName(name) {
  return GENERIC_NAMES.has(String(name || '').toLowerCase().trim());
}

function gradeFor(score) {
  if (score >= 85) return 'A';
  if (score >= 70) return 'B';
  if (score >= 55) return 'C';
  if (score >= 40) return 'D';
  return 'F';
}

function clarityScore(tool) {
  const d = String(tool.description || '').trim();
  if (!d) return 0;
  let s = 55;
  if (d.length >= 40) s += 15;
  if (d.length >= 80) s += 10;
  if (TRIGGER_RE.test(d)) s += 10;
  if (/\b(returns?|output|response|result|list of|返回)\b/i.test(d)) s += 5;
  if (d.length > 1200) s -= 5;
  return clamp(s);
}

function namingScore(name) {
  const n = String(name || '').trim();
  if (!n) return 0;
  if (isGenericName(n)) return 25;
  let s = 60;
  const words = splitWords(n);
  if (/^[a-z][a-z0-9]*(_[a-z0-9]+)+$/.test(n)) s += 20;
  else if (/^[a-z][a-z0-9]*$/.test(n) && n.length >= 5) s += 10;
  else if (/^[a-z][a-zA-Z0-9]*$/.test(n)) s += 10;
  else s -= 10;
  if (words.length >= 2 && words.length <= 4) s += 20;
  else if (words.length > 4) s += 5;
  else if (words.length === 1 && n.length >= 5) s += 5;
  if (n.length > 48) s -= 10;
  return clamp(s);
}

function readSchema(tool) {
  const schema = tool.inputSchema;
  if (!schema || typeof schema !== 'object') {
    return { missing: true, properties: {}, required: [], propNames: [] };
  }
  const properties = schema.properties && typeof schema.properties === 'object' ? schema.properties : {};
  const required = Array.isArray(schema.required) ? schema.required.filter((r) => typeof r === 'string') : [];
  return { missing: false, properties, required, propNames: Object.keys(properties) };
}

function schemaEvaluation(tool) {
  const issues = [];
  const schema = readSchema(tool);
  if (schema.missing) {
    issues.push({
      severity: 'warn',
      rule: 'schema_missing',
      message: 'Tool has no inputSchema.',
      fix: 'Add a JSON Schema object (type: "object", properties, required) so the model knows how to call it.',
    });
    return { score: 20, issues, paramCount: 0, requiredCount: 0, missingParamDesc: [], missingParamType: [] };
  }

  const { properties, required, propNames } = schema;
  const missingParamDesc = [];
  const missingParamType = [];
  let described = 0;
  let typed = 0;

  for (const name of propNames) {
    const prop = properties[name] || {};
    const hasDesc = typeof prop.description === 'string' && prop.description.trim().length > 0;
    if (hasDesc) described += 1;
    else missingParamDesc.push(name);
    const hasType = Boolean(prop.type || prop.enum || prop.anyOf || prop.oneOf || prop.allOf || prop.const !== undefined);
    if (hasType) typed += 1;
    else missingParamType.push(name);
  }

  if (missingParamDesc.length) {
    issues.push({
      severity: 'warn',
      rule: 'param_desc_missing',
      message: `${missingParamDesc.length} parameter(s) have no description: ${missingParamDesc.slice(0, 8).join(', ')}${missingParamDesc.length > 8 ? '…' : ''}`,
      fix: 'Describe every parameter: what it is, its unit/format, and an example value.',
    });
  }
  if (missingParamType.length) {
    issues.push({
      severity: 'warn',
      rule: 'param_type_missing',
      message: `Parameter(s) without a type or enum: ${missingParamType.slice(0, 8).join(', ')}.`,
      fix: 'Give each parameter a JSON Schema type (string/number/boolean/array/object) or an enum.',
    });
  }

  const phantom = required.filter((r) => !propNames.includes(r));
  if (phantom.length) {
    issues.push({
      severity: 'critical',
      rule: 'required_unknown',
      message: `required lists unknown parameter(s): ${phantom.join(', ')}.`,
      fix: 'Remove names from required that are not present in properties — this breaks tool calls.',
    });
  }

  if (propNames.length > 8) {
    issues.push({
      severity: 'warn',
      rule: 'too_many_params',
      message: `Tool takes ${propNames.length} parameters.`,
      fix: 'Split the tool or add sensible defaults; fewer parameters means fewer invalid calls.',
    });
  }
  if (schema.required.length && !propNames.length) {
    issues.push({
      severity: 'critical',
      rule: 'required_without_properties',
      message: 'required is set but properties is empty.',
      fix: 'Define the parameters in properties or remove required.',
    });
  }
  if (tool.inputSchema && tool.inputSchema.type && tool.inputSchema.type !== 'object') {
    issues.push({
      severity: 'warn',
      rule: 'schema_type',
      message: `inputSchema.type is "${tool.inputSchema.type}", expected "object".`,
      fix: 'MCP tool inputs must be a JSON object schema.',
    });
  }

  let score = 50;
  if (propNames.length === 0) {
    score = 85;
  } else {
    score += (described / propNames.length) * 35;
    score += (typed / propNames.length) * 15;
  }
  if (phantom.length) score -= 25;
  if (propNames.length > 8) score -= 10;
  if (tool.inputSchema && tool.inputSchema.type && tool.inputSchema.type !== 'object') score -= 10;

  return {
    score: clamp(score),
    issues,
    paramCount: propNames.length,
    requiredCount: required.length,
    missingParamDesc,
    missingParamType,
  };
}

function suggestionFor(tool) {
  const words = splitWords(tool.name);
  const human = humanizeName(tool.name);
  const schema = readSchema(tool);
  const title = String(tool.title || '').trim();
  const subject = title || human;
  const params = schema.propNames;
  const paramSentence = params.length
    ? `Inputs: ${params.slice(0, 6).join(', ')}${params.length > 6 ? ', …' : ''}.`
    : 'Takes no arguments.';
  return `${subject}. Use this when the user asks to ${human}. ${paramSentence} State what it returns so the model can pick it with confidence.`;
}

function analyzeTool(tool, namesSeen) {
  const issues = [];
  const name = String(tool.name || '').trim();
  const description = String(tool.description || '').trim();
  const schemaEval = schemaEvaluation(tool);

  if (!name) {
    issues.push({
      severity: 'critical',
      rule: 'name_empty',
      message: 'Tool name is empty.',
      fix: 'Give the tool a descriptive snake_case name like get_weather_forecast.',
    });
  } else {
    if (namesSeen.has(name)) {
      issues.push({
        severity: 'critical',
        rule: 'name_duplicate',
        message: `Tool name "${name}" is duplicated.`,
        fix: 'Rename one of the tools so every tool has a unique, descriptive name.',
      });
    }
    if (isGenericName(name)) {
      issues.push({
        severity: 'warn',
        rule: 'name_generic',
        message: `Tool name "${name}" is too generic to be selected reliably.`,
        fix: 'Use a specific verb + object name, e.g. search_products_in_catalog.',
      });
    }
    if (!/^[a-z][a-z0-9]*(_[a-z0-9]+)*$/.test(name) && !isGenericName(name)) {
      issues.push({
        severity: 'info',
        rule: 'name_style',
        message: `Tool name "${name}" is not snake_case.`,
        fix: 'Prefer snake_case (e.g. get_weather) for consistency across MCP servers.',
      });
    }
    if (name.length > 48) {
      issues.push({
        severity: 'warn',
        rule: 'name_too_long',
        message: `Tool name is ${name.length} characters.`,
        fix: 'Keep names under ~48 characters; move detail into the description.',
      });
    }
    namesSeen.add(name);
  }

  if (!description) {
    issues.push({
      severity: 'critical',
      rule: 'desc_missing',
      message: 'Tool has no description — models will rarely pick it.',
      fix: `Add a description: "${suggestionFor(tool)}"`,
    });
  } else {
    if (description.length < 40) {
      issues.push({
        severity: 'warn',
        rule: 'desc_short',
        message: `Description is only ${description.length} characters.`,
        fix: `Expand it: "${suggestionFor(tool)}"`,
      });
    }
    if (/\b(todo|lorem ipsum|description here|placeholder|tbd)\b/i.test(description)) {
      issues.push({
        severity: 'warn',
        rule: 'desc_placeholder',
        message: 'Description looks like placeholder text.',
        fix: 'Replace with a real description of what the tool does and when to use it.',
      });
    }
    if (description.length > 1200) {
      issues.push({
        severity: 'warn',
        rule: 'desc_too_long',
        message: `Description is ${description.length} characters and burns tokens on every call.`,
        fix: 'Summarize to the essentials; move examples or long lists into resources.',
      });
    }
    if (!TRIGGER_RE.test(description)) {
      issues.push({
        severity: 'info',
        rule: 'desc_trigger',
        message: 'No "use when…" trigger phrase found.',
        fix: 'Add a sentence like "Use this when the user asks for …" so the model knows when to call it.',
      });
    }
  }

  issues.push(...schemaEval.issues);

  const annotations = tool.annotations && typeof tool.annotations === 'object' ? tool.annotations : {};
  const hasHint =
    typeof annotations.readOnlyHint === 'boolean' ||
    typeof annotations.destructiveHint === 'boolean' ||
    typeof annotations.idempotentHint === 'boolean' ||
    typeof annotations.openWorldHint === 'boolean';
  if (!hasHint) {
    issues.push({
      severity: 'info',
      rule: 'annotations_missing',
      message: 'No tool annotations (readOnlyHint / destructiveHint).',
      fix: 'Add annotations so clients can auto-approve safe reads and gate dangerous writes.',
    });
  }

  const clarity = clarityScore(tool);
  const naming = namingScore(name);
  const schemaScore = schemaEval.score;
  const safetyLocal = hasHint ? 100 : 40;
  const toolScore = clamp(0.4 * clarity + 0.35 * schemaScore + 0.15 * naming + 0.1 * safetyLocal);

  return {
    name,
    title: String(tool.title || '').trim(),
    description,
    score: toolScore,
    grade: gradeFor(toolScore),
    subscores: { clarity, schema: schemaScore, naming, safety: safetyLocal },
    paramCount: schemaEval.paramCount,
    requiredCount: schemaEval.requiredCount,
    tokens: estimateTokens({ name, description, inputSchema: tool.inputSchema }),
    hasAnnotations: hasHint,
    issues,
    suggestion: description.length < 40 ? suggestionFor(tool) : undefined,
  };
}

function deriveIntent(name) {
  const words = splitWords(name).filter((w) => !STOP_WORDS.has(w));
  if (!words.length) return '';
  const first = words[0];
  const rest = words.slice(1).join(' ');
  const verb = VERB_MAP[first];
  const core = verb ? `${verb} ${rest}`.trim() : words.join(' ');
  return `I need to ${core}`.replace(/\s+/g, ' ').trim();
}

export function simulateSelection(tools) {
  const list = tools.slice(0, 30);
  const prepared = list.map((t) => ({
    name: String(t.name || ''),
    nameTokens: new Set(splitWords(t.name)),
    titleTokens: tokenize(t.title || ''),
    descTokens: tokenize(t.description || ''),
    synonyms: new Set(),
  }));
  for (const p of prepared) {
    const first = splitWords(p.name)[0];
    if (first && VERB_SYNONYMS[first]) {
      for (const syn of VERB_SYNONYMS[first]) p.nameTokens.add(syn);
    }
  }

  const intents = [];
  for (const p of prepared) {
    const query = deriveIntent(p.name);
    if (!query) continue;
    const qTokens = tokenize(query);
    let best = null;
    let bestScore = -1;
    let tie = false;
    for (const c of prepared) {
      const score =
        3 * overlap(qTokens, c.nameTokens) +
        2 * overlap(qTokens, c.titleTokens) +
        1 * overlap(qTokens, c.descTokens);
      if (score > bestScore) {
        bestScore = score;
        best = c;
        tie = false;
      } else if (score === bestScore) {
        tie = true;
      }
    }
    intents.push({
      query,
      expected: p.name,
      predicted: best ? best.name : null,
      hit: Boolean(best && best.name === p.name && !tie && bestScore > 0),
    });
  }
  const hits = intents.filter((i) => i.hit).length;
  const rate = intents.length ? hits / intents.length : 0;
  return { intents, rate, hits, total: intents.length };
}

function budgetScore(toolCount, tokens) {
  let s = 100;
  if (toolCount > 15) s -= 10;
  if (toolCount > 30) s -= 15;
  if (toolCount > 50) s -= 15;
  if (toolCount > 80) s -= 15;
  if (tokens > 3000) s -= 10;
  if (tokens > 6000) s -= 15;
  if (tokens > 12000) s -= 20;
  if (tokens > 20000) s -= 20;
  return clamp(s);
}

function buildTopFixes(reportTools, selection, budgetInfo, tokenEstimate) {
  const fixes = [];
  const push = (title, detail, severity = 'warn') => fixes.push({ title, detail, severity });

  const missing = reportTools.filter((t) => t.issues.some((i) => i.rule === 'desc_missing'));
  const short = reportTools.filter((t) => t.issues.some((i) => i.rule === 'desc_short'));
  if (missing.length) {
    const ex = missing[0];
    push(
      `Write descriptions for ${missing.length} tool(s) with none`,
      `Models can't pick what they can't understand. Example for "${ex.name}": "${ex.suggestion || ex.description}"`,
      'critical',
    );
  }
  if (short.length) {
    const ex = short[0];
    push(
      `Expand ${short.length} short description(s)`,
      `Add what it does, when to use it, inputs and what it returns. Example for "${ex.name}": "${ex.suggestion || ''}"`,
      'warn',
    );
  }
  const paramMissing = reportTools.filter((t) => t.issues.some((i) => i.rule === 'param_desc_missing'));
  if (paramMissing.length) {
    const names = paramMissing.slice(0, 3).map((t) => t.name).join(', ');
    push(
      `Describe parameters on ${paramMissing.length} tool(s)`,
      `Undocumented parameters cause malformed calls. Start with: ${names}.`,
      'warn',
    );
  }
  const phantom = reportTools.filter((t) => t.issues.some((i) => i.rule === 'required_unknown'));
  if (phantom.length) {
    push(
      `Fix invalid required lists on ${phantom.length} tool(s)`,
      `required references parameters that don't exist — calls will fail validation.`,
      'critical',
    );
  }
  if (tokenEstimate > 3000 || reportTools.length > 15) {
    push(
      `Shrink the tool catalog (${reportTools.length} tools, ~${tokenEstimate} tokens)`,
      `Every request pays this in context. Aim for ≤15–20 tools and ≤3k tokens; split rarely used tools into a second server.`,
      'warn',
    );
  }
  if (selection.total && selection.rate < 0.85) {
    push(
      'Disambiguate overlapping tools',
      `Heuristic selection matched ${selection.hits}/${selection.total} name-derived intents (${Math.round(selection.rate * 100)}%). Look at the "Selection test" below: make expected phrases appear in the right tool's description and rename near-duplicates.`,
      selection.rate < 0.6 ? 'critical' : 'warn',
    );
  }
  const noAnno = reportTools.filter((t) => !t.hasAnnotations);
  if (noAnno.length) {
    push(
      `Add tool annotations to ${noAnno.length} tool(s)`,
      'readOnlyHint / destructiveHint let clients auto-approve safe reads and guard dangerous writes.',
      'info',
    );
  }
  const order = { critical: 0, warn: 1, info: 2 };
  return fixes.sort((a, b) => order[a.severity] - order[b.severity]).slice(0, 6);
}

/**
 * Analyze a list of MCP tool definitions (as returned by tools/list).
 * Pure function: no network, safe to unit test.
 */
export function analyze(toolsInput, meta = {}) {
  const tools = Array.isArray(toolsInput) ? toolsInput.filter((t) => t && typeof t === 'object') : [];
  const namesSeen = new Set();
  const reportTools = tools.map((t) => analyzeTool(t, namesSeen));
  const tokenEstimate = estimateTokens(tools);
  const selection =
    meta.selectionOverride &&
    Number.isFinite(meta.selectionOverride.rate) &&
    Array.isArray(meta.selectionOverride.intents)
      ? meta.selectionOverride
      : simulateSelection(tools);
  const selectionMethod = selection.method || 'heuristic';

  const clarity = clamp(avg(reportTools.map((t) => t.subscores.clarity)));
  const schema = clamp(avg(reportTools.map((t) => t.subscores.schema)));
  const naming = clamp(avg(reportTools.map((t) => t.subscores.naming)));
  const discovery = clamp(0.5 * naming + 0.5 * selection.rate * 100);
  const safety = clamp(avg(reportTools.map((t) => t.subscores.safety)));
  const budget = budgetScore(tools.length, tokenEstimate);

  const counts = { critical: 0, warn: 0, info: 0 };
  for (const t of reportTools) for (const i of t.issues) counts[i.severity] = (counts[i.severity] || 0) + 1;

  const weighted = 0.35 * clarity + 0.25 * schema + 0.2 * discovery + 0.1 * safety + 0.1 * budget;
  const penalty = Math.min(15, counts.critical * 3) + Math.min(10, counts.warn * 0.5);
  const score = clamp(weighted - penalty);

  const serverInfo = meta.serverInfo || {};
  const report = {
    generatedAt: new Date().toISOString(),
    server: {
      name: String(serverInfo.name || meta.name || 'unknown'),
      version: String(serverInfo.version || ''),
      transport: meta.transport || null,
      url: meta.url || null,
    },
    summary: {
      score,
      grade: gradeFor(score),
      toolCount: tools.length,
      tokenEstimate,
      criticalCount: counts.critical,
      warningCount: counts.warn,
      infoCount: counts.info,
      selectionRate: Number(selection.rate.toFixed(3)),
      selectionHits: selection.hits,
      selectionTotal: selection.total,
      selectionMethod,
      llmModel: selection.model || undefined,
    },
    subscores: [
      { key: 'clarity', label: 'Clarity', score: clarity },
      { key: 'schema', label: 'Schema', score: schema },
      { key: 'discovery', label: 'Discovery', score: discovery },
      { key: 'safety', label: 'Safety', score: safety },
      { key: 'budget', label: 'Token budget', score: budget },
    ],
    tools: reportTools.sort((a, b) => a.score - b.score),
    selection: {
      method: selectionMethod,
      model: selection.model || undefined,
      rate: Number(selection.rate.toFixed(3)),
      hits: selection.hits,
      total: selection.total,
      intents: selection.intents.slice(0, 15),
    },
    topFixes: buildTopFixes(reportTools, selection, { budget }, tokenEstimate),
  };
  return report;
}
