const TOPICS = { mundo: 'Mundo', ia: 'IA', pc: 'PC' };
const TABS = { hoy: 'Hoy', ...TOPICS, guardados: 'Guardados' };
const HOUR = 3600e3;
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
const safe = (u) => /^https?:\/\//i.test(u) ? u : '#';
const fold = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

function ago(t) {
  const m = Math.max(0, Math.round((Date.now() - t) / 60000));
  if (m < 1) return 'ahora';
  if (m < 60) return `hace ${m} min`;
  if (m < 1440) return `hace ${Math.floor(m / 60)} h`;
  return m < 2880 ? 'hace 1 día' : `hace ${Math.floor(m / 1440)} días`;
}

function storyCard(s) {
  const isSaved = saved.some((x) => x.id === s.id);
  const save = el('button', { type: 'button', 'aria-pressed': String(isSaved) }, isSaved ? 'Guardada' : 'Guardar');
  save.onclick = () => {
    const had = saved.some((x) => x.id === s.id);
    saved = had ? saved.filter((x) => x.id !== s.id) : [s, ...saved];
    store.set('saved', saved);
    save.setAttribute('aria-pressed', String(!had));
    save.textContent = had ? 'Guardar' : 'Guardada';
  };
  const seen = new Set();
  const links = s.sources.filter((x) => !seen.has(x.name) && seen.add(x.name)).slice(0, 4)
    .map((x) => el('a', { href: safe(x.url), target: '_blank', rel: 'noopener noreferrer', title: x.title }, x.name));
  return el('article', { class: 'story', 'data-topic': s.topic },
    el('div', { class: 'meta' }, el('b', {}, TOPICS[s.topic]), el('span', {}, ago(s.date)),
      s.importance >= 5 && el('b', {}, 'Muy importante'),
      since > 0 && s.date > since && el('span', { class: 'new' }, 'Nueva')),
    el('h3', {}, s.title),
    s.summary && el('p', {}, s.summary),
    s.why && el('p', { class: 'why' }, el('b', {}, 'Por qué importa: '), s.why),
    el('div', { class: 'links' }, ...links, save));
}

const list = (stories, empty) => stories.length ? stories.map(storyCard) : [el('p', { class: 'empty' }, empty)];

function briefing() {
  const b = data.briefing;
  if (!b || Date.now() - b.date > 24 * HOUR) return null;
  const box = el('section', { class: 'brief' }, el('h2', {}, 'Lo esencial'), el('p', { class: 'when' }, `Resumido por IA ${ago(b.date)}`));
  for (const key of Object.keys(TOPICS)) {
    const t = b.topics.find((x) => x.topic === key);
    if (t) box.append(el('h3', { 'data-topic': key }, TOPICS[key]), el('ul', { 'data-topic': key }, ...t.points.map((p) => el('li', {}, p))));
  }
  return box;
}

// Destacadas: pesa la importancia y resta la antigüedad; máximo 5 por tema.
function top() {
  const score = (s) => s.importance * 8 - (Date.now() - s.date) / HOUR;
  const count = {};
  return data.stories.filter((s) => Date.now() - s.date < 36 * HOUR)
    .sort((a, b) => score(b) - score(a))
    .filter((s) => (count[s.topic] = (count[s.topic] ?? 0) + 1) <= 5);
}

function results() {
  const words = fold(query).split(/\s+/).filter(Boolean);
  const match = (s) => { const t = fold(`${s.title} ${s.summary} ${s.sources.map((x) => x.name).join(' ')}`); return words.every((w) => t.includes(w)); };
  if (tab === 'guardados') return list(saved.filter(match), query ? 'Ninguna noticia guardada coincide con la búsqueda.' : 'Toca «Guardar» en una noticia para tenerla aquí, también sin conexión.');
  return list(data.stories.filter((s) => s.topic === tab && match(s)), query ? 'Ninguna noticia coincide con la búsqueda.' : 'No hay noticias recientes de este tema.');
}

function render() {
  $('tabs').replaceChildren(...Object.entries(TABS).map(([k, label]) => {
    const b = el('button', { type: 'button' }, label);
    if (k === tab) b.setAttribute('aria-current', 'page');
    b.onclick = () => { tab = k; query = ''; render(); scrollTo(0, 0); $('main').focus({ preventScroll: true }); };
    return b;
  }));
  const main = $('main');
  if (!data && tab !== 'guardados') {
    main.replaceChildren(el('p', { class: 'empty' }, loading ? 'Cargando noticias…' : 'No se pudieron cargar las noticias. Revisa tu conexión y toca «Actualizar».'));
    return;
  }
  if (tab === 'hoy') {
    main.replaceChildren(...[briefing(), el('h2', {}, 'Destacadas'), ...list(top(), 'No hay noticias de las últimas horas.')].filter(Boolean));
    return;
  }
  const box = el('div', {}, ...results());
  const input = el('input', { class: 'search', type: 'search', value: query, placeholder: `Buscar en ${TABS[tab]}`, 'aria-label': `Buscar en ${TABS[tab]}`, enterKeyHint: 'search' });
  input.oninput = () => { query = input.value; box.replaceChildren(...results()); };
  main.replaceChildren(input, box);
}

function status() {
  if (!data) { $('status').textContent = ''; return; }
  const parts = [`Actualizado ${ago(data.updated)}`];
  if (offline) parts.push('sin conexión');
  if (data.aiStatus === 'off') parts.push('resúmenes con IA sin activar');
  if (data.aiStatus === 'failed') parts.push('IA no disponible por ahora');
  $('status').textContent = parts.join(' · ');
}

async function load() {
  if (loading) return;
  loading = true; $('refresh').disabled = true;
  if (!data) render();
  try {
    const res = await fetch('data/news.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error(res.status);
    const next = await res.json();
    offline = res.headers.get('x-offline') === '1';
    const changed = next.updated !== data?.updated;
    data = next; loading = false;
    if (changed) render();
  } catch { offline = true; loading = false; if (!data) render(); }
  $('refresh').disabled = false;
  status();
}

$('refresh').onclick = load;
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') { touch(); load(); } else store.set('last', Date.now());
});
setInterval(status, 60000);
touch(); load();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
