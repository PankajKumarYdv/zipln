import { ipIsPublic } from '../utils/ipAddress.js';

/** Best-effort geo lookup over HTTPS; visitor IPs are never sent over plain HTTP. */
export async function lookupIp(ip) {
  const fallback = {
    country: '—',
    location: '—',
    isp: '—',
    vpnLikely: false,
  };
  if (!ipIsPublic(ip)) {
    return { ...fallback, country: 'Local', location: 'Local' };
  }
  const clean = ip.replace(/^::ffff:/, '');
  let timeout;
  try {
    const controller = new AbortController();
    timeout = setTimeout(() => controller.abort(), 4500);
    const res = await fetch(`https://ipwho.is/${encodeURIComponent(clean)}`, { signal: controller.signal });
    const j = await res.json();
    if (!j.success) return fallback;
    const location = [j.city, j.region, j.country].filter(Boolean).join(', ') || j.country || '—';
    return {
      country: j.country || '—',
      location,
      isp: j.connection?.isp || j.connection?.org || '—',
      vpnLikely: Boolean(j.connection?.is_proxy || j.connection?.is_hosting),
    };
  } catch {
    return fallback;
  } finally {
    clearTimeout(timeout);
  }
}
