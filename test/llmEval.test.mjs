import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { llmConfig, evaluateWithLlm } from '../src/llmEval.mjs';
import { analyze } from '../src/analyzer.mjs';

test('llmConfig requires key and model', () => {
  assert.equal(llmConfig({}), null);
  assert.equal(llmConfig({ LLM_API_KEY: 'x' }), null);
  const cfg = llmConfig({ LLM_API_KEY: 'k', LLM_MODEL: 'm', LLM_BASE_URL: 'http://x/v1/' });
  assert.deepEqual(cfg, { apiKey: 'k', model: 'm', baseUrl: 'http://x/v1' });
});

test('evaluateWithLlm computes selection rate from tool_calls', async () => {
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      const data = JSON.parse(body);
      const user = data.messages[1].content;
      const chosen = user.includes('weather') ? 'get_weather' : 'search_products';
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        choices: [{
          message: {
            role: 'assistant',
            content: null,
            tool_calls: [{ id: 'c1', type: 'function', function: { name: chosen, arguments: '{}' } }],
          },
        }],
      }));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;

  const config = { apiKey: 'test', model: 'mock-llm', baseUrl: `http://127.0.0.1:${port}/v1` };
  const tools = [
    { name: 'get_weather', description: 'Get weather', inputSchema: { type: 'object', properties: {} } },
    { name: 'search_products', description: 'Search products', inputSchema: { type: 'object', properties: {} } },
  ];
  const intents = [
    { query: 'I need to get weather', expected: 'get_weather' },
    { query: 'I need to search products', expected: 'search_products' },
    { query: 'I need to search products', expected: 'get_weather' },
  ];

  const result = await evaluateWithLlm(tools, intents, { config });
  assert.equal(result.method, 'llm');
  assert.equal(result.model, 'mock-llm');
  assert.equal(result.hits, 2);
  assert.equal(result.total, 3);

  const report = analyze(tools, { selectionOverride: result });
  assert.equal(report.selection.method, 'llm');
  assert.equal(report.selection.model, 'mock-llm');
  assert.equal(report.summary.selectionHits, 2);

  await new Promise((resolve) => server.close(resolve));
});
