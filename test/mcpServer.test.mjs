import test from 'node:test';
import assert from 'node:assert/strict';
import { handleRpc, TOOLS, SERVER_INFO } from '../src/mcpServer.mjs';

function ctx(overrides = {}) {
  return {
    store: {
      saveReport: async (r) => ({ ...r, id: 'testid01' }),
      getReport: async () => null,
      appendLead: async () => {},
    },
    baseUrl: 'https://grader.example',
    env: {},
    ...overrides,
  };
}

test('initialize negotiates protocol version and exposes tools capability', async () => {
  const res = await handleRpc(
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } },
    ctx(),
  );
  assert.equal(res.result.protocolVersion, '2025-06-18');
  assert.deepEqual(res.result.capabilities, { tools: { listChanged: false } });
  assert.equal(res.result.serverInfo.name, SERVER_INFO.name);
  assert.ok(res.result.instructions.includes('grade_mcp_server'));
});

test('notifications return null (HTTP 202)', async () => {
  assert.equal(await handleRpc({ jsonrpc: '2.0', method: 'notifications/initialized' }, ctx()), null);
});

test('tools/list meets connector requirements: title, readOnlyHint/destructiveHint, name <= 64', async () => {
  const res = await handleRpc({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, ctx());
  const tools = res.result.tools;
  assert.equal(tools.length, TOOLS.length);
  for (const t of tools) {
    assert.ok(t.name.length <= 64, `${t.name} too long`);
    assert.ok(typeof t.title === 'string' && t.title.length > 0);
    assert.ok(typeof t.annotations?.title === 'string');
    assert.equal(typeof t.annotations.readOnlyHint, 'boolean');
    assert.equal(typeof t.annotations.destructiveHint, 'boolean');
    assert.ok(t.description.length >= 40);
    assert.match(t.description, /Use when/i);
  }
});

test('tools/call get_grading_rubric returns rubric JSON', async () => {
  const res = await handleRpc(
    { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'get_grading_rubric', arguments: {} } },
    ctx(),
  );
  const payload = JSON.parse(res.result.content[0].text);
  assert.equal(payload.weights.clarity, 0.35);
  assert.ok(payload.checks.includes('desc_missing'));
  assert.equal(res.result.isError, undefined);
});

test('tools/call get_grade_report returns the sample report summary', async () => {
  const res = await handleRpc(
    { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'get_grade_report', arguments: { id: 'sample' } } },
    ctx(),
  );
  const payload = JSON.parse(res.result.content[0].text);
  assert.equal(payload.report_id, 'sample');
  assert.equal(payload.server.name, 'acme-shop-mcp');
  assert.ok(payload.score >= 0 && payload.score <= 100);
  assert.equal(payload.share_url, 'https://grader.example/r/sample');
  assert.ok(Array.isArray(payload.top_fixes));
});

test('missing report returns an isError payload', async () => {
  const res = await handleRpc(
    { jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'get_grade_report', arguments: { id: 'nope123' } } },
    ctx(),
  );
  assert.equal(res.result.isError, true);
  assert.match(res.result.content[0].text, /not found/i);
});

test('unknown method and unknown tool produce proper errors', async () => {
  const badMethod = await handleRpc({ jsonrpc: '2.0', id: 6, method: 'nope' }, ctx());
  assert.equal(badMethod.error.code, -32601);
  const badTool = await handleRpc(
    { jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'nope', arguments: {} } },
    ctx(),
  );
  assert.equal(badTool.result.isError, true);
});

test('grade_mcp_server returns isError for an invalid URL', async () => {
  const res = await handleRpc(
    { jsonrpc: '2.0', id: 8, method: 'tools/call', params: { name: 'grade_mcp_server', arguments: { url: 'not a url' } } },
    ctx(),
  );
  assert.equal(res.result.isError, true);
  assert.match(res.result.content[0].text, /valid URL/i);
});

test('grade_mcp_server respects the rate limiter', async () => {
  const res = await handleRpc(
    { jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name: 'grade_mcp_server', arguments: { url: 'https://example.com/mcp' } } },
    ctx({ canGrade: () => false }),
  );
  assert.equal(res.result.isError, true);
  assert.match(res.result.content[0].text, /rate limit/i);
});
