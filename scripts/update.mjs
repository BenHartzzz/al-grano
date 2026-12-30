import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { fetchFeed, pageImage } from './feeds.mjs';
import { summarize } from './ai.mjs';

const HOUR = 3600e3;
const AI = /\b(ia|ai|a\.i\.|inteligencia artificial|openai|chatgpt|gpt|claude|anthropic|gemini|llm|deepmind|copilot|chatbots?|deepseek|mistral)\b/i;
const PC = /\b(pc|pcs|gpu|cpu|ram|ssd|nvidia|amd|intel|radeon|geforce|rtx|ryzen|windows|steam|port[aá]til(es)?|laptops?|monitor(es)?|videojuegos?|gaming)\b/i;

export const guessTopic = (a) => a.topic !== 'mixed' ? a.topic
  : AI.test(a.title) ? 'ia' : PC.test(a.title) ? 'pc' : null;

const clip = (s, n) => s.length <= n ? s : `${s.slice(0, n).replace(/\s+\S*$/, '')}…`;
const link = (a) => ({ name: a.source, url: a.url, title: a.title });

// Reparte el cupo entre temas para que ninguno tape a los demás.
export function pick(articles, max) {
  const groups = Object.values(Object.groupBy([...articles].sort((a, b) => b.date - a.date), (a) => a.topic));
  const out = [];
  for (let i = 0; out.length < max && groups.some((g) => i < g.length); i++)
    for (const g of groups) if (i < g.length && out.length < max) out.push(g[i]);
  return out;
}

export function merge(stories, result, articles, config) {
  const pending = new Map(articles.map((a) => [a.id, a]));
  const byId = new Map(stories.map((s) => [s.id, s]));
  for (const r of result.stories) {
    const used = (r.articles ?? []).map((id) => pending.get(id)).filter(Boolean);
    if (!used.length || !config.topics[r.topic] || !r.title?.trim() || !r.summary?.trim()) continue;
    used.forEach((a) => pending.delete(a.id));
    const old = byId.get(r.existing);
    if (!old && r.importance < config.minImportance) continue;
    const sources = [...(old?.sources ?? []), ...used.map(link)];
    const story = {
      id: old?.id ?? used[0].id, topic: r.topic, ai: true,
      importance: Math.max(1, Math.min(5, Math.round(r.importance) || 2)),
      title: r.title.trim(), summary: r.summary.trim(), why: (r.why ?? '').trim(),
      date: Math.max(old?.date ?? 0, ...used.map((a) => a.date)),
      image: old?.image ?? used.find((a) => a.image)?.image ?? null,
      sources: sources.filter((s, i) => sources.findIndex((x) => x.url === s.url) === i),
    };
    byId.set(story.id, story);
  }
  return [...byId.values()];
}

// Completa fotos: primero las de los RSS y las ya conocidas; luego, con un tope, las de cada nota.
export async function addImages(stories, articles, previous, lookup, limit = 40) {
  const known = new Map();
  for (const s of previous) for (const x of s.sources) if (s.image !== undefined) known.set(x.url, s.image);
  for (const a of articles) if (a.image) known.set(a.url, a.image);
  const missing = [];
  for (const s of stories) {
    if (s.image) continue;
    s.image = s.sources.map((x) => known.get(x.url)).find(Boolean) ?? null;
    if (!s.image && !s.sources.some((x) => known.has(x.url))) missing.push(s);
  }
  missing.sort((a, b) => b.importance - a.importance || b.date - a.date);
  // Las que exceden el tope quedan sin definir para intentarlas en la próxima vuelta.
  for (const s of missing.splice(limit)) delete s.image;
  for (let i = 0; i < missing.length; i += 8)
    await Promise.all(missing.slice(i, i + 8).map(async (s) => { s.image = await lookup(s.sources[0].url); }));
}

const readJson = async (file, fallback) => {
  try { return JSON.parse(await readFile(file, 'utf8')); }
  catch (e) { if (e.code === 'ENOENT') return fallback; throw e; }
};

export async function run({ config, dir, key, endpoint, now = Date.now(), log = console.log, load = fetchFeed, lookup = pageImage }) {
  const news = await readJson(`${dir}/app/data/news.json`, { stories: [], briefing: null });
  const seen = await readJson(`${dir}/state.json`, {});

  const results = await Promise.allSettled(config.sources.map(load));
  const failed = config.sources.filter((_, i) => results[i].status === 'rejected').map((s) => s.name);
  results.forEach((r, i) => { if (r.status === 'rejected') log(`Fuente ${config.sources[i].name}: ${r.reason.message}`); });
  if (failed.length === config.sources.length) throw new Error('No respondió ninguna fuente; se conservan las noticias anteriores.');

  const fresh = new Map();
  for (const a of results.flatMap((r) => r.value ?? []))
    if (now - a.date < config.maxAgeHours * HOUR && !seen[a.id]) fresh.set(a.id, a);

  let stories = news.stories.filter((s) => s.ai && now - s.date < config.keepDays * 24 * HOUR);
  let briefing = news.briefing;
  let aiStatus = key ? 'ok' : 'off';
  const batch = pick([...fresh.values()], config.maxArticlesPerCall);

  if (key && batch.length) {
    const recent = stories.filter((s) => now - s.date < 48 * HOUR);
    const result = await summarize({ articles: batch, stories: recent, config, key, endpoint, log });
    if (result) {
      stories = merge(stories, result, batch, config);
      for (const a of batch) seen[a.id] = now;
      const points = result.briefing.filter((b) => config.topics[b.topic] && b.points?.length);
      if (points.length) briefing = { date: now, topics: points };
    } else aiStatus = 'failed';
  }

  // Sin IA la app sigue sirviendo: muestra titular y extracto originales.
  if (aiStatus !== 'ok') {
    for (const a of pick([...fresh.values()].map((a) => ({ ...a, topic: guessTopic(a) })).filter((a) => a.topic), 90))
      stories.push({ id: a.id, topic: a.topic, ai: false, importance: 2, title: a.title,
        summary: clip(a.excerpt, 260), why: '', date: a.date, image: a.image ?? null, sources: [link(a)] });
  }

  await addImages(stories, results.flatMap((r) => r.value ?? []), news.stories, lookup);

  for (const id in seen) if (now - seen[id] > config.keepDays * 24 * HOUR) delete seen[id];
  stories.sort((a, b) => b.date - a.date);
  await mkdir(`${dir}/app/data`, { recursive: true });
  await writeFile(`${dir}/app/data/news.json`, JSON.stringify({ updated: now, aiStatus, failed, briefing, stories }, null, 1));
  await writeFile(`${dir}/state.json`, JSON.stringify(seen, null, 1));
  log(`${stories.length} historias, ${fresh.size} artículos nuevos, ${failed.length} fuentes con error`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const config = JSON.parse(await readFile('config.json', 'utf8'));
  await run({ config, dir: '.', key: process.env.GEMINI_API_KEY });
}
