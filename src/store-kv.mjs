const ID_RE = /^[A-Za-z0-9_-]{2,32}$/;
const REPORT_TTL_SECONDS = 60 * 60 * 24 * 30;

function randomId() {
  const bytes = crypto.getRandomValues(new Uint8Array(5));
  return Array.from(bytes, (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 10);
}

/** Workers KV-backed store: reports expire after 30 days, leads are kept. */
export function createKvStore(kv) {
  return {
    async saveReport(report, meta = {}) {
      const id = randomId();
      const record = { ...report, id };
      await kv.put(`report:${id}`, JSON.stringify(record), {
        expirationTtl: REPORT_TTL_SECONDS,
        metadata: { createdAt: Date.now(), source: meta.source || 'unknown' },
      });
      return record;
    },
    async getReport(id) {
      if (!ID_RE.test(String(id || ''))) return null;
      const raw = await kv.get(`report:${id}`);
      if (!raw) return null;
      try {
        return JSON.parse(raw);
      } catch {
        return null;
      }
    },
    async appendLead(lead) {
      const key = `lead:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`;
      await kv.put(key, JSON.stringify(lead), {
        metadata: { createdAt: Date.now(), reportId: String(lead.reportId || '').slice(0, 32) },
      });
    },
  };
}
