import { z } from 'astro/zod';

const text = z.string().trim().min(1);
const id = text.regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const https = z.string().url().startsWith('https://');
const legacyLink = z.union([https, z.literal('#')]).optional();
const year = z.number().int().min(1000).max(9999).transform(String);
const date = z.union([
  year,
  z.string().regex(/^\d{4}(-(?:0[1-9]|1[0-2]))?$/),
  z.string().date(),
  z.string().regex(/^\d{4}-\d{4}$/).refine(value => value.slice(0, 4) <= value.slice(5)),
]);

const credits = z.array(z.object({
  name: text,
  roles: z.array(z.enum(['author', 'compiler', 'translator', 'editor', 'narrator', 'postProduction'])).nonempty(),
  source: text.optional(),
}).strict()).optional();

const entity = z.object({ id, credits, source: text.optional(), rights: text.optional() }).strict();
const chapter = z.object({
  id, position: z.number().int().positive(), title: text, source: text.optional(),
}).strict();

export const editorialSchema = z.object({
  title: text,
  id: id.optional(),
  status: z.enum(['draft', 'published']).optional(),
  draft: z.boolean().optional(),
  catalog: z.boolean().optional(),
  detail: z.boolean().optional(),
  audio: z.enum(['available', 'unavailable']).optional(),

  work: entity.extend({
    date: date.optional(),
    approximateYear: year.optional(),
    publicationYear: year.optional(),
  }).optional(),
  edition: entity.extend({ workId: id, language: text, date: date.optional() }).optional(),
  recording: entity.extend({
    editionId: id,
    releaseDate: date.optional(),
    durationSeconds: z.number().int().positive().safe().optional(),
    chapters: z.array(chapter).optional(),
  }).optional(),
  distribution: z.array(z.object({
    recordingId: id, platform: z.enum(['spotify', 'youtube']), url: https,
    releaseDate: date.optional(),
  }).strict()).optional(),

  // El año heredado se conserva sin atribuirlo a obra, edición o estreno.
  pubDate: date.optional(),
  order: z.number().int().positive().optional(),
  intro: text.optional(),
  description: z.string().optional(),
  image: text.optional(),
  tags: z.array(text).optional(),
  voices: z.array(text).optional(),
  postProduction: text.optional(),
  target: z.enum(['_blank', '_self']).optional(),
  pdfUrl: https.optional(),
  url: legacyLink,
  listenUrl: legacyLink,
  spotifyUrl: legacyLink,
  youtubeUrl: legacyLink,
}).strict().superRefine(({ work, edition, recording, distribution }, ctx) => {
  function issue(path, message) {
    ctx.addIssue({ code: 'custom', path, message });
  }
  if (work?.date && work.approximateYear) {
    issue(['work', 'approximateYear'], 'La fecha de la obra no puede ser exacta y aproximada a la vez');
  }
  if (edition && edition.workId !== work?.id) issue(['edition', 'workId'], 'Referencia a obra inválida');
  if (recording && recording.editionId !== edition?.id) issue(['recording', 'editionId'], 'Referencia a edición inválida');
  distribution?.forEach((item, i) => {
    if (item.recordingId !== recording?.id) issue(['distribution', i, 'recordingId'], 'Referencia a grabación inválida');
  });
  const chapters = recording?.chapters ?? [];
  const seen = new Set();
  for (const [i, item] of chapters.entries()) {
    if (seen.has(item.id)) issue(['recording', 'chapters', i], 'ID de capítulo duplicado');
    if (i && item.position <= chapters[i - 1].position) issue(['recording', 'chapters', i], 'Orden de capítulos inválido');
    seen.add(item.id);
  }
});

// Compatibilidad limitada a archivos que ya figuraban en el catálogo, no a todo Markdown.
const legacy = new Set([
  'books/1.-palabras-ocultas.md',
  'books/2.-siete-valles.md',
  'books/3.-proclamacion-de-Bahaulla.md',
  'books/4.-epistola-hijo-del-lobo.md',
  'books/5.cuatro-valles.md',
  'books/6.-mashriqul-adhkar.md',
  'prayers/6-Tabla-ahmad.md',
  'mcuj/01082014.md',
  'mcuj/19032025.md',
  'mcuj/31122025.md',
]);

export const categories = {
  books: { path: 'books', label: 'Libros', action: 'Ver audiolibro' },
  prayers: { path: 'oraciones', label: 'Oraciones', action: 'Ver oración' },
  mcuj: { path: 'mensajes', label: 'Mensajes de la Casa Universal de Justicia', action: 'Ver mensaje' },
};

// Las fechas de mensajes proceden del documento institucional, nunca del nombre del archivo.
function detailSlug({ collection, data, body }) {
  const { id, work, edition, pdfUrl } = data;
  if (!id || !body?.trim() || !(work?.source || edition?.source || pdfUrl)) return;
  if (collection !== 'mcuj') return id;
  if (!work?.date || !z.string().date().safeParse(work.date).success || !work.source) return;
  const date = work.date.replaceAll('-', '');
  const document = work.source.match(/^https:\/\/(?:www\.)?bahai\.org\/library\/authoritative-texts\/the-universal-house-of-justice\/messages\/(\d{8})_\d+\//);
  if (document?.[1] !== date) return;
  // Se conserva la ruta histórica. Los nuevos mensajes llevan siempre un ID estable.
  return id === '01082014' && date === '20140801' ? id : `${work.date}-${id}`;
}

/** @returns {{spotify?: string, youtube?: string}} */
function resolveLinks(data, key) {
  /** @type {{ spotify?: string, youtube?: string }} */
  const links = {};
  function add(url, expected, field) {
    if (!url || url === '#') return;
    const { hostname, pathname } = new URL(url);
    const platform = hostname === 'open.spotify.com' ? 'spotify'
      : ['youtube.com', 'www.youtube.com', 'youtu.be', 'music.youtube.com'].includes(hostname) ? 'youtube' : null;
    if (!platform || pathname === '/' || (expected && expected !== platform)) {
      throw new Error(`${key}: revisar plataforma de ${field}`);
    }
    if (links[platform] && links[platform] !== url) {
      throw new Error(`${key}: revisar destinos distintos de ${platform} en ${field}`);
    }
    links[platform] = url;
  }
  add(data.url, null, 'url');
  add(data.listenUrl, null, 'listenUrl');
  add(data.spotifyUrl, 'spotify', 'spotifyUrl');
  add(data.youtubeUrl, 'youtube', 'youtubeUrl');
  for (const item of data.distribution ?? []) add(item.url, item.platform, 'distribution');
  if (data.audio === 'available' && !links.spotify && !links.youtube) {
    throw new Error(`${key}: audio disponible sin enlace`);
  }
  return data.audio === 'unavailable' ? {} : links;
}

/** @param {import('astro:content').CollectionEntry<'books' | 'mcuj' | 'prayers'>[]} entries */
export function readCatalog(entries) {
  const ids = new Set();
  const paths = new Set();
  return entries.map(entry => {
    const { data, collection } = entry;
    const key = `${collection}/${entry.id}`;
    const recordId = data.id ?? key;
    for (const [type, value] of Object.entries({
      record: recordId, work: data.work?.id, edition: data.edition?.id, recording: data.recording?.id,
    })) {
      if (!value) continue;
      const qualified = `${type}/${value}`;
      if (ids.has(qualified)) throw new Error(`${key}: ID duplicado ${qualified}`);
      ids.add(qualified);
    }

    const known = legacy.has(key);
    const published = !data.draft && (data.status ? data.status === 'published' : known);
    const catalog = published && (data.catalog ?? known);
    const detail = published && data.detail === true;
    const slug = catalog && detail ? detailSlug(entry) : undefined;
    const detailUrl = slug ? `/${categories[collection].path}/${slug}/` : undefined;
    if (detailUrl) {
      if (paths.has(detailUrl)) throw new Error(`Ruta de ficha duplicada: ${detailUrl}`);
      paths.add(detailUrl);
    }
    const links = resolveLinks(data, key);
    const hasLinks = Boolean(links.spotify || links.youtube);
    const hasAudio = hasLinks && (data.audio === 'available' || Boolean(data.recording));
    const names = role => data.recording?.credits?.filter(c => c.roles.includes(role)).map(c => c.name);
    const narrators = names('narrator');
    const production = names('postProduction');
    return {
      entry, id: recordId, catalog, detail, slug, detailUrl, links,
      hasAudio, unconfirmedAudio: hasLinks && !hasAudio,
      voices: hasAudio ? (narrators?.length ? narrators : data.voices ?? []) : [],
      postProduction: hasAudio ? (production?.length ? production.join(', ') : data.postProduction) : undefined,
    };
  });
}

export function catalogOrder(a, b) {
  const first = a.entry.data;
  const second = b.entry.data;
  const premiere = data => Number(data.tags?.includes('Estreno') ?? false);
  const priority = a.entry.collection === 'mcuj' ? premiere(second) - premiere(first) : 0;
  return priority || (first.order ?? Number.MAX_SAFE_INTEGER) - (second.order ?? Number.MAX_SAFE_INTEGER)
    || a.entry.id.localeCompare(b.entry.id, 'es');
}
