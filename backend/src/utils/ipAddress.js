import net from 'node:net';

export function ipIsPublic(value) {
  if (typeof value !== 'string') return false;
  const ip = value.trim().replace(/^::ffff:/i, '');
  const version = net.isIP(ip);
  if (!version) return false;
  if (version === 4) {
    const octets = ip.split('.').map(Number);
    const [a, b] = octets;
    return !(
      a === 0 || a === 10 || a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && (b === 0 || b === 168)) ||
      (a === 198 && (b === 18 || b === 19)) ||
      a >= 224
    );
  }
  const normalized = ip.toLowerCase();
  return !(
    normalized === '::1' || normalized === '::' ||
    normalized.startsWith('fc') || normalized.startsWith('fd') ||
    /^fe[89ab]/.test(normalized) || normalized.startsWith('ff')
  );
}
