import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { readCatalog, editorialSchema } from '../src/lib/editorial.mjs';
import { origin, inventory, readSources, checkCoverage, checkCanonical, checkCovers, checkJsonFiles, checkLink, checkSitemap } from './integrity.mjs';

const path = '/books/obra/';
const urls = [origin + '/', origin + path];
const pages = ['/', path];
function sample(fields = {}) {
  const data = editorialSchema.parse({
    title: 'Ejemplo', id: 'obra', status: 'published', catalog: true, detail: true,
    pdfUrl: 'https://example.org/obra.pdf', ...fields,
  });
  return inventory(readCatalog([{ collection: 'books', id: 'obra.md', body: 'Resumen', data }]));
}

test('Una ficha autorizada sin fuente falla y los datos opcionales ausentes solo avisan', () => {
  assert.throws(() => sample({ pdfUrl: undefined }), /Ficha aprobada sin ruta/);
  const result = sample();
  assert.deepEqual(result.routes, pages);
  assert.ok(result.warnings.some(w => w.includes('portada')));
  assert.deepEqual(sample({ detail: false }).routes, ['/']);
});

test('Detecta fichas que faltan y borradores filtrados como rutas o tarjetas', () => {
  const all = [...pages, '/404.html'];
  const draft = sample({ status: 'draft' });
  assert.throws(() => checkCoverage(sample(), ['/', '/404.html'], ['/'], []), /HTML/);
  assert.throws(() => checkCoverage(draft, all, ['/'], []), /HTML/);
  assert.throws(() => checkCoverage(draft, ['/', '/404.html'], ['/'], ['resumen-obra']), /Tarjeta/);
  assert.throws(() => checkCoverage(sample(), all, ['/'], ['resumen-obra']), /elegibles/);
});

test('Un enlace pendiente genera un aviso sin reclamar créditos ni duración', () => {
  const item = sample({ image: 'obra.jpg', intro: 'Resumen', spotifyUrl: 'https://open.spotify.com/episode/prueba' });
  assert.deepEqual(item.warnings, ['obra: enlace sin grabación confirmada']);
});

test('Rechaza portadas privadas renombradas y variantes, y admite usos compartidos autorizados', t => {
  const root = mkdtempSync(join(tmpdir(), 'audioteca-portadas-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const dir of ['src/content/books', 'src/content/prayers', 'src/content/mcuj', 'src/assets', 'dist/_astro']) {
    mkdirSync(join(root, dir), { recursive: true });
  }
  const fields = 'title: Ejemplo\nimage: reservada.jpg\n';
  writeFileSync(join(root, 'src/content/books/nuevo.md'), '---\n' + fields + '---\n');
  writeFileSync(join(root, 'src/assets/reservada.jpg'), 'original');
  const copy = join(root, 'dist/_astro/otro-nombre.jpg');
  writeFileSync(copy, 'original');
  assert.throws(() => checkCovers(root), /Original de portada/);
  rmSync(copy);
  writeFileSync(join(root, 'dist/_astro/reservada.abc_123.webp'), 'variante');
  assert.throws(() => checkCovers(root), /Variante de portada/);
  writeFileSync(join(root, 'src/content/books/visible.md'), '---\n' + fields + 'status: published\ncatalog: true\n---\n');
  checkCovers(root);
});

test('Rechaza dos canónicas y la reutilización de la canónica de otra página', () => {
  assert.throws(() => checkCanonical(path, [urls[1], urls[1]]), /Canónica/);
  assert.throws(() => checkCanonical(path, [urls[0]]), /Canónica/);
});

test('Rechaza rutas y anclas internas rotas, sin depender de la red externa', () => {
  const anchors = new Map([['/', new Set(['content'])]]);
  assert.throws(() => checkLink('/', path, anchors), /Ruta interna/);
  assert.throws(() => checkLink('/', '#ausente', anchors), /Ancla/);
  checkLink('/', '#content', anchors);
  checkLink('/', 'https://example.invalid/recurso', anchors);
});

test('Rechaza omisiones, excesos y duplicados en sitemap', () => {
  for (const actual of [urls.slice(1), [...urls, origin + '/404.html'], [...urls, urls[0]]]) {
    assert.throws(() => checkSitemap(pages, actual), /sitemap/);
  }
});

test('Un archivo JSON o manifiesto inválido detiene la verificación', t => {
  const dir = mkdtempSync(join(tmpdir(), 'audioteca-json-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const file of ['datos.json', 'site.webmanifest']) {
    writeFileSync(join(dir, file), '{"id":}');
    assert.throws(() => checkJsonFiles(dir), /JSON inválido/);
    rmSync(join(dir, file));
  }
});

test('La plantilla semanal se admite como borrador y no genera tarjeta ni ficha', t => {
  const root = mkdtempSync(join(tmpdir(), 'audioteca-plantilla-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const collections = ['books', 'prayers', 'mcuj'];
  for (const name of collections) mkdirSync(join(root, 'src/content', name), { recursive: true });
  for (const collection of collections) {
    const dir = join(root, 'src/content', collection);
    const file = join(dir, 'nuevo.md');
    copyFileSync('docs/plantillas/registro.md', file);
    const draft = readSources(root);
    assert.deepEqual(draft.cards, []);
    assert.deepEqual(draft.routes, ['/']);
    rmSync(file);
  }
});
