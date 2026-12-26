import dns from 'node:dns/promises';
import net from 'node:net';
import { AppError } from './errors.mjs';

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'metadata',
  'metadata.google.internal',
  'instance-data',
]);

function isPrivateIPv4(ip) {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b, c] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 192 && b === 0 && c === 0) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  return a >= 224;
}

function isPrivateIPv6(raw) {
  const ip = raw.toLowerCase().split('%')[0];
  if (ip === '::' || ip === '::1') return true;
  if (ip.startsWith('::ffff:')) {
    const rest = ip.slice(7);
    if (rest.includes('.')) return isPrivateIPv4(rest);
    const m = rest.match(/^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (m) {
      const hi = parseInt(m[1], 16);
      const lo = parseInt(m[2], 16);
      return isPrivateIPv4(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
    }
    return true;
  }
  if (ip.startsWith('fc') || ip.startsWith('fd')) return true;
  if (/^fe[89ab]/.test(ip)) return true;
  if (ip.startsWith('ff')) return true;
  return false;
}

function isLoopback(address) {
  return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1';
}

// Fallback for runtimes where node:dns is unavailable (e.g. Cloudflare Workers).
async function dohLookup(host) {
  const out = [];
  for (const [type, recordType, family] of [['A', 1, 4], ['AAAA', 28, 6]]) {
    const res = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(host)}&type=${type}`, {
      headers: { Accept: 'application/dns-json' },
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) throw new Error(`DoH HTTP ${res.status}`);
    const data = await res.json();
    for (const ans of data.Answer || []) {
      if (ans.type === recordType && typeof ans.data === 'string') out.push({ address: ans.data, family });
    }
  }
  return out;
}

/**
 * Validates a user-supplied URL before the server fetches it.
 * Blocks private/loopback/link-local targets (SSRF) unless allowLocal is set.
 */
export async function assertSafeUrl(raw, { allowLocal = false, dnsCheck = true } = {}) {
  let url;
  try {
    url = new URL(String(raw ?? '').trim());
  } catch {
    throw new AppError('INVALID_URL', 'Enter a valid URL, e.g. https://mcp.example.com/mcp');
  }
  if (url.username || url.password) {
    throw new AppError('INVALID_URL', 'URLs with embedded credentials are not supported. Use the token field.');
  }
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase().replace(/\.$/, '');
  if (!host) throw new AppError('INVALID_URL', 'URL is missing a hostname.');

  const isLocalName = host === 'localhost' || host === '127.0.0.1' || host === '::1';
  const httpAllowed = allowLocal && url.protocol === 'http:' && isLocalName;
  if (url.protocol !== 'https:' && !httpAllowed) {
    throw new AppError('HTTPS_REQUIRED', 'Only https:// URLs are allowed (http://localhost is allowed in local dev).');
  }

  if (BLOCKED_HOSTNAMES.has(host) || host.endsWith('.local') || host.endsWith('.internal') || host.endsWith('.localhost')) {
    if (!(allowLocal && host === 'localhost')) {
      throw new AppError('BLOCKED_HOST', 'This host is not allowed.');
    }
  }

  const literal = net.isIP(host);
  if (literal) {
    const priv = literal === 4 ? isPrivateIPv4(host) : isPrivateIPv6(host);
    if (priv && !(allowLocal && isLoopback(host))) {
      throw new AppError('BLOCKED_HOST', 'Private or loopback addresses are not allowed.');
    }
    return url;
  }
  if (allowLocal && isLocalName) return url;
  // Cloudflare Workers cannot route to private network addresses at all,
  // so the worker skips the DNS lookup and relies on literal checks + platform isolation.
  if (!dnsCheck) return url;

  let addresses;
  try {
    addresses = await dns.lookup(host, { all: true, verbatim: true });
  } catch {
    addresses = await dohLookup(host).catch(() => []);
    if (!addresses.length) throw new AppError('DNS_FAILED', `Could not resolve host: ${host}`, 502);
  }
  if (!addresses.length) throw new AppError('DNS_FAILED', `Could not resolve host: ${host}`, 502);

  for (const { address, family } of addresses) {
    const priv = family === 6 ? isPrivateIPv6(address) : isPrivateIPv4(address);
    if (!priv) continue;
    if (allowLocal && isLoopback(address)) continue;
    throw new AppError('BLOCKED_HOST', 'This host resolves to a private or internal address.');
  }
  return url;
}
