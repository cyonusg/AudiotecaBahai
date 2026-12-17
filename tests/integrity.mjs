import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join, parse } from 'node:path';
import { readCatalogFiles } from '../src/lib/catalog-files.mjs';

export const origin = 'https://audiotecabahai.org';

export function checkJsonFiles(dir) {
  for (const file of readdirSync(dir, { recursive: true })) {
    if (!/\.(json|webmanifest)$/i.test(file)) continue;
    const path = join(dir, file);
    try {
      JSON.parse(readFileSync(path, 'utf8'));
    } catch (cause) {
      throw new Error(`JSON inválido en ${path}`, { cause });
    }
  }
}

export function readSources(root) {
  return inventory(readCatalogFiles(root));
}

// Un original puede cambiar de nombre. Las variantes optimizadas cambian también de bytes.
export function checkCovers(root) {
  const allowed = new Set();
  const hidden = new Set();
  for (const { catalog, entry: { data } } of readCatalogFiles(root)) {
    if (data.image) (catalog ? allowed : hidden).add(data.image);
  }
  const assets = join(root, 'src/assets');
  const files = readdirSync(assets);
  const hash = path => createHash('sha256').update(readFileSync(path)).digest('hex');
  const hashes = new Set();
  const stems = new Set();
  for (const file of hidden) {
    if (allowed.has(file)) continue;
    if (files.includes(file)) hashes.add(hash(join(assets, file)));
    stems.add(parse(file).name);
  }
  if (!stems.size) return;
  for (const file of allowed) {
    hashes.delete(hash(join(assets, file)));
    stems.delete(parse(file).name);
  }
  const dist = join(root, 'dist');
  for (const file of readdirSync(dist, { recursive: true, withFileTypes: true })) {
    if (!file.isFile()) continue;
    const path = join(file.parentPath, file.name);
    assert.ok(!hashes.has(hash(path)), 'Original de portada sin autorización: ' + path);
    if (!/\.(png|jpe?g|webp|svg)$/i.test(file.name)) continue;
    for (const stem of stems) {
      assert.ok(!file.name.startsWith(stem + '.'), 'Variante de portada sin autorización: ' + path);
    }
  }
}

export function inventory(items) {
  const details = new Map();
  const cards = [];
  const warnings = [];
  for (const item of items) {
    const { entry: { data }, id, catalog, detail, detailUrl } = item;
    if (detail && !detailUrl) {
      throw new Error(`Ficha aprobada sin ruta: ${id}. Revisar catálogo, ID, sinopsis, fuente y fecha.`);
    }
    if (!catalog) continue;
    cards.push('resumen-' + encodeURIComponent(id));
    if (detailUrl) details.set(detailUrl, item);
    if (!data.image) warnings.push(`${id}: falta portada`);
    if (!data.intro && !data.description?.trim()) warnings.push(`${id}: falta descripción editorial`);
    if (item.unconfirmedAudio) warnings.push(`${id}: enlace sin grabación confirmada`);
    if (item.hasAudio) {
      if (!item.voices.length) warnings.push(`${id}: falta narración acreditada`);
      if (!data.recording?.durationSeconds) warnings.push(`${id}: falta duración`);
    }
  }
  return { details, cards: cards.sort(), warnings, routes: ['/', ...details.keys()].sort() };
}

export function checkCoverage(expected, html, eligible, cards) {
  assert.deepEqual([...html].sort(), [...expected.routes, '/404.html'].sort(),
    'HTML fuera de catálogo o ficha aprobada ausente');
  assert.deepEqual([...eligible].sort(), expected.routes, 'URL elegibles distintas del catálogo');
  assert.deepEqual([...cards].sort(), expected.cards, 'Tarjeta ausente, duplicada o sin autorización');
}

export function checkCanonical(path, urls) {
  assert.deepEqual(urls, [origin + path], `Canónica ausente, duplicada o incorrecta en ${path}`);
}

export function checkSitemap(paths, urls) {
  assert.deepEqual([...urls].sort(), [...paths].map(path => origin + path).sort(),
    'El sitemap difiere de las URL elegibles');
}

export function checkLink(path, href, anchors) {
  assert.ok(href && href !== '#', `Enlace vacío en ${path}`);
  const url = new URL(href, origin + path);
  if (url.origin !== origin) return;
  const ids = anchors.get(url.pathname);
  assert.ok(ids, `Ruta interna rota: ${path} → ${url.pathname}`);
  if (url.hash) {
    const fragment = url.hash.slice(1);
    assert.ok(ids.has(fragment) || ids.has(decodeURIComponent(fragment)), `Ancla rota: ${path} → ${url.href}`);
  }
}
