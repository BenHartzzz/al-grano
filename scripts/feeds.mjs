// Lectura de RSS y Atom sin dependencias, tolerante a XML imperfecto.
import { createHash } from 'node:crypto';

const UA = 'Mozilla/5.0 (compatible; RSSReader/1.0)';
const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…', mdash: '—', ndash: '–',
  lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', laquo: '«', raquo: '»', iexcl: '¡', iquest: '¿',
  aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú', ntilde: 'ñ', uuml: 'ü',
  Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú', Ntilde: 'Ñ', euro: '€' };

export function decode(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, e) => {
    if (e[0] !== '#') return NAMED[e] ?? all;
    const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
  });
}

const raw = (xml, tag) => {
  const m = xml.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'i'));
  if (!m) return '';
  const cdata = m[1].match(/<!\[CDATA\[([\s\S]*?)\]\]>/);
  return cdata ? cdata[1] : decode(m[1]);
};

export const plain = (html) => decode(decode(html
  .replace(/<(script|style|figure|figcaption)\b[\s\S]*?<\/\1>/gi, ' ')
  .replace(/<!--[\s\S]*?-->/g, ' ')
  .replace(/<[^>]+>/g, ' '))).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').replace(/ ([.,;:])/g, '$1').trim();

export function cleanUrl(value) {
  try {
    const u = new URL(decode(value.trim()));
    if (!/^https?:$/.test(u.protocol)) return null;
    for (const k of [...u.searchParams.keys()]) if (/^(utm_|at_|fbclid|gclid)/i.test(k)) u.searchParams.delete(k);
    u.hash = '';
    return u.href;
  } catch { return null; }
}

// Sube la resolución de miniaturas y baja la de originales enormes, donde el medio lo permite.
const resize = (url) => url
  .replace(/(ichef\.bbci\.co\.uk\/ace\/(?:ws|standard))\/\d+\//, '$1/800/')
  .replace(/(cdn\.mos\.cms\.futurecdn\.net\/\w+)-1920-80\./, '$1-970-80.')
  .replace(/^(https:\/\/imagenes\.elpais\.com\/resizer\/[^?]+\?auth=\w+)$/, '$1&width=828')
  .replace(/^(https:\/\/www\.aljazeera\.com\/wp-content\/[^?]+)(\?.*)?$/, '$1?resize=770%2C513&quality=80');

export function cleanImage(value) {
  const url = cleanUrl(value ?? '')?.replace(/^http:/, 'https:');
  return url && !/\.(mp4|m3u8|mp3|svg|gif)(\?|$)|emoji|pixel|feedburner/i.test(url) ? resize(url) : null;
}

const attr = (tag, name) => decode(tag.match(new RegExp(`\\b${name}=["']([^"']+)`, 'i'))?.[1] ?? '');

function findImage(item) {
  const media = [...item.matchAll(/<(?:media:content|media:thumbnail|enclosure)\b[^>]*>/gi)].map(([tag]) => {
    const url = attr(tag, 'url');
    const width = Number(attr(tag, 'width') || url.match(/-(\d+)x\d+\.\w+$/)?.[1]) || 1000;
    return { url: /^(video|audio)/i.test(attr(tag, 'type')) ? null : cleanImage(url), width };
  }).filter((m) => m.url).sort((a, b) => b.width - a.width);
  if (media.length) return media[0].url;
  const img = item.match(/<img\b[^>]*>/i)?.[0] ?? decode(item).match(/<img\b[^>]*>/i)?.[0];
  return img ? cleanImage(attr(img, 'src')) : null;
}

// Para medios cuyo RSS no trae fotos: la imagen que la nota declara para compartirse.
export async function pageImage(url) {
  try {
    const res = await fetch(url, { headers: { 'user-agent': UA, accept: 'text/html' }, signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    const tag = (await res.text()).slice(0, 400000).match(/<meta\b[^>]*(?:property|name)=["']og:image["'][^>]*>/i)?.[0];
    return tag ? cleanImage(attr(tag, 'content')) : null;
  } catch { return null; }
}

export function parseFeed(xml, source, now = Date.now()) {
  const items = xml.match(/<(item|entry)(?:\s[^>]*)?>[\s\S]*?<\/\1>/gi) ?? [];
  const out = [];
  for (const item of items) {
    const atom = [...item.matchAll(/<link\b([^>]*)>/gi)].map((m) => m[1])
      .filter((a) => /href=/.test(a)).sort((a, b) => /alternate/.test(b) - /alternate/.test(a))[0];
    const url = cleanUrl(raw(item, 'link') || atom?.match(/href=["']([^"']+)/)?.[1] || '');
    const title = plain(raw(item, 'title'));
    const date = Date.parse(raw(item, 'pubDate') || raw(item, 'published') || raw(item, 'updated') || raw(item, 'dc:date'));
    if (!url || !title || Number.isNaN(date)) continue;
    const short = plain(raw(item, 'description') || raw(item, 'summary'));
    const long = plain(raw(item, 'content:encoded') || raw(item, 'dc:content') || raw(item, 'content'));
    out.push({
      id: createHash('sha1').update(url).digest('hex').slice(0, 10),
      url, title, source: source.name, topic: source.topic,
      date: Math.min(date, now),
      image: findImage(item),
      excerpt: short || long,
      text: (long.length > short.length ? long : short).slice(0, 1100),
    });
  }
  return out;
}

export async function fetchFeed(source) {
  try { return await fetchOnce(source); }
  catch { await new Promise((r) => setTimeout(r, 2000)); return fetchOnce(source); }
}

async function fetchOnce(source) {
  const res = await fetch(source.url, {
    headers: { 'user-agent': UA, accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml, */*' },
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const articles = parseFeed(await res.text(), source);
  if (!articles.length) throw new Error('sin noticias legibles');
  return articles;
}
