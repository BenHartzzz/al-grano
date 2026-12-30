const TOPICS = { mundo: 'Mundo', ia: 'IA', pc: 'PC' };
const TABS = { hoy: 'Hoy', ...TOPICS, guardados: 'Guardados' };
const HOUR = 3600e3;
const ICONS = {
  hoy: 'M4 5h13v14H6a2 2 0 0 1-2-2zM17 9h3v8a2 2 0 0 1-2 2h-1M7.5 8.5h6v3.5h-6zM7.5 15.5h6',
  mundo: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M3 12h18M12 3c2.6 2.6 3.8 5.600 3.800 9s-1.200 6.400-3.800 9c-2.600-2.600-3.800-5.600-3.800-9s1.200-6.400 3.800-9',
  ia: 'M12 9.500a2.500 2.500 0 1 0 0 5 2.500 2.500 0 0 0 0-5M5 4a1.700 1.700 0 1 0 0 3.400A1.700 1.700 0 0 0 5 4M19 4a1.700 1.700 0 1 0 0 3.400A1.700 1.700 0 0 0 19 4M5 16.600A1.700 1.700 0 1 0 5 20a1.700 1.700 0 0 0 0-3.400M19 16.600a1.700 1.700 0 1 0 0 3.400 1.700 1.700 0 0 0 0-3.400M6.300 6.800l3.800 3.500M17.700 6.800l-3.800 3.500M6.300 17.200l3.800-3.500M17.700 17.200l-3.800-3.500',
  pc: 'M4.500 4h15A1.500 1.500 0 0 1 21 5.500v9a1.500 1.500 0 0 1-1.500 1.500h-15A1.500 1.500 0 0 1 3 14.500v-9A1.500 1.500 0 0 1 4.500 4M12 16v4M8 20h8',
  guardados: 'M7 4h10a1 1 0 0 1 1 1v15l-6-4-6 4V5a1 1 0 0 1 1-1',
  refresh: 'M20 5v5h-5M19.600 10A8 8 0 1 0 20 13.500',
  search: 'M11 4.500a6.500 6.500 0 1 0 0 13 6.500 6.500 0 0 0 0-13M16 16l4 4',
  share: 'M12 15V3.500M8 7l4-3.500L16 7M7 11H5.500v9h13v-9H17',
  close: 'M6 6l12 12M18 6L6 18',
};
const $ = (id) => document.getElementById(id);

const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* sin espacio */ } },
};

let data = null, tab = 'hoy', query = '', offline = false, loading = false;
let saved = store.get('saved', []);
// "Nueva" = publicada desde la visita anterior; una visita termina tras 30 min sin usar la app.
let since = store.get('since', 0);
const touch = () => {
  const last = store.get('last', 0);
  if (last && Date.now() - last > HOUR / 2) { since = last; store.set('since', since); }
  store.set('last', Date.now());
};

function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) k in n ? (n[k] = v) : n.setAttribute(k, v);
  n.append(...kids.filter(Boolean));
  return n;
}
function icon(name) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', ICONS[name]); svg.append(path);
  return svg;
}
const safe = (u) => /^https?:\/\//i.test(u) ? u : '#';
const fold = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const longDate = (t) => new Date(t).toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long' });

function photo(s, props, onFail) {
  if (!/^https:\/\//i.test(s.image ?? '')) return null;
  const img = el('img', { alt: '', decoding: 'async', ...props });
  img.onerror = () => { onFail?.(img); img.remove(); };
  img.src = s.image;
  return img;
}

function ago(t) {
  const m = Math.max(0, Math.round((Date.now() - t) / 60000));
  if (m < 1) return 'ahora';
  if (m < 60) return `hace ${m} min`;
  if (m < 1440) return `hace ${Math.floor(m / 60)} h`;
  return m < 2880 ? 'hace 1 día' : `hace ${Math.floor(m / 1440)} días`;
}
function day(t) {
  const start = new Date().setHours(0, 0, 0, 0);
  return t >= start ? 'Hoy' : t >= start - 24 * HOUR ? 'Ayer' : longDate(t);
}

const outlets = (s) => [...new Set(s.sources.map((x) => x.name))];
function meta(s, withTopic) {
  const names = outlets(s);
  return el('div', { class: 'meta' },
    s.importance >= 5 && el('span', { class: 'alert' }, 'Muy importante'),
    withTopic && el('b', {}, TOPICS[s.topic]),
    el('span', {}, names.length > 1 ? `${names[0]} y ${names.length - 1} más` : names[0]),
    el('span', {}, ago(s.date)),
    since > 0 && s.date > since && el('span', { class: 'new' }, 'Nueva'));
}
const opener = (s) => { const b = el('button', { type: 'button', class: 'open' }, s.title); b.onclick = () => openSheet(s); return b; };

function lead(s) {
  const box = el('div', { class: 'photo' });
  const img = photo(s, { fetchPriority: 'high' }, () => box.classList.add('bare'));
  if (img) box.append(img); else box.classList.add('bare');
  box.append(el('div', { class: 'over' }, meta(s, true), el('h3', {}, opener(s))));
  return el('article', { class: 'lead', 'data-topic': s.topic }, box, s.summary && el('p', { class: 'text' }, s.summary));
}
const row = (s, withTopic) => el('article', { class: 'row', 'data-topic': s.topic },
  el('div', { class: 'body' }, meta(s, withTopic), el('h3', {}, opener(s)), s.summary && el('p', {}, s.summary)),
  photo(s, { class: 'thumb', loading: 'lazy', width: 92, height: 92 }));
const rows = (stories, withTopic) => el('div', { class: 'rows' }, ...stories.map((s) => row(s, withTopic)));
const empty = (name, text) => el('div', { class: 'empty' }, icon(name), el('p', {}, text));

function byDay(stories, withTopic) {
  const out = [];
  for (const [label, group] of Map.groupBy ? Map.groupBy(stories, (s) => day(s.date)) : [['', stories]])
    out.push(label && el('h3', { class: 'day' }, label), rows(group, withTopic));
  return out.filter(Boolean);
}

function openSheet(s) {
  const sheet = $('sheet');
  const close = el('button', { type: 'button', class: 'round close', 'aria-label': 'Cerrar' }, icon('close'));
  close.onclick = () => sheet.close();

  const save = el('button', { type: 'button' }, icon('guardados'));
  const paint = () => {
    const on = saved.some((x) => x.id === s.id);
    save.setAttribute('aria-pressed', String(on));
    save.setAttribute('aria-label', on ? 'Quitar de guardados' : 'Guardar');
    return on;
  };
  paint();
  save.onclick = () => {
    saved = saved.some((x) => x.id === s.id) ? saved.filter((x) => x.id !== s.id) : [s, ...saved];
    store.set('saved', saved);
    $('live').textContent = paint() ? 'Noticia guardada' : 'Noticia quitada de guardados';
  };

  const [first, ...rest] = s.sources;
  const share = navigator.share && el('button', { type: 'button', 'aria-label': 'Compartir' }, icon('share'));
  if (share) share.onclick = () => navigator.share({ title: s.title, url: first.url }).catch(() => {});

  const content = el('div', { class: 'content' });
  const hero = photo(s, { class: 'hero' }, () => content.classList.add('bare'));
  if (!hero) content.classList.add('bare');
  const link = { target: '_blank', rel: 'noopener noreferrer' };
  const title = el('h2', { id: 'sheet-title', tabIndex: -1 }, s.title);
  content.append(...[meta(s, true), title,
    s.summary && el('p', { class: 'summary' }, s.summary),
    s.why && el('p', { class: 'why' }, el('b', {}, 'Por qué importa'), s.why),
    el('div', { class: 'actions' }, el('a', { href: safe(first.url), ...link }, `Leer en ${first.name}`), save, share),
    rest.length > 0 && el('h3', { class: 'more' }, 'Más fuentes'),
    rest.length > 0 && el('ul', { class: 'sources' }, ...rest.map((x) => el('li', {}, el('a', { href: safe(x.url), ...link }, el('b', {}, x.name), x.title)))),
  ].filter(Boolean));
  sheet.dataset.topic = s.topic;
  sheet.replaceChildren(...[close, hero, content].filter(Boolean));
  sheet.showModal(); sheet.scrollTop = 0; title.focus({ preventScroll: true });
}

function setupSheet() {
  const sheet = $('sheet');
  sheet.addEventListener('click', (e) => { if (e.target === sheet) sheet.close(); });
  sheet.addEventListener('close', () => { sheet.style.transform = ''; if (tab === 'guardados') render(); });
  // Deslizar hacia abajo cierra, solo si el contenido está arriba del todo.
  let from = null, dy = 0;
  sheet.addEventListener('touchstart', (e) => { from = sheet.scrollTop <= 0 && e.touches.length === 1 ? e.touches[0].clientY : null; dy = 0; }, { passive: true });
  sheet.addEventListener('touchmove', (e) => {
    if (from === null) return;
    dy = e.touches[0].clientY - from;
    if (dy < 0) { from = null; dy = 0; }
    if (dy > 0 && e.cancelable) e.preventDefault();
    sheet.style.transform = dy > 0 ? `translateY(${dy}px)` : '';
  }, { passive: false });
  const end = () => { if (dy > 110) sheet.close(); sheet.style.transform = ''; from = null; dy = 0; };
  sheet.addEventListener('touchend', end); sheet.addEventListener('touchcancel', end);
}

function briefing() {
  const b = data.briefing;
  if (!b || Date.now() - b.date > 24 * HOUR) return [];
  const cards = Object.keys(TOPICS).map((k) => b.topics.find((t) => t.topic === k)).filter(Boolean)
    .map((t) => el('section', { 'data-topic': t.topic }, el('h3', {}, icon(t.topic), TOPICS[t.topic]), el('ul', {}, ...t.points.map((p) => el('li', {}, p)))));
  return [el('div', { class: 'section' }, el('h2', {}, 'Lo esencial')), el('div', { class: 'brief', role: 'group', 'aria-label': 'Lo esencial por tema', tabIndex: 0 }, ...cards)];
}

function go(next) { tab = next; query = ''; render(); scrollTo(0, 0); $('main').focus({ preventScroll: true }); }

// Portada: pesa la importancia y resta la antigüedad.
function home() {
  const score = (s) => s.importance * 8 - (Date.now() - s.date) / HOUR;
  const best = data.stories.filter((s) => Date.now() - s.date < 48 * HOUR).sort((a, b) => score(b) - score(a));
  if (!best.length) return [empty('hoy', 'No hay noticias de las últimas horas.')];
  const main = best.slice(0, 6).find((s) => s.image) ?? best[0];
  const out = [lead(main), ...briefing()];
  for (const k of Object.keys(TOPICS)) {
    const some = best.filter((s) => s.topic === k && s !== main).slice(0, 4);
    if (!some.length) continue;
    const all = el('button', { type: 'button', 'aria-label': `Ver todo de ${TOPICS[k]}` }, 'Ver todo');
    all.onclick = () => go(k);
    out.push(el('div', { class: 'section', 'data-topic': k }, icon(k), el('h2', {}, TOPICS[k]), all), rows(some));
  }
  return out;
}

function results() {
  const words = fold(query).split(/\s+/).filter(Boolean);
  const match = (s) => { const t = fold(`${s.title} ${s.summary} ${outlets(s).join(' ')}`); return words.every((w) => t.includes(w)); };
  const mine = tab === 'guardados';
  const found = (mine ? saved : data.stories.filter((s) => s.topic === tab)).filter(match);
  if (!found.length) return [query ? empty('search', 'Ninguna noticia coincide con la búsqueda.')
    : mine ? empty('guardados', 'Abre una noticia y toca el marcador para guardarla aquí. También podrás leer el resumen sin conexión.')
    : empty(tab, 'No hay noticias recientes de este tema.')];
  if (mine) return [rows(found, true)];
  if (query) return byDay(found);
  const [first, ...rest] = found;
  return [lead(first), ...byDay(rest)];
}

function status() {
  const p = $('status');
  if (!p || !data) return;
  p.textContent = [`Actualizado ${ago(data.updated)}`, offline && 'sin conexión',
    data.aiStatus === 'off' && 'resúmenes con IA sin activar', data.aiStatus === 'failed' && 'IA no disponible por ahora'].filter(Boolean).join(' · ');
}

function render() {
  $('tabs').replaceChildren(...Object.entries(TABS).map(([k, label]) => {
    const b = el('button', { type: 'button' }, icon(k), label);
    if (k === tab) b.setAttribute('aria-current', 'page');
    b.onclick = () => go(k);
    return b;
  }));
  const main = $('main');
  const head = el('div', { class: 'page' }, el('h2', {}, tab === 'hoy' ? longDate(Date.now()) : TABS[tab]), el('p', { id: 'status' }));
  if (!data && tab !== 'guardados') {
    main.replaceChildren(head, ...loading ? ['bone big', 'bone', 'bone'].map((c) => el('div', { class: c }))
      : [empty('refresh', 'No se pudieron cargar las noticias. Revisa tu conexión y vuelve a actualizar.')]);
    return;
  }
  if (tab === 'hoy') main.replaceChildren(head, ...home());
  else {
    const box = el('div', {}, ...results());
    const input = el('input', { type: 'search', value: query, placeholder: 'Buscar', 'aria-label': `Buscar en ${TABS[tab]}`, enterKeyHint: 'search' });
    input.oninput = () => { query = input.value; box.replaceChildren(...results()); };
    main.replaceChildren(head, el('div', { class: 'search' }, icon('search'), input), box);
  }
  status();
}

async function load(manual) {
  if (loading) return;
  loading = true; $('refresh').setAttribute('aria-busy', 'true');
  if (!data) render();
  try {
    const res = await fetch('data/news.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error(res.status);
    const next = await res.json();
    offline = res.headers.get('x-offline') === '1';
    const changed = next.updated !== data?.updated;
    data = next; loading = false;
    // No interrumpe si se está buscando.
    if (changed && !query) render();
  } catch { offline = true; loading = false; if (!data) render(); }
  $('refresh').removeAttribute('aria-busy');
  status();
  if (manual) $('live').textContent = offline ? 'Sin conexión' : 'Noticias actualizadas';
}

$('refresh').append(icon('refresh'));
$('refresh').onclick = () => load(true);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') { touch(); load(); } else store.set('last', Date.now());
});
setInterval(status, 60000);
setupSheet(); touch(); load();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
