import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, createReadStream, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { after, test } from 'node:test';
import { parse } from 'parse5';
import sharp from 'sharp';
import { resourceCodes } from '../src/lib/resource-codes.mjs';
import { parseSitemap, parseSitemapIndex } from 'sitemap';
import {
  origin, readSources, checkJsonFiles, checkCoverage, checkCovers, checkCanonical, checkSitemap, checkLink,
} from './integrity.mjs';

const pilot = '/books/6-mashriqul-adhkar/';
const instagram = 'https://www.instagram.com/audiotecabahai/';

// Compilar en una copia protege las cachés y dist locales.
const work = mkdtempSync(join(tmpdir(), 'audioteca-seo-'));
const cleanUp = () => rmSync(work, { recursive: true, force: true });
after(cleanUp);
function build() {
  execFileSync(process.execPath, ['node_modules/astro/astro.js', 'build'], {
    cwd: work, stdio: 'inherit', env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1' },
  });
  checkCovers(work);
}
const dist = join(work, 'dist');
let expected;
try {
  for (const name of ['src', 'public', 'package.json', 'package-lock.json', 'astro.config.mjs',
    'tailwind.config.js', 'tsconfig.json', 'node_modules']) {
    cpSync(name, join(work, name), { recursive: true, verbatimSymlinks: true });
  }
  checkJsonFiles(join(work, 'src'));
  checkJsonFiles(join(work, 'public'));
  expected = readSources(work);
  for (const warning of expected.warnings) console.warn('Aviso editorial — ' + warning);
  build();
  // Astro genera los tipos de las colecciones durante la compilación.
  execFileSync(process.execPath, ['node_modules/typescript/bin/tsc', '--noEmit', '--pretty', 'false'],
    { cwd: work, stdio: 'inherit' });
  checkJsonFiles(dist);
} catch (error) {
  cleanUp();
  throw error;
}

function elements(root) {
  const nodes = [];
  function visit(node) {
    if (node.tagName) {
      const attrs = Object.fromEntries(node.attrs.map(({ name, value }) => [name, value]));
      nodes.push({ tag: node.tagName, attrs, node });
    }
    node.childNodes?.forEach(visit);
  }
  visit(root);
  return tag => nodes.filter(el => tag === '*' || el.tag === tag);
}

function text(node) {
  return node.value ?? (node.childNodes ?? []).map(text).join('');
}

function one(values, label) {
  assert.equal(values.length, 1, label);
  assert.ok(values[0]?.trim(), label);
  return values[0];
}

function localFile(url) {
  const asset = new URL(url);
  assert.equal(asset.origin, origin);
  const path = join(dist, asset.pathname);
  assert.ok(statSync(path).isFile(), url);
  return path;
}

const pages = new Map();
const html = new Map();
for (const file of readdirSync(dist, { recursive: true }).filter(f => f.endsWith('.html'))) {
  const path = '/' + file.split(sep).join('/').replace(/(^|\/)index\.html$/, '$1');
  assert.ok(!html.has(path), 'Ruta HTML duplicada: ' + path);
  const get = elements(parse(readFileSync(join(dist, file), 'utf8')));
  html.set(path, get);
  for (const script of get('script')) {
    if (['application/json', 'application/ld+json'].includes(script.attrs.type)) JSON.parse(text(script.node));
  }
  const excluded = get('meta').some(({ attrs }) =>
    /^refresh$/i.test(attrs['http-equiv']) ||
    (/^(robots|googlebot|bingbot)$/i.test(attrs.name) && /\b(noindex|none)\b/i.test(attrs.content)));
  if (!excluded && !/^\/[45]\d\d(\.html|\/)?$/.test(path)) pages.set(path, get);
}

test('Cada autorización tiene su salida y ningún borrador genera HTML o tarjeta', () => {
  const files = readdirSync(dist, { recursive: true });
  assert.ok(!files.some(f => f.split(sep).includes('seo-implementation')), 'Investigación publicada');
  const cards = pages.get('/')('dialog').map(d => d.attrs.id);
  checkCoverage(expected, html.keys(), pages.keys(), cards);
  const destinations = new Set();
  for (const [path, item] of expected.details) {
    const links = pages.get(path)('a').map(link => link.attrs.href);
    for (const url of [...Object.values(item.links), item.entry.data.pdfUrl].filter(Boolean)) {
      assert.ok(links.includes(url), 'Falta destino en ' + path);
      destinations.add(url);
    }
  }
  console.log('Inventario local — ' + JSON.stringify({
    rutas: expected.routes, fichas: expected.details.size, destinos: destinations.size,
    avisos: expected.warnings.length,
  }));
});

test('Tarjetas, sinopsis y fichas comparten códigos y destinos de medición', () => {
  const home = pages.get('/');
  const marked = get => get('a').filter(a => a.attrs['data-destination']);
  const codes = new Set();
  for (const [path, item] of expected.details) {
    const code = resourceCodes.get(item.id);
    assert.match(code, /^r[0-9]{6}$/);
    assert.ok(!codes.has(code), item.id);
    codes.add(code);
    const destinations = { ...item.links };
    if (item.entry.data.pdfUrl) {
      destinations[item.entry.collection === 'mcuj' ? 'texto' : 'pdf'] = item.entry.data.pdfUrl;
    }
    const links = marked(pages.get(path));
    assert.equal(links.length, Object.values(destinations).filter(Boolean).length);
    for (const { attrs } of links) {
      const destination = attrs['data-destination'];
      assert.equal(attrs['data-resource'], code);
      assert.equal(destinations[destination], attrs.href);
      assert.equal(marked(home).filter(link => link.attrs['data-resource'] === code &&
        link.attrs['data-destination'] === destination && link.attrs.href === attrs.href).length, 2);
    }
  }
  for (const get of pages.values()) {
    assert.ok(get('*').some(el => el.attrs.id === 'analytics-consent' && 'hidden' in el.attrs));
    assert.ok(!get('script').some(el => el.attrs.src?.includes('googletagmanager.com')));
    assert.equal(get('iframe').length, 0);
  }
});

test('La importación de Logo coincide con cada segmento de la ruta', () => {
  const menu = readFileSync('src/components/menu.astro', 'utf8');
  assert.match(menu, /import\s+Logo\s+from\s+['"]\.\/Logo\.astro['"]/);
  let dir = '.';
  for (const part of ['src', 'components', 'Logo.astro']) {
    assert.ok(readdirSync(dir).includes(part), part);
    dir = join(dir, part);
  }
});

test('El hero y el pie de página enlazan al mismo Instagram sin cargar contenido externo', () => {
  const hero = pages.get('/')('section').find(section => section.attrs.id === 'hero');
  const sections = [hero, ...[...pages.values()].map(get => get('footer')[0])];
  for (const { node } of sections) {
    const section = elements(node);
    const links = section('a').filter(a => a.attrs.href === instagram);
    assert.equal(links.length, 1);
    const [link] = links;
    assert.match(text(link.node), /Instagram/);
    assert.equal(link.attrs.target, '_blank');
    assert.match(link.attrs.rel, /\bnoopener\b/);
    assert.match(link.attrs.rel, /\bnoreferrer\b/);
    assert.ok(!section('*').some(el => el.attrs.src?.includes('instagram.com')));
  }
});

test('Se conservan las rutas públicas y los enlaces de las fichas', () => {
  assert.ok(pages.has('/'));
  const homeLinks = pages.get('/')('a').map(({ attrs }) => attrs.href);
  const approved = [
    pilot, '/books/cuatro-valles/', '/books/epistola-al-hijo-del-lobo/', '/books/palabras-ocultas/',
    '/books/proclamacion-de-bahaullah/', '/books/siete-valles/', '/oraciones/tabla-de-ahmad/',
    '/mensajes/01082014/', '/mensajes/2021-12-30-plan-de-nueve-anos/',
    '/mensajes/2025-03-19-familia/', '/mensajes/2025-12-31-avances-del-plan/',
  ];
  for (const path of approved) assert.ok(pages.has(path) && homeLinks.includes(path), path);
  for (const path of [pilot, '/mensajes/01082014/']) {
    const links = pages.get(path)('a').map(({ attrs }) => attrs.href);
    assert.ok(links.some(url => url.startsWith('https://open.spotify.com/')), path);
    assert.ok(links.some(url => /^https:\/\/(www\.youtube\.com|youtu\.be)\//.test(url)), path);
  }
});

for (const [path, get] of pages) {
  test(`${path} tiene un H1 y metadatos únicos y coherentes`, () => {
    one(get('h1').map(({ node }) => text(node)), 'h1');
    const title = one(get('title').map(({ node }) => text(node)), 'title');
    assert.equal(title.match(/Audioteca Bahá'í/g)?.length, 1);
    checkCanonical(path, get('link').filter(el => el.attrs.rel === 'canonical').map(el => el.attrs.href));
    const canonical = origin + path;

    const meta = new Map();
    for (const { attrs } of get('meta')) {
      const key = attrs.property ?? attrs.name;
      if (!/^(description$|robots$|og:|twitter:|article:)/.test(key)) continue;
      assert.ok(!meta.has(key) && attrs.content?.trim(), key);
      assert.notEqual(attrs.content, '@gndx');
      meta.set(key, attrs.content);
    }
    assert.ok(meta.has('description'));
    assert.equal(meta.get('robots'), 'index, follow, max-image-preview:large');
    assert.equal(meta.get('og:url'), canonical);
    for (const prefix of ['og', 'twitter']) {
      assert.equal(meta.get(prefix + ':title'), title);
      assert.equal(meta.get(prefix + ':description'), meta.get('description'));
    }
    assert.equal(meta.get('twitter:image'), meta.get('og:image'));
    localFile(meta.get('og:image'));
    for (const { attrs } of get('link')) {
      if (['icon', 'apple-touch-icon', 'manifest'].includes(attrs.rel)) {
        localFile(new URL(attrs.href, origin));
      }
    }
  });

  test(`${path} relaciona un grafo seguro con el HTML y la canónica`, () => {
    const graph = readGraph(get);
    const ids = new Set(graph.map(node => node['@id']));
    assert.equal(ids.size, graph.length);
    assert.doesNotMatch(JSON.stringify(graph), /SearchAction|\/buscar|contentUrl|embedUrl|\.mp3|FAQPage/);
    const organization = graph.find(node => node['@type'] === 'Organization');
    assert.deepEqual(organization.sameAs, [instagram]);
    const record = expected.details.get(path);
    const publicationYear = record?.entry.data.work?.publicationYear;
    const published = graph.filter(node => 'datePublished' in node);
    assert.deepEqual(published.map(node => [node['@type'], node.datePublished]),
      publicationYear ? [[path.startsWith('/books/') ? 'Book' : 'CreativeWork', publicationYear]] : []);
    function check(value, key) {
      assert.ok(value != null && value !== '', key);
      if (typeof value === 'object') {
        assert.ok(Object.keys(value).length, key);
        if ('sameAs' in value) assert.equal(value, organization);
        for (const [k, v] of Object.entries(value)) check(v, k);
      } else if (typeof value === 'string') {
        assert.ok(value.trim(), key);
        if (key === '@id') assert.ok(ids.has(value), value);
        if (['@id', 'url', 'item', 'image', 'logo'].includes(key)) {
          assert.equal(new URL(value).origin, origin);
        }
      }
    }
    check(graph);
    const canonical = origin + path;
    const entity = type => graph.find(node => node['@type'] === type);
    const website = entity('WebSite');
    const page = entity('WebPage');
    assert.equal(organization['@id'], origin + '/#organization');
    assert.equal(website['@id'], origin + '/#website');
    assert.equal(website.url, origin + '/');
    assert.equal(organization.url, website.url);
    localFile(organization.logo);
    assert.equal(website.publisher['@id'], organization['@id']);
    assert.equal(page.isPartOf['@id'], website['@id']);
    assert.equal(page['@id'], canonical + '#webpage');
    assert.equal(page.url, canonical);
    assert.equal(page.name, text(get('title')[0].node));
    assert.equal(page.description, get('meta').find(m => m.attrs.name === 'description').attrs.content);
    assert.ok(get('p').some(p => text(p.node).trim() === page.description));
    assert.equal(page.image, get('meta').find(m => m.attrs.property === 'og:image').attrs.content);

    if (path === '/') {
      assert.equal(page.mainEntity['@id'], entity('ItemList')['@id']);
      assert.equal(entity('BreadcrumbList'), undefined);
      const selection = get('article').flatMap(({ node }) => {
        const card = elements(node);
        return card('a').filter(a => 'data-detail' in a.attrs)
          .map(a => ({ name: text(card('h3')[0].node), url: origin + a.attrs.href }));
      });
      assert.deepEqual(entity('ItemList').itemListElement, selection.map((entry, i) =>
        ({ '@type': 'ListItem', position: i + 1, ...entry })));
      return;
    }
    assert.equal(entity('ItemList'), undefined);
    const nav = get('nav').find(n => n.attrs['aria-label'] === 'Ruta de navegación');
    const crumbs = elements(nav.node)('li').map(({ node }, i) => {
      const anchor = elements(node)('a')[0];
      return { '@type': 'ListItem', position: i + 1, name: text(node).trim().replace(/^\/\s*/, ''),
        item: anchor ? origin + anchor.attrs.href : canonical };
    });
    assert.equal(page.breadcrumb['@id'], entity('BreadcrumbList')['@id']);
    assert.deepEqual(entity('BreadcrumbList').itemListElement, crumbs);
    const work = entity(path.startsWith('/books/') ? 'Book' : 'CreativeWork');
    assert.equal(work['@id'], canonical + '#work');
    assert.ok(work.name.includes(text(get('h1')[0].node).trim()));
    const main = elements(get('main')[0].node);
    const links = main('a').map(a => a.attrs.href);
    assert.equal(work.citation, record.entry.data.work?.source);
    if (work.citation) {
      assert.ok(links.includes(work.citation) || text(get('main')[0].node).includes(work.citation));
    }
    for (const author of [work.author].flat().filter(Boolean)) assert.ok(text(get('main')[0].node).includes(author.name));
    if (path.startsWith('/mensajes/')) {
      assert.ok(work.citation.includes('/messages/' + work.dateCreated.replaceAll('-', '') + '_'));
    } else assert.equal(work.dateCreated, undefined);
    const audio = entity('Audiobook');
    const platforms = links.filter(url => /spotify\.com|youtu(be\.com|\.be)/.test(url));
    assert.deepEqual((page.relatedLink ?? []).sort(), platforms.sort());
    const data = record.entry.data;
    assert.equal(Boolean(audio), platforms.length > 0 && (data.audio === 'available' || !!data.recording));
    assert.equal(page.mainEntity['@id'], (audio ?? work)['@id']);
    if (audio) {
      assert.equal(audio['@id'], canonical + '#audiobook');
      assert.equal(audio.isBasedOn['@id'], work['@id']);
      assert.equal(audio.name, work.name);
      const duration = data.recording?.durationSeconds;
      if (duration) {
        const match = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(audio.duration);
        assert.ok(match);
        const [, h = 0, m = 0, s = 0] = match;
        assert.equal(h * 3600 + m * 60 + Number(s), duration);
        assert.equal(main('time')[0].attrs.datetime, audio.duration);
      } else assert.equal(audio.duration, undefined);
      const credit = main('dt').find(dt => text(dt.node).trim() === 'Narración');
      const voices = credit && text(elements(credit.node.parentNode)('dd')[0].node).trim().split(', ');
      assert.deepEqual(audio.readBy, voices?.map(name => ({ '@type': 'Person', name })));
    }
    if (path === pilot) {
      assert.equal(work.author, undefined);
      assert.match(page.description, /Casa de Adoración.*compilación.*Carlos Yonusg.*Spotify y YouTube/);
      assert.equal(audio.readBy[0].name, 'Carlos Yonusg');
    }
  });
}

function readGraph(get) {
  const raw = one(get('script').filter(el => el.attrs.type === 'application/ld+json')
    .map(({ node }) => text(node)), 'JSON-LD');
  assert.doesNotMatch(raw, /[<>&\u2028\u2029]/);
  const data = JSON.parse(raw);
  assert.equal(data['@context'], 'https://schema.org');
  return data['@graph'];
}

test('El mensaje de 2021 conserva fecha institucional, portada y ruta tras el cambio de archivo', () => {
  const detail = pages.get('/mensajes/2021-12-30-plan-de-nueve-anos/');
  assert.ok(detail);
  const graph = readGraph(detail);
  assert.equal(graph.find(n => n['@type'] === 'CreativeWork').dateCreated, '2021-12-30');
  assert.match(text(detail('h1')[0].node), /30 de diciembre (de )?2021/);
  const cover = detail('img').find(img => img.attrs.src.includes('MCUJ301221.'));
  assert.ok(cover);
  const image = graph.find(n => n['@type'] === 'WebPage').image;
  assert.match(image, /\/MCUJ301221\.[^.]+\.webp$/);
  localFile(image);
  assert.ok(!graph.some(n => n['@type'] === 'Audiobook'));
});

test('Los títulos y descripciones son específicos', () => {
  const all = [...pages.values(), elements(parse(readFileSync(join(dist, '404.html'), 'utf8')))];
  const titles = all.map(get => one(get('title').map(t => text(t.node)), 'title'));
  const descriptions = all.map(get => one(get('meta').filter(m => m.attrs.name === 'description')
    .map(m => m.attrs.content), 'description'));
  assert.equal(new Set(titles).size, all.length);
  assert.equal(new Set(descriptions).size, all.length);
});

test('Las tarjetas y las fichas distinguen escritura aproximada, publicación y narración', () => {
  const epistle = '/books/epistola-al-hijo-del-lobo/';
  for (const [path, badge, wording] of [
    [epistle, 'Hacia 1891', /hacia 1891/],
    [pilot, 'Obra publicada en 2016', /compilación, publicada en 2016/],
  ]) {
    const card = pages.get('/')('article').find(({ node }) =>
      elements(node)('a').some(a => a.attrs.href === path));
    assert.ok(elements(card.node)('span').some(span => text(span.node) === badge));
    const detail = pages.get(path);
    assert.match(text(detail('main')[0].node), wording);
    if (path === pilot) assert.equal(readGraph(detail).find(n => n['@type'] === 'Book').datePublished, '2016');
    assert.match(readGraph(detail).find(n => n['@type'] === 'WebPage').description, wording);
    assert.doesNotMatch(text(card.node) + text(detail('html')[0].node), /\b1995\b/);
  }
  const recording = readGraph(pages.get(pilot)).find(n => n['@type'] === 'Audiobook');
  assert.equal(recording.dateCreated, undefined);
  assert.equal(recording.datePublished, undefined);
});

async function sitemapUrls() {
  const index = await parseSitemapIndex(createReadStream(join(dist, 'sitemap-index.xml')));
  assert.ok(index.length > 0);
  const urls = [];
  for (const child of index) {
    assert.equal(child.lastmod, undefined);
    const entries = await parseSitemap(createReadStream(localFile(child.url)));
    assert.ok(entries.length > 0);
    for (const entry of entries) {
      assert.equal(entry.lastmod, undefined);
      urls.push(new URL(entry.url).href);
    }
  }
  return urls;
}

test('El índice XML y sus hijos cubren exactamente las rutas indexables', async () => {
  checkSitemap(pages.keys(), await sitemapUrls());
});

test('Inicio enlaza cada ficha una vez y todas las categorías son visibles sin scripts', () => {
  const home = pages.get('/');
  const detailLinks = home('a').filter(({ attrs }) => 'data-detail' in attrs);
  assert.deepEqual(detailLinks.map(link => link.attrs.href).sort(), [...pages.keys()].filter(p => p !== '/').sort());
  for (const id of ['books-content', 'prayers-content', 'mcuj-content']) {
    const panel = home('section').find(el => el.attrs.id === id);
    assert.ok(panel && !('hidden' in panel.attrs) && !panel.attrs.class.includes('hidden'), id);
    const articles = elements(panel.node)('article');
    assert.ok(articles.length);
    for (const { node, attrs } of articles) {
      assert.ok(!attrs.onclick);
      const card = elements(node);
      const links = card('a').filter(a => 'data-detail' in a.attrs);
      if (!links.length) continue; // Una tarjeta puede carecer de autorización de ficha.
      const href = one(links.map(a => a.attrs.href), id);
      const detail = pages.get(href);
      const external = get => get('a').map(a => a.attrs.href).filter(url => url.startsWith('https:'));
      for (const url of external(card)) assert.ok(external(detail).includes(url), href + ' ' + url);
      assert.ok(detail('a').some(a => a.attrs.href === '/#' + id));
      assert.ok(detail('nav').some(nav => nav.attrs['aria-label'] === 'Ruta de navegación'));
      assert.ok(detail('h2').some(el => text(el.node).trim() === 'Sinopsis'));
      assert.ok(detail('dt').some(el => text(el.node).includes('Fuente')));
      const record = expected.details.get(href);
      for (const section of [node, detail('main')[0].node]) {
        assert.equal(text(section).includes('Proximamente'), !record.hasAudio && !record.unconfirmedAudio);
        assert.equal(text(section).includes('Audio sin confirmar'), record.unconfirmedAudio);
      }
    }
  }
});

test('Enlaces internos, anclas, controles y portadas resuelven sin colisiones', () => {
  const anchors = new Map([...pages].map(([path, get]) =>
    [path, new Set(get('*').map(el => el.attrs.id).filter(Boolean))]));
  for (const [path, get] of html) {
    const ids = get('*').map(el => el.attrs.id).filter(Boolean);
    assert.equal(ids.length, new Set(ids).size, path);
    for (const { node, attrs } of [...get('a'), ...get('button')]) {
      let parent = node.parentNode;
      while (parent) {
        assert.ok(!['a', 'button'].includes(parent.tagName), path);
        parent = parent.parentNode;
      }
      if (attrs['aria-controls']) assert.ok(ids.includes(attrs['aria-controls']));
      if (node.tagName !== 'a') continue;
      checkLink(path, attrs.href, anchors);
    }
    for (const { attrs } of get('img')) {
      localFile(new URL(attrs.src, origin));
      assert.ok(attrs.alt?.trim() && Number(attrs.width) > 0 && Number(attrs.height) > 0, attrs.src);
      if (!attrs.alt.startsWith('Portada')) continue;
      assert.ok(attrs.sizes && attrs.srcset, attrs.src);
      for (const candidate of attrs.srcset.split(',')) {
        const [src, width] = candidate.trim().split(/\s+/);
        assert.match(width, /^\d+w$/);
        localFile(new URL(src, origin));
      }
      if (path !== '/') {
        assert.equal(attrs.loading, 'eager');
        assert.equal(attrs.fetchpriority, 'high');
      }
    }
  }
});

test('El catálogo prioriza Mensajes y conserva la navegación nativa sin scripts', () => {
  const home = pages.get('/');
  const group = id => elements(home('section').find(s => s.attrs.id === id).node);
  assert.ok(group('mcuj-content')('img').slice(0, 4).every(img => img.attrs.loading === 'eager'));
  assert.ok(group('books-content')('img').every(img => img.attrs.loading === 'lazy'));
  assert.ok(home('summary').some(s => s.attrs['aria-controls'] === 'mobile-menu'));
  assert.ok(home('div').some(el => el.attrs.role === 'group' && 'hidden' in el.attrs));
  for (const get of pages.values()) {
    assert.equal(get('main').length, 1);
    assert.ok(get('*').every(el => !('onclick' in el.attrs)));
  }
});

test('JSON-LD dañado falla aunque el resto del HTML sea válido', () => {
  const broken = elements(parse('<script type="application/ld+json">{"@graph":[}</script>'));
  assert.throws(() => readGraph(broken), SyntaxError);
});

test('Publicar y retirar una ficha controla el catálogo, la portada original, sus variantes, el grafo y el XML', async () => {
  const file = join(work, 'src/content/books/ejemplo-alta-temporal.md');
  const image = 'portada-temporal.jpg';
  const asset = join(work, 'src/assets', image);
  const shared = join(work, 'src/content/books/comparte-portada.md');
  const path = '/books/ejemplo-alta-temporal/';
  const canonical = origin + path;
  const title = 'Título de control temporal';
  const description = 'Descripción de control temporal.';
  const source = 'https://example.org/ejemplo-alta-temporal.pdf';
  const draft = `---
title: "${title}"
id: ejemplo-alta-temporal
status: draft
catalog: true
detail: true
audio: unavailable
image: ${image}
description: "${description}"
pdfUrl: "${source}"
---
Contenido de control temporal.`;
  const art = await sharp({ create: { width: 640, height: 800, channels: 3, background: '#12abcd' } }).jpeg().toBuffer();
  writeFileSync(asset, art, { flag: 'wx' });
  writeFileSync(shared, `---\ntitle: Borrador compartido\nstatus: draft\nimage: ${image}\n---\n`, { flag: 'wx' });
  writeFileSync(file, draft, { flag: 'wx' });
  try {
    assert.deepEqual(readSources(work).routes, expected.routes);
    build();
    checkSitemap(expected.routes, await sitemapUrls());
    writeFileSync(file, draft.replace('status: draft', 'status: published'));
    const approved = readSources(work);
    assert.deepEqual(approved.routes, [...expected.routes, path].sort());
    build();
    const home = elements(parse(readFileSync(join(dist, 'index.html'), 'utf8')));
    const detail = elements(parse(readFileSync(localFile(canonical + 'index.html'), 'utf8')));
    const social = detail('meta').find(m => m.attrs.property === 'og:image').attrs.content;
    assert.deepEqual(readFileSync(localFile(social)), art);
    const cover = detail('img').find(i => i.attrs.alt === 'Portada de ' + title);
    assert.match(cover.attrs.srcset, /portada-temporal\..+\.webp/);
    for (const variant of cover.attrs.srcset.split(',')) {
      localFile(new URL(variant.trim().split(' ')[0], origin).href);
    }
    assert.equal(home('a').filter(a => a.attrs.href === path).length, 1);
    assert.ok(detail('a').some(a => a.attrs.href === source));
    assert.ok(text(detail('title')[0].node).includes(title));
    assert.equal(detail('meta').find(m => m.attrs.name === 'description').attrs.content, description);
    assert.equal(detail('meta').find(m => m.attrs.property === 'og:url').attrs.content, canonical);
    checkCanonical(path, detail('link').filter(l => l.attrs.rel === 'canonical').map(l => l.attrs.href));
    const list = readGraph(home).find(n => n['@type'] === 'ItemList');
    assert.ok(list.itemListElement.some(i => i.url === canonical && i.name === title));
    const graph = readGraph(detail);
    const book = graph.find(n => n['@type'] === 'Book');
    assert.equal(book.name, title);
    assert.equal(graph.find(n => n['@type'] === 'WebPage').mainEntity['@id'], book['@id']);
    assert.ok(!graph.some(n => n['@type'] === 'Audiobook'));
    checkSitemap(approved.routes, await sitemapUrls());
    writeFileSync(file, draft);
    build();
    checkSitemap(expected.routes, await sitemapUrls());
    assert.ok(!readFileSync(join(dist, 'index.html'), 'utf8').includes(title));
    console.log(`Alta y retirada aisladas — ${expected.routes.length} → ${approved.routes.length} → ${expected.routes.length} URL elegibles`);
  } finally {
    rmSync(file);
    rmSync(shared);
    rmSync(asset);
  }
});

test('Los borradores y las fichas retiradas quedan fuera del HTML, del XML y de las imágenes', () => {
  const content = join(work, 'src/content');
  for (const collection of ['books', 'mcuj', 'prayers']) {
    writeFileSync(join(content, collection, 'ensayo.md'),
      `---\ntitle: PruebaNoPublicar\nid: ensayo-${collection}\ncatalog: true\ndetail: true\npdfUrl: https://example.org/ensayo.pdf\n---\nContenidoNoPublicar`, { flag: 'wx' });
  }
  for (const file of ['books/6.-mashriqul-adhkar.md', 'mcuj/01082014.md']) {
    const path = join(content, file);
    writeFileSync(path, readFileSync(path, 'utf8').replace(/^---/, '---\nstatus: draft'));
  }
  build();
  const files = readdirSync(dist, { recursive: true }).filter(file => /\.(html|xml)$/.test(file));
  const remaining = [...pages.keys()].filter(path => ![pilot, '/mensajes/01082014/'].includes(path));
  assert.deepEqual(files.filter(file => file.endsWith('.html')).sort(),
    ['404.html', ...remaining.map(path => join(path.slice(1), 'index.html'))].sort());
  for (const file of files) {
    assert.doesNotMatch(readFileSync(join(dist, file), 'utf8'),
      /PruebaNoPublicar|ContenidoNoPublicar|ejemplo-alta-temporal|6-mashriqul-adhkar|01082014|\/ensayo\//, file);
  }
  const sitemap = files.filter(file => file.endsWith('.xml'));
  assert.ok(sitemap.includes('sitemap-index.xml') && sitemap.length >= 2);
});

test('Una grabación de YouTube con capítulos usa anclas y deja fuera las fichas no autorizadas', () => {
  const content = join(work, 'src/content/prayers');
  writeFileSync(join(content, 'muestra.md'), `---
id: solo-youtube
title: Ensayo privado
intro: 'Prueba de "comillas", & y </script><script>intruso()</script> en español.'
status: published
catalog: true
detail: true
work: {id: prueba, source: "Referencia de ensayo"}
edition: {id: prueba-es, workId: prueba, language: Español}
recording:
  id: voz
  editionId: prueba-es
  durationSeconds: 3723
  chapters:
    - {id: inicio, position: 1, title: Inicio}
    - {id: fin, position: 2, title: Fin}
youtubeUrl: https://youtu.be/prueba
---
Texto de ensayo.`, { flag: 'wx' });
  writeFileSync(join(content, 'solo-enlace.md'), `---
id: solo-enlace
title: Enlace sin confirmación de grabación
status: published
catalog: true
detail: true
work: {id: solo-enlace, source: "Referencia de ensayo"}
spotifyUrl: https://open.spotify.com/episode/prueba
---
Texto de ensayo.`, { flag: 'wx' });
  writeFileSync(join(content, '../books/libro-enlace.md'), `---
id: libro-enlace
title: Libro de ensayo
status: published
catalog: true
detail: true
intro: Referencia editorial.
pdfUrl: https://example.org/ensayo.pdf
spotifyUrl: https://open.spotify.com/episode/prueba
voices: [Voz sin confirmar]
---
Sinopsis de ensayo.`, { flag: 'wx' });
  writeFileSync(join(content, 'tarjeta.md'), `---
id: sin-permiso
title: Solo tarjeta
status: published
catalog: true
detail: false
pdfUrl: https://example.org/texto.pdf
---
Sinopsis.`, { flag: 'wx' });
  build();
  const linkOnly = elements(parse(readFileSync(join(dist, 'oraciones/solo-enlace/index.html'), 'utf8')));
  assert.ok(!readGraph(linkOnly).some(n => n['@type'] === 'Audiobook'));
  assert.match(text(linkOnly('title')[0].node), /— Texto/);
  assert.doesNotMatch(text(linkOnly('main')[0].node), /Escucha en/);
  const catalog = elements(parse(readFileSync(join(dist, 'index.html'), 'utf8')));
  const card = catalog('article').find(a => text(a.node).includes('Libro de ensayo'));
  assert.match(text(card.node), /Ver libro/);
  assert.match(text(card.node), /Audio sin confirmar/);
  const bookHtml = readFileSync(join(dist, 'books/libro-enlace/index.html'), 'utf8');
  const book = elements(parse(bookHtml));
  // El menú general enlaza a «Audiolibros» en todas las páginas.
  const claims = [text(card.node), text(book('main')[0].node), text(book('title')[0].node),
    ...book('meta').map(meta => meta.attrs.content), JSON.stringify(readGraph(book))];
  assert.doesNotMatch(claims.join('\n'), /audiolibro|audiobook|escucha en|voz sin confirmar/i);
  assert.match(text(book('title')[0].node), /Libro de ensayo — Libro/);
  assert.match(text(book('main')[0].node), /Audio sin confirmar/);
  assert.ok(book('a').some(a => a.attrs.href === 'https://open.spotify.com/episode/prueba'));
  const nodes = readGraph(book);
  const page = nodes.find(n => n['@type'] === 'WebPage');
  assert.equal(page.description, 'Referencia editorial.');
  assert.equal(page.mainEntity['@id'], nodes.find(n => n['@type'] === 'Book')['@id']);
  const path = '/oraciones/solo-youtube/';
  const detail = elements(parse(readFileSync(join(dist, path, 'index.html'), 'utf8')));
  const graph = readGraph(detail);
  assert.equal(graph.find(n => n['@type'] === 'Audiobook').duration, 'PT1H2M3S');
  assert.match(graph.find(n => n['@type'] === 'WebPage').description, /"comillas", & y <\/script><script>intruso\(\)<\/script> en español/);
  assert.ok(!detail('script').some(el => text(el.node).includes('intruso()') && !el.attrs.type));
  assert.equal(detail('time')[0].attrs.datetime, 'PT1H2M3S');
  assert.equal(text(detail('time')[0].node), '1 h 2 min 3 s');
  const links = detail('a').map(a => a.attrs.href);
  assert.ok(links.includes('https://youtu.be/prueba'));
  assert.ok(!links.some(url => url.includes('spotify.com')));
  for (const id of ['capitulo-inicio', 'capitulo-fin']) {
    assert.ok(links.includes('#' + id) && detail('li').some(li => li.attrs.id === id));
  }
  const files = readdirSync(dist, { recursive: true }).filter(f => /\.(html|xml)$/.test(f));
  assert.ok(files.every(f => !f.includes('sin-permiso') && !f.includes('capitulo-')));
  const home = readFileSync(join(dist, 'index.html'), 'utf8');
  assert.ok(home.includes('Solo tarjeta') && home.includes(path) && !home.includes('/sin-permiso/'));
  const xml = files.filter(file => file.endsWith('.xml')).map(file => readFileSync(join(dist, file), 'utf8')).join('');
  assert.ok(xml.includes(origin + path) && !xml.includes('sin-permiso') && !xml.includes('#capitulo'));
});
