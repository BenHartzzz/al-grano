import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseFeed, cleanUrl } from '../scripts/feeds.mjs';
import { run as realRun, addImages, pick, guessTopic } from '../scripts/update.mjs';

const now = Date.now();
const art = (id, topic = 'mundo', extra = {}) => ({ id, topic, url: `https://x.com/${id}`, title: `T ${id}`, source: 'X', date: now - 1000, excerpt: 'e', text: 't', ...extra });
const config = { maxAgeHours: 36, keepDays: 4, maxArticlesPerCall: 60, minImportance: 2, models: ['uno', 'dos'],
  topics: { pc: 'p', ia: 'i', mundo: 'm' }, sources: [{ name: 'X' }, { name: 'Y' }] };
const quiet = () => {};
const run = (o) => realRun({ lookup: async () => null, ...o });

async function server(handler) {
  const calls = [];
  const s = createServer((req, res) => {
    let b = ''; req.on('data', (d) => b += d).on('end', () => {
      const body = JSON.parse(b); calls.push(body);
      const out = handler(body, calls.length);
      res.statusCode = out.status ?? 200;
      res.end(JSON.stringify(out.status ? { error: 'x' } : { status: 'completed', steps: [{ type: 'thought' }, { type: 'model_output', content: [{ type: 'text', text: JSON.stringify(out) }] }] }));
    });
  });
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  return { calls, url: `http://127.0.0.1:${s.address().port}`, close: () => s.close() };
}
const temp = () => mkdtemp(join(tmpdir(), 'algrano-'));
const read = async (d, f = 'app/data/news.json') => JSON.parse(await readFile(join(d, f), 'utf8'));

test('lee RSS con CDATA, entidades y rastreadores', () => {
  const [a] = parseFeed(`<rss><item><title><![CDATA[Uno &amp; dos]]></title><link>https://a.com/n?utm_source=r&amp;id=3#x</link>
    <pubDate>Tue, 29 Dec 2026 10:57:18 GMT</pubDate><description>&lt;p&gt;Hola &amp;eacute;l&lt;/p&gt;</description></item></rss>`, { name: 'A', topic: 'pc' }, Date.parse('2026-12-30'));
  assert.equal(a.title, 'Uno & dos'); assert.equal(a.url, 'https://a.com/n?id=3'); assert.equal(a.excerpt, 'Hola él');
});
test('lee Atom y descarta enlaces peligrosos', () => {
  const [a] = parseFeed('<feed><entry><title>T</title><link rel="alternate" href="https://a.com/1"/><published>2026-12-01T00:00:00Z</published><summary>s</summary></entry></feed>', { name: 'A', topic: 'ia' });
  assert.equal(a.url, 'https://a.com/1'); assert.equal(cleanUrl('javascript:alert(1)'), null);
});
test('elige la imagen más grande y descarta videos', () => {
  const item = (x) => parseFeed(`<rss><item><title>T</title><link>https://a.com/1</link><pubDate>Tue, 29 Dec 2026 10:57:18 GMT</pubDate>${x}</item></rss>`, { name: 'A', topic: 'pc' })[0].image;
  assert.equal(item('<media:content width="140" url="https://i.com/a.jpg?w=1&amp;s=2"/><media:content width="700" url="https://i.com/b.jpg?w=7&amp;s=3"/>'), 'https://i.com/b.jpg?w=7&s=3');
  assert.equal(item('<media:content type="video/mp4" url="https://i.com/v.mp4"/><media:thumbnail url="https://i.com/t.jpg"/>'), 'https://i.com/t.jpg');
  assert.equal(item('<description><![CDATA[<p><img alt="x" src="https://i.com/c.jpg"></p>]]></description>'), 'https://i.com/c.jpg');
  assert.equal(item('<media:thumbnail width="240" url="https://ichef.bbci.co.uk/ace/ws/240/x/y.jpg"/>'), 'https://ichef.bbci.co.uk/ace/ws/800/x/y.jpg');
  assert.equal(item(''), null);
});
test('busca cada foto faltante una sola vez y respeta el tope', async () => {
  const st = (id) => ({ id, importance: 2, date: 1, sources: [{ url: id }] });
  const asked = []; const lookup = async (u) => { asked.push(u); return null; };
  const first = [st('a'), st('b')];
  await addImages(first, [], [], lookup, 1);
  assert.deepEqual(asked, ['a']); assert.equal(first[1].image, undefined);
  await addImages([st('a'), st('b')], [], first, lookup, 1);
  assert.deepEqual(asked, ['a', 'b']);
});
test('clasifica fuentes mixtas y reparte el cupo', () => {
  assert.equal(guessTopic(art('a', 'mixed', { title: 'OpenAI lanza algo' })), 'ia');
  assert.equal(guessTopic(art('a', 'mixed', { title: 'Receta de pan' })), null);
  const p = pick([...Array(9)].map((_, i) => art(`m${i}`)).concat(art('p1', 'pc')), 4);
  assert.ok(p.some((a) => a.topic === 'pc')); assert.equal(p.length, 4);
});
test('sin clave muestra titulares originales y tolera una fuente caída', async () => {
  const dir = await temp();
  await run({ config, dir, log: quiet, load: async (s) => { if (s.name === 'Y') throw new Error('caída'); return [art('a')]; } });
  const n = await read(dir);
  assert.equal(n.aiStatus, 'off'); assert.deepEqual(n.failed, ['Y']); assert.equal(n.stories[0].ai, false);
});
test('agrupa, actualiza historias, no repite artículos e ignora ids inventados', async () => {
  const dir = await temp();
  const story = (o) => ({ articles: [], existing: '', topic: 'mundo', importance: 4, title: 'T', summary: 'S', why: '', ...o });
  const s = await server((_, n) => n === 1
    ? { stories: [story({ articles: ['a', 'b'] }), story({ articles: ['falso'] })], briefing: [{ topic: 'mundo', points: ['p'] }] }
    : { stories: [story({ articles: ['c'], existing: 'a', title: 'Nuevo' })], briefing: [] });
  const go = (list) => run({ config, dir, key: 'k', endpoint: s.url, log: quiet, load: async () => list });
  await go([art('a'), art('b')]);
  await go([art('a'), art('b'), art('c')]);
  await go([art('a'), art('b'), art('c')]);
  s.close();
  const n = await read(dir);
  assert.equal(s.calls.length, 2);
  assert.deepEqual(JSON.parse(s.calls[1].input).articulos_nuevos.map((a) => a.id), ['c']);
  assert.equal(n.stories.length, 1); assert.equal(n.stories[0].title, 'Nuevo'); assert.equal(n.stories[0].sources.length, 3);
  assert.deepEqual(n.briefing.topics[0].points, ['p']);
});
test('usa el siguiente modelo si el primero agota la cuota', async () => {
  const dir = await temp();
  const s = await server((b) => b.model === 'uno' ? { status: 429 } : { stories: [], briefing: [] });
  await run({ config, dir, key: 'k', endpoint: s.url, log: quiet, load: async () => [art('a')] });
  s.close(); assert.equal((await read(dir)).aiStatus, 'ok');
});
test('si falla toda la IA, los artículos quedan pendientes', async () => {
  const dir = await temp();
  const s = await server(() => ({ status: 503 }));
  await run({ config, dir, key: 'k', endpoint: s.url, log: quiet, load: async () => [art('a')] });
  s.close();
  assert.equal((await read(dir)).aiStatus, 'failed'); assert.deepEqual(await read(dir, 'state.json'), {});
});
test('si no responde ninguna fuente, no pisa los datos', async () => {
  await assert.rejects(run({ config, dir: await temp(), log: quiet, load: async () => { throw new Error('x'); } }));
});
