import test from 'node:test';
import assert from 'node:assert/strict';
import { collectUsageStats, formatStatsText, getStatsHistory } from '../src/stats.mjs';

function makeKv(entries) {
  const pageSize = 2; // force pagination
  return {
    async list({ prefix, cursor }) {
      const filtered = entries.filter((e) => e.name.startsWith(prefix));
      const start = cursor ? Number(cursor) : 0;
      const page = filtered.slice(start, start + pageSize);
      const next = start + pageSize;
      const complete = next >= filtered.length;
      return {
        keys: page.map((e) => ({ name: e.name, metadata: e.metadata })),
        list_complete: complete,
        cursor: complete ? undefined : String(next),
      };
    },
    async get(name) {
      const e = entries.find((x) => x.name === name);
      return e ? e.value : null;
    },
  };
}

const NOW = Date.now();
const DAY = 86400000;

test('collectUsageStats counts last-7-day reports by source and leads by kind', async () => {
  const entries = [
    { name: 'report:a', value: '{}', metadata: { createdAt: NOW - 1000, source: 'web' } },
    { name: 'report:b', value: '{}', metadata: { createdAt: NOW - DAY, source: 'mcp' } },
    { name: 'report:c', value: '{}', metadata: { createdAt: NOW - 10 * DAY, source: 'web' } },
    { name: 'lead:1', value: '{}', metadata: { createdAt: NOW - 2000, reportId: 'waitlist-pro' } },
    { name: 'lead:2', value: '{}', metadata: { createdAt: NOW - 2 * DAY, reportId: 'abc' } },
    { name: 'lead:3', value: '{}', metadata: { createdAt: NOW - 20 * DAY, reportId: 'old' } },
  ];
  const stats = await collectUsageStats(makeKv(entries), { now: NOW });
  assert.equal(stats.windowDays, 7);
  assert.equal(stats.reports.total, 3);
  assert.equal(stats.reports.inWindow, 2);
  assert.deepEqual(stats.reports.bySource, { web: 1, mcp: 1 });
  assert.equal(stats.leads.total, 3);
  assert.equal(stats.leads.inWindow, 2);
  assert.deepEqual(stats.leads.byKind, { waitlist: 1, report: 1 });
  const text = formatStatsText(stats);
  assert.match(text, /Scans: 2 new/);
  assert.match(text, /Emails\/leads: 2 new/);
});

test('handles keys without metadata', async () => {
  const entries = [{ name: 'report:x', value: '{}' }, { name: 'lead:y', value: '{}' }];
  const stats = await collectUsageStats(makeKv(entries), { now: NOW });
  assert.equal(stats.reports.total, 1);
  assert.equal(stats.reports.inWindow, 0);
  assert.equal(stats.leads.total, 1);
  assert.equal(stats.leads.inWindow, 0);
});

test('getStatsHistory returns weekly summaries newest first', async () => {
  const entries = [
    { name: 'stats:weekly:2026-12-21', value: JSON.stringify({ reports: { inWindow: 5 } }) },
    { name: 'stats:weekly:2026-12-28', value: JSON.stringify({ reports: { inWindow: 9 } }) },
    { name: 'report:z', value: '{}' },
  ];
  const hist = await getStatsHistory(makeKv(entries), 12);
  assert.equal(hist.length, 2);
  assert.equal(hist[0].key, 'stats:weekly:2026-12-28');
  assert.equal(hist[0].stats.reports.inWindow, 9);
});
