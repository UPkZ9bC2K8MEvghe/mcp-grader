import test from 'node:test';
import assert from 'node:assert/strict';
import { analyze, estimateTokens } from '../src/analyzer.mjs';
import { SAMPLE_TOOLS, SAMPLE_SERVER_INFO } from '../src/fixtures.mjs';

test('sample report produces scores, issues and top fixes', () => {
  const r = analyze(SAMPLE_TOOLS, { serverInfo: SAMPLE_SERVER_INFO });
  assert.equal(r.summary.toolCount, SAMPLE_TOOLS.length);
  assert.ok(r.summary.score >= 30 && r.summary.score <= 85, `unexpected score ${r.summary.score}`);
  assert.ok(r.summary.criticalCount >= 2);
  assert.ok(r.topFixes.length >= 3);
  assert.ok(r.selection.total > 0);
  assert.equal(r.subscores.length, 5);
});

test('good tools score clearly higher than bad tools', () => {
  const good = SAMPLE_TOOLS.slice(0, 6);
  const bad = SAMPLE_TOOLS.slice(6);
  const rg = analyze(good);
  const rb = analyze(bad);
  assert.ok(rg.summary.score > rb.summary.score + 20, `${rg.summary.score} vs ${rb.summary.score}`);
});

test('flags missing description, phantom required, generic name and undocumented params', () => {
  const r = analyze([
    {
      name: 'search',
      inputSchema: {
        type: 'object',
        properties: { q: { type: 'string' } },
        required: ['q', 'page'],
      },
    },
  ]);
  const rules = r.tools[0].issues.map((i) => i.rule);
  assert.ok(rules.includes('desc_missing'));
  assert.ok(rules.includes('required_unknown'));
  assert.ok(rules.includes('name_generic'));
  assert.ok(rules.includes('param_desc_missing'));
  assert.ok(rules.includes('annotations_missing'));
});

test('detects duplicate tool names', () => {
  const t = {
    name: 'get_inventory_level',
    description:
      'Get the current inventory level for a SKU. Use this when the user asks how many units are in stock. Returns the quantity and warehouse.',
    inputSchema: { type: 'object', properties: {} },
  };
  const r = analyze([t, t]);
  assert.ok(r.tools.some((x) => x.issues.some((i) => i.rule === 'name_duplicate')));
});

test('selection heuristic prefers clear tools over vague overlapping ones', () => {
  const vague = [
    { name: 'search', description: '' },
    { name: 'search_data', description: '' },
    { name: 'get_data', description: '' },
  ];
  const clear = SAMPLE_TOOLS.slice(0, 6);
  assert.ok(analyze(clear).selection.rate > analyze(vague).selection.rate);
});

test('handles empty tool list without crashing', () => {
  const r = analyze([]);
  assert.equal(r.summary.toolCount, 0);
  assert.equal(typeof r.summary.score, 'number');
});

test('estimates tokens at roughly 4 chars per token', () => {
  assert.equal(estimateTokens('abcd'.repeat(25)), 25);
});
