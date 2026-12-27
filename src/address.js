// Which addresses this Worker may open for a stranger: public http and https only. The same rules as `read` in flisk-sh/connectors
// (worker/src/adapters/web-search.js); a fix there belongs here too.
const DOH = 'https://cloudflare-dns.com/dns-query';
const DNS_MS = 4000;

const isPrivateIPv4 = (host) => {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.\d{1,3}$/.exec(host);
  if (!m) return false;
  const [a, b, c] = m.slice(1).map(Number);
  return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254)
    || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 192 && b === 0 && (c === 0 || c === 2)) || (a === 198 && (b === 18 || b === 19));
};

// A name that only means something inside a network, or an IPv6 address written out.
const isPrivateHost = (host) => /^\[/.test(host) || !host.includes('.') || /\.(localhost|local|internal|lan|home|corp|intranet|arpa)$/.test(host) || isPrivateIPv4(host);

// An IPv6 address as eight numbers, or null when it is not one. A dotted IPv4 end becomes two numbers.
const ipv6Groups = (a) => {
  const tail = /:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(a);
  let text = a;
  if (tail) {
    const p = tail[1].split('.').map(Number);
    if (p.some((n) => n > 255)) return null;
    text = `${a.slice(0, tail.index + 1)}${((p[0] << 8) | p[1]).toString(16)}:${((p[2] << 8) | p[3]).toString(16)}`;
  }
  if (!/^[0-9a-f:]+$/.test(text)) return null;
  const side = (s) => {
    if (s === '') return [];
    const gs = s.split(':').map((g) => (/^[0-9a-f]{1,4}$/.test(g) ? Number.parseInt(g, 16) : null));
    return gs.includes(null) ? null : gs;
  };
  const halves = text.split('::');
  if (halves.length > 2) return null;
  if (halves.length === 2) {
    const [l, r] = [side(halves[0]), side(halves[1])];
    if (!l || !r || 8 - l.length - r.length < 1) return null;
    return [...l, ...new Array(8 - l.length - r.length).fill(0), ...r];
  }
  const g = side(text);
  return g && g.length === 8 ? g : null;
};

/** An address that a name resolved to. What is not a plain IPv4 or IPv6 address counts as private. An IPv6 address that carries an IPv4 one is private when that one is. */
export const isPrivateAddress = (ip) => {
  const a = String(ip ?? '').trim().toLowerCase();
  if (!a.includes(':')) return /^\d{1,3}(\.\d{1,3}){3}$/.test(a) ? isPrivateIPv4(a) : true;
  const g = ipv6Groups(a);
  if (!g) return true;
  const embedded = (hi, lo) => isPrivateIPv4(`${g[hi] >> 8}.${g[hi] & 255}.${g[lo] >> 8}.${g[lo] & 255}`);
  const head = (n) => g.slice(0, n).every((x) => x === 0);
  if (head(5) && g[5] === 0xffff) return embedded(6, 7); // ::ffff:0:0/96, mapped
  if (head(4) && g[4] === 0xffff && g[5] === 0) return embedded(6, 7); // ::ffff:0:0:0/96
  if (head(6)) return embedded(6, 7); // ::/96, with :: and ::1
  if (g[0] === 0x64 && g[1] === 0xff9b && g[2] === 1) return true; // 64:ff9b:1::/48
  if (g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((x) => x === 0)) return embedded(6, 7); // 64:ff9b::/96
  if (g[0] === 0x2002) return embedded(1, 2); // 2002::/16
  return (g[0] & 0xfe00) === 0xfc00 || (g[0] & 0xffc0) === 0xfe80 || (g[0] & 0xff00) === 0xff00; // inside a network, on one cable, to many
};

/** The A and AAAA answers for a name, from Cloudflare's public resolver. A failure is thrown, never guessed. */
export async function lookUp(name, fetch) {
  const ask = async (type) => {
    const r = await fetch(`${DOH}?name=${encodeURIComponent(name)}&type=${type}`, { headers: { accept: 'application/dns-json' }, redirect: 'manual', signal: AbortSignal.timeout(DNS_MS) });
    if (!r.ok) throw new Error(`dns ${type} ${r.status}`);
    const answer = await r.json();
    return (Array.isArray(answer?.Answer) ? answer.Answer : []).filter((x) => x?.type === (type === 'A' ? 1 : 28)).map((x) => String(x.data));
  };
  return (await Promise.all([ask('A'), ask('AAAA')])).flat();
}

/** The TXT records of a name. A long one comes in quoted pieces that belong together. */
export async function txtOf(name, fetch) {
  const r = await fetch(`${DOH}?name=${encodeURIComponent(name)}&type=TXT`, { headers: { accept: 'application/dns-json' }, redirect: 'manual', signal: AbortSignal.timeout(DNS_MS) });
  if (!r.ok) throw new Error(`dns TXT ${r.status}`);
  const answer = await r.json();
  return (Array.isArray(answer?.Answer) ? answer.Answer : []).filter((x) => x?.type === 16).map((x) => String(x.data).replace(/"\s+"/g, '').replace(/^"|"$/g, '').trim());
}

/** An address as a person or a page wrote it, when it can be a public one by its looks; otherwise null. */
export function publicUrl(raw, base) {
  let u;
  try { u = new URL(raw, base); } catch { return null; }
  const host = u.hostname.replace(/\.$/, '');
  if (!/^https?:$/.test(u.protocol) || u.port || u.username || u.password || isPrivateHost(host)) return null;
  u.hash = '';
  return u;
}

/** Does the name lead only to public addresses? A public-looking name can point inside a network. Throws when it cannot be found out. */
export async function leadsOutside(u, { fetch, resolve = lookUp }) {
  const host = u.hostname.replace(/\.$/, '');
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return true; // publicUrl looked at it already
  const found = await resolve(host, fetch);
  if (!found.length) throw new Error('no address');
  return found.every((a) => !isPrivateAddress(a));
}
