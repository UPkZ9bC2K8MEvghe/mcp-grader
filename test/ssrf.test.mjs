import test from 'node:test';
import assert from 'node:assert/strict';
import { assertSafeUrl } from '../src/ssrf.mjs';

test('blocks plain http, private IPs and metadata endpoints', async () => {
  await assert.rejects(() => assertSafeUrl('http://example.com/mcp'), /Only https/);
  await assert.rejects(() => assertSafeUrl('https://127.0.0.1/mcp'), /Private or loopback/);
  await assert.rejects(() => assertSafeUrl('https://10.0.0.5/mcp'), /Private or loopback/);
  await assert.rejects(() => assertSafeUrl('https://169.254.169.254/latest'), /Private or loopback/);
  await assert.rejects(() => assertSafeUrl('https://[::1]/mcp'), /Private or loopback/);
  await assert.rejects(() => assertSafeUrl('https://localhost/mcp'), /not allowed/);
});

test('allows http://localhost only when allowLocal is set', async () => {
  const u = await assertSafeUrl('http://localhost:8788/mcp', { allowLocal: true });
  assert.equal(u.port, '8788');
});

test('rejects credentials in URL and malformed input', async () => {
  await assert.rejects(() => assertSafeUrl('https://user:pass@example.com/mcp'), /credentials/);
  await assert.rejects(() => assertSafeUrl('not a url'), /valid URL/);
});
