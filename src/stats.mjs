const DAY_MS = 24 * 60 * 60 * 1000;

async function listAll(kv, prefix) {
  const keys = [];
  let cursor;
  for (let page = 0; page < 50; page += 1) {
    const res = await kv.list({ prefix, cursor, limit: 1000 });
    keys.push(...(res.keys || []));
    if (res.list_complete || !res.cursor) break;
    cursor = res.cursor;
  }
  return keys;
}

/**
 * Aggregate weekly usage from KV key metadata (no values fetched):
 * reports/* = scans (web or MCP), lead:* = emails / waitlist signups.
 */
export async function collectUsageStats(kv, { now = Date.now(), windowMs = 7 * DAY_MS } = {}) {
  const since = now - windowMs;
  const [reportKeys, leadKeys] = await Promise.all([listAll(kv, 'report:'), listAll(kv, 'lead:')]);

  const bySource = {};
  let reportsInWindow = 0;
  for (const key of reportKeys) {
    const meta = key.metadata || {};
    if (typeof meta.createdAt === 'number' && meta.createdAt >= since) {
      reportsInWindow += 1;
      const src = meta.source || 'unknown';
      bySource[src] = (bySource[src] || 0) + 1;
    }
  }

  const byKind = {};
  let leadsInWindow = 0;
  for (const key of leadKeys) {
    const meta = key.metadata || {};
    if (typeof meta.createdAt === 'number' && meta.createdAt >= since) {
      leadsInWindow += 1;
      const reportId = String(meta.reportId || '');
      const kind = reportId.startsWith('waitlist-') ? 'waitlist' : reportId ? 'report' : 'other';
      byKind[kind] = (byKind[kind] || 0) + 1;
    }
  }

  return {
    generatedAt: new Date(now).toISOString(),
    windowDays: Math.round(windowMs / DAY_MS),
    windowStart: new Date(since).toISOString(),
    reports: { total: reportKeys.length, inWindow: reportsInWindow, bySource },
    leads: { total: leadKeys.length, inWindow: leadsInWindow, byKind },
  };
}

export function formatStatsText(stats) {
  const src = Object.entries(stats.reports.bySource)
    .map(([k, v]) => `${k}: ${v}`)
    .join(', ') || 'none';
  const kinds = Object.entries(stats.leads.byKind)
    .map(([k, v]) => `${k}: ${v}`)
    .join(', ') || 'none';
  return [
    `MCP Grader weekly usage (last ${stats.windowDays} days, since ${stats.windowStart})`,
    `- Scans: ${stats.reports.inWindow} new (${src}) · ${stats.reports.total} stored reports`,
    `- Emails/leads: ${stats.leads.inWindow} new (${kinds}) · ${stats.leads.total} total`,
  ].join('\n');
}

/** Latest N weekly summaries, newest first. */
export async function getStatsHistory(kv, limit = 12) {
  const keys = await listAll(kv, 'stats:weekly:');
  keys.sort((a, b) => String(b.name).localeCompare(String(a.name)));
  const out = [];
  for (const key of keys.slice(0, limit)) {
    const raw = await kv.get(key.name);
    if (!raw) continue;
    try {
      out.push({ key: key.name, stats: JSON.parse(raw) });
    } catch {
      /* ignore corrupt entry */
    }
  }
  return out;
}
