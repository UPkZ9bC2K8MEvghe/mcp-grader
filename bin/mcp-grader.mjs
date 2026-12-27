#!/usr/bin/env node
import readline from 'node:readline';
import { handleRpc } from '../src/mcpServer.mjs';

const memory = new Map();
let seq = 0;

const store = {
  async saveReport(report) {
    const id = `s${Date.now().toString(36)}${(seq++).toString(36)}`;
    const record = { ...report, id };
    memory.set(id, record);
    return record;
  },
  async getReport(id) {
    const record = memory.get(id);
    return record ? JSON.parse(JSON.stringify(record)) : null;
  },
  async appendLead() {},
};

const ctx = {
  store,
  env: process.env,
  allowLocal: process.env.ALLOW_LOCAL === '1',
  dnsCheck: true,
  baseUrl: process.env.MCP_GRADER_BASE_URL || 'https://mcp-grader.yunqi-studyroom-9f3a.workers.dev',
};

function write(obj) {
  process.stdout.write(`${JSON.stringify(obj)}\n`);
}

async function handleLine(line) {
  const trimmed = line.trim();
  if (!trimmed) return;
  let message;
  try {
    message = JSON.parse(trimmed);
  } catch {
    write({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
    return;
  }
  try {
    const result = await handleRpc(message, ctx);
    if (result !== null) write(result);
  } catch (err) {
    write({
      jsonrpc: '2.0',
      id: message && message.id !== undefined ? message.id : null,
      error: { code: -32603, message: String(err?.message || 'Internal error') },
    });
  }
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
let chain = Promise.resolve();
rl.on('line', (line) => {
  chain = chain.then(() => handleLine(line));
});
rl.on('close', () => {
  chain.finally(() => process.exit(0));
});
