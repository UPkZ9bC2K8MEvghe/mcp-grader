import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, '..', 'data');
const ID_RE = /^[A-Za-z0-9_-]{2,32}$/;

async function ensureDir() {
  await fs.mkdir(DATA_DIR, { recursive: true });
}

export function newId() {
  return crypto.randomBytes(5).toString('base64url');
}

export async function saveReport(report) {
  await ensureDir();
  const id = newId();
  const record = { ...report, id };
  await fs.writeFile(path.join(DATA_DIR, `report-${id}.json`), JSON.stringify(record), 'utf8');
  return record;
}

export async function getReport(id) {
  if (!ID_RE.test(String(id || ''))) return null;
  try {
    const raw = await fs.readFile(path.join(DATA_DIR, `report-${id}.json`), 'utf8');
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export async function appendLead(lead) {
  await ensureDir();
  await fs.appendFile(path.join(DATA_DIR, 'leads.jsonl'), `${JSON.stringify(lead)}\n`, 'utf8');
}
