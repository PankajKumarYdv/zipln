import { whoisIp } from 'whoiser';
import { lookupIp } from './ipEnrichment.js';
import { ipIsPublic } from '../utils/ipAddress.js';

function cleanIp(ip) {
  return ip.replace(/^::ffff:/i, '').trim();
}

const ENRICHMENT_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const ENRICHMENT_CACHE_MAX_ENTRIES = 5000;
const enrichmentCache = new Map();
const enrichmentInFlight = new Map();

async function getEnrichmentForIp(ip) {
  const clean = cleanIp(ip);
  const cached = enrichmentCache.get(clean);
  if (cached && cached.expiresAt > Date.now()) return cached.value;
  if (cached) enrichmentCache.delete(clean);
  if (enrichmentInFlight.has(clean)) return enrichmentInFlight.get(clean);

  const pending = Promise.all([lookupGeo(clean), lookupWhoisSummary(clean)])
    .then(([geo, whoisSummary]) => {
      if (enrichmentCache.size >= ENRICHMENT_CACHE_MAX_ENTRIES) {
        const oldest = enrichmentCache.keys().next().value;
        if (oldest) enrichmentCache.delete(oldest);
      }
      const value = { geo, whoisSummary };
      enrichmentCache.set(clean, { value, expiresAt: Date.now() + ENRICHMENT_CACHE_TTL_MS });
      return value;
    })
    .finally(() => enrichmentInFlight.delete(clean));
  enrichmentInFlight.set(clean, pending);
  return pending;
}

export function clearEnrichmentCache() {
  enrichmentCache.clear();
  enrichmentInFlight.clear();
}

/**
 * HTTPS geo (works when plain HTTP to ip-api is blocked).
 */
export async function lookupGeo(ip) {
  const fallback = {
    country: '—',
    location: '—',
    isp: '—',
    vpnLikely: false,
  };
  if (!ipIsPublic(ip)) {
    return { ...fallback, country: 'Local', location: 'Local', isp: 'Local' };
  }
  const clean = cleanIp(ip);
  try {
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), 4500);
    const res = await fetch(`https://ipwho.is/${encodeURIComponent(clean)}`, {
      signal: controller.signal,
    });
    clearTimeout(t);
    const j = await res.json();
    if (!j.success) throw new Error('geo');
    const isp =
      j.connection?.isp ||
      j.connection?.org ||
      j.connection?.domain ||
      '—';
    const location =
      [j.city, j.region, j.country].filter(Boolean).join(', ') ||
      j.country ||
      '—';
    return {
      country: j.country || '—',
      location,
      isp,
      vpnLikely: Boolean(j.connection?.is_proxy || j.connection?.is_hosting),
    };
  } catch {
    return lookupIp(ip);
  }
}

function formatWhoisSummary(data) {
  if (!data || typeof data !== 'object') return '';
  const parts = [];
  if (data.Organization) parts.push(String(data.Organization).split('\n')[0]);
  if (data.NetName) parts.push(`NetName: ${data.NetName}`);
  if (data.route) parts.push(String(data.route));
  const org = data.organisation;
  if (org && typeof org === 'object') {
    if (org.OrgName) parts.push(String(org.OrgName));
    const loc = [org.City, org.StateProv, org.Country].filter(Boolean).join(', ');
    if (loc) parts.push(loc);
  }
  const text = parts.filter(Boolean).join(' · ');
  return text.length > 600 ? `${text.slice(0, 597)}…` : text;
}

/**
 * IP WHOIS (RDAP-backed via whoiser) — org, netname, route.
 */
export async function lookupWhoisSummary(ip) {
  if (!ipIsPublic(ip)) return '';
  const clean = cleanIp(ip);
  let timeout;
  try {
    const data = await Promise.race([
      whoisIp(clean, { timeout: 6000 }),
      new Promise((_, rej) => {
        timeout = setTimeout(() => rej(new Error('whois timeout')), 6500);
      }),
    ]);
    return formatWhoisSummary(data);
  } catch {
    return '';
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Geo + WHOIS in parallel; safe to call fire-and-forget after recording a click.
 */
export async function enrichVisitorRecord(clickId, ClickModel, ip) {
  const { geo, whoisSummary } = await getEnrichmentForIp(ip);
  await ClickModel.findByIdAndUpdate(clickId, {
    country: geo.country,
    location: geo.location,
    isp: geo.isp,
    vpnLikely: geo.vpnLikely,
    whoisSummary: whoisSummary || '',
  });
}
