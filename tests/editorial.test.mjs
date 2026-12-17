import assert from 'node:assert/strict';
import { test } from 'node:test';
import { editorialSchema, readCatalog, catalogOrder } from '../src/lib/editorial.mjs';

const spotify = 'https://open.spotify.com/episode/prueba';
const youtube = 'https://youtu.be/prueba';
const work = {
  id: 'obra', date: '1863-1868',
  credits: [
    { name: 'A', roles: ['author', 'compiler'] },
    { name: 'B', roles: ['author'] },
  ],
};
const edition = { id: 'edicion', workId: 'obra', language: 'es', source: 'Referencia de ensayo' };
const recording = {
  id: 'lectura', editionId: 'edicion', releaseDate: '2024-07',
  credits: [{ name: 'C', roles: ['narrator', 'postProduction'] }],
  chapters: [{ id: 'a', position: 1, title: 'A' }, { id: 'b', position: 2, title: 'B' }],
};
const distribution = [{ platform: 'spotify', recordingId: 'lectura', url: spotify }];
const full = { work, edition, recording, distribution };

function entry(data, id = 'prueba.md', collection = 'books') {
  return { collection, id, data: editorialSchema.parse({ title: 'Ensayo', ...data }) };
}
const read = data => readCatalog([entry(data)])[0];

test('Solo se anuncia una grabación confirmada con destino activo', () => {
  for (const url of [spotify, youtube]) {
    const pending = read({ url, voices: ['Voz de ensayo'], postProduction: 'Producción de ensayo' });
    assert.equal(pending.hasAudio, false);
    assert.equal(pending.unconfirmedAudio, true);
    assert.deepEqual(Object.values(pending.links), [url]);
    assert.deepEqual(pending.voices, []);
    assert.equal(pending.postProduction, undefined);
    assert.equal(read({ url, audio: 'available' }).hasAudio, true);
    const unavailable = read({ url, audio: 'unavailable' });
    assert.deepEqual(unavailable.links, {});
    assert.ok(!unavailable.hasAudio && !unavailable.unconfirmedAudio);
  }
  assert.equal(read(full).hasAudio, true);
  assert.equal(read({ work, edition, recording }).hasAudio, false);
  assert.equal(read({ ...full, audio: 'unavailable' }).hasAudio, false);
});

test('Dos autores, roles múltiples, narración, capítulos y distribución externa', () => {
  const item = read({ ...full, status: 'published', catalog: true, audio: 'available' });
  assert.deepEqual(item.entry.data.work.credits, work.credits);
  assert.deepEqual(item.entry.data.recording.chapters, recording.chapters);
  assert.deepEqual(item.voices, ['C']);
  assert.equal(item.postProduction, 'C');
  assert.deepEqual(item.links, { spotify });
  assert.ok(item.catalog && item.hasAudio && !item.detail);
});

test('Las fechas conservan su precisión y pubDate no se convierte en estreno', () => {
  for (const date of [1858, '1858', '1863-1868', '2020-02', '2020-02-29']) {
    const { data } = entry({ pubDate: date, work: { ...work, date } });
    assert.equal(data.work.date, String(date));
    assert.equal(data.recording, undefined);
  }
  for (const date of ['2023-02-29', '2025-13', '1868-1863']) {
    assert.throws(() => entry({ work: { ...work, date } }));
  }
});

test('Se distinguen año aproximado de escritura y año de publicación de la obra', () => {
  const fields = { id: 'texto', approximateYear: 1891, publicationYear: 2016 };
  const { data } = entry({ work: fields });
  assert.equal(data.work.approximateYear, '1891');
  assert.equal(data.work.publicationYear, '2016');
  assert.throws(() => entry({ work: { ...fields, date: 1891 } }));
  assert.throws(() => entry({ work: { ...fields, publicationYear: 2016.5 } }));
});

test('IDs repetidos en archivos distintos, incluso borradores y otras colecciones', () => {
  for (const fields of [{ id: 'igual' }, { work }]) {
    assert.throws(() => readCatalog([entry(fields), entry(fields, 'otro.md', 'mcuj')]), /ID duplicado/);
  }
  assert.throws(() => entry({ ...full, recording: { ...recording, chapters: [
    recording.chapters[0], { ...recording.chapters[1], id: 'a' },
  ] } }), /capítulo duplicado/);
});

test('Referencias colgantes y capítulos fuera de orden son inválidos', () => {
  for (const fields of [{ edition }, { recording }, { distribution },
    { ...full, edition: { ...edition, workId: 'otra' } }]) {
    assert.throws(() => entry(fields), /Referencia/);
  }
  assert.throws(() => entry({ ...full, recording: {
    ...recording, chapters: [...recording.chapters].reverse(),
  } }), /Orden de capítulos/);
});

test('La autorización es independiente del audio y una ficha oculta no genera una ruta huérfana', () => {
  const item = read({ status: 'published', catalog: true, url: '#' });
  assert.ok(item.catalog && !item.hasAudio && !item.detail);
  const [pilot] = readCatalog([entry({ detail: true, catalog: false, audio: 'unavailable', url: spotify }, '6.-mashriqul-adhkar.md')]);
  assert.ok(!pilot.catalog && !pilot.hasAudio);
  assert.ok(pilot.detail);
  assert.equal(pilot.detailUrl, undefined);
  assert.throws(() => read({ url: '#', audio: 'available' }), /sin enlace/);
});

test('Las cuatro URL se contrastan por plataforma sin resolver discrepancias por prioridad', () => {
  assert.deepEqual(read({ url: '#', listenUrl: spotify, spotifyUrl: spotify, youtubeUrl: youtube }).links, { spotify, youtube });
  assert.deepEqual(read({ listenUrl: youtube }).links, { youtube });
  assert.throws(() => read({ url: spotify, listenUrl: spotify + '2' }), /revisar destinos/);
  assert.throws(() => read({ ...full, spotifyUrl: spotify + '2' }), /revisar destinos/);
  assert.throws(() => read({ youtubeUrl: spotify }), /revisar plataforma/);
  assert.throws(() => read({ url: 'javascript:void(0)' }));
});

test('Un registro nuevo es borrador por defecto y se puede retirar una ficha heredada', () => {
  for (const item of [
    read({ catalog: true, detail: true, url: spotify }),
    readCatalog([entry({ status: 'draft' }, '6.-mashriqul-adhkar.md')])[0],
    readCatalog([entry({ draft: true }, '01082014.md', 'mcuj')])[0],
  ]) assert.ok(!item.catalog && !item.detail && !item.detailUrl);
});

test('Estreno primero y desempate reproducible independientemente del orden de lectura', () => {
  const entries = ['31122025', '30122021', '19032025', '01082014'].map(id =>
    entry({ tags: id === '01082014' ? ['Estreno'] : [] }, id + '.md', 'mcuj'));
  assert.deepEqual(readCatalog(entries).sort(catalogOrder).map(item => item.entry.id),
    ['01082014.md', '19032025.md', '30122021.md', '31122025.md']);
});

test('Solo se enlazan fichas con permiso, ID estable, sinopsis y fuente', () => {
  const data = { id: 'obra', status: 'published', catalog: true, detail: true, pdfUrl: 'https://example.org/obra.pdf' };
  const card = changes => readCatalog([{ ...entry({ ...data, ...changes }), body: 'Sinopsis' }])[0];
  assert.equal(card({}).detailUrl, '/books/obra/');
  for (const changes of [{ detail: false }, { catalog: false }, { id: undefined }, { pdfUrl: undefined }, { status: 'draft' }]) {
    assert.equal(card(changes).detailUrl, undefined);
  }
  assert.equal(read(data).detailUrl, undefined);
});

test('Mensajes de la misma fecha mantienen rutas distintas y se descartan fechas sin respaldo', () => {
  const message = (id, date) => ({
    ...entry({
      id, status: 'published', catalog: true, detail: true,
      work: { id, date, source: 'https://www.bahai.org/library/authoritative-texts/the-universal-house-of-justice/messages/20211230_001/1' },
    }, id + '.md', 'mcuj'), body: 'Sinopsis',
  });
  const items = readCatalog(['a', 'b'].map(id => message(id, '2021-12-30')));
  assert.deepEqual(items.map(item => item.detailUrl), ['/mensajes/2021-12-30-a/', '/mensajes/2021-12-30-b/']);
  for (const date of ['2021', '2021-12-31']) assert.equal(readCatalog([message('c', date)])[0].detailUrl, undefined);
});

test('La duración opcional requiere segundos enteros positivos y seguros', () => {
  for (const durationSeconds of [0, -3, 1.5, '60', Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => entry({ ...full, recording: { ...recording, durationSeconds } }));
  }
});
