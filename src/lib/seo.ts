import type { CatalogItem } from './catalog';
import { categories } from './editorial.mjs';

export const siteName = "Audioteca Bahá'í";
export const instagramUrl = 'https://www.instagram.com/audiotecabahai/';

export function homeMetadata(items: CatalogItem[]) {
  return {
    title: 'Audiolibros y oraciones en español',
    description: 'Escucha audiolibros, oraciones y mensajes de la Casa Universal de Justicia en español. Encuentra enlaces a Spotify, YouTube y textos para leer.',
    items: items.filter(item => item.detailUrl),
  };
}

function duration(seconds: number) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor(seconds / 60) % 60;
  const s = seconds % 60;
  return {
    iso: 'PT' + (h ? h + 'H' : '') + (m ? m + 'M' : '') + (s ? s + 'S' : ''),
    label: [h && h + ' h', m && m + ' min', s && s + ' s'].filter(Boolean).join(' '),
  };
}

export function detailMetadata(item: CatalogItem) {
  const { entry: { data, collection }, links, hasAudio, voices } = item;
  const isMessage = collection === 'mcuj';
  const name = isMessage ? 'Mensaje del ' + data.title : data.title;
  const kind = isMessage ? 'Mensaje de la Casa Universal de Justicia'
    : collection === 'prayers' ? 'Oración' : hasAudio ? 'Audiolibro' : 'Libro';
  const spanish = data.edition ? /^(es(?:-[a-z]+)?|español)$/i.test(data.edition.language) : data.tags?.includes('Español');
  const format = collection === 'books' ? kind : hasAudio ? 'Audio' : 'Texto';
  const title = name + ' — ' + format + (spanish ? ' en español' : '');
  const platforms = [links.spotify && 'Spotify', links.youtube && 'YouTube'].filter(Boolean).join(' y ');
  const listening = hasAudio && voices.length ? 'Narración de ' + voices.join(', ') + ' en ' + platforms + '.'
    : hasAudio ? 'Escucha en ' + platforms + '.' : '';
  const intro = data.intro ?? data.description?.trim();
  const description = [intro || name, listening].filter(Boolean).join(' ');
  const breadcrumbs = [
    { name: 'Inicio', href: '/' },
    { name: categories[collection].label, href: '/#' + collection + '-content' },
    { name: data.title, href: item.detailUrl! },
  ];
  const seconds = data.recording?.durationSeconds;
  return { item, title, name, description, breadcrumbs, kind, audio: hasAudio, spanish,
    time: hasAudio && seconds ? duration(seconds) : undefined };
}

type Detail = ReturnType<typeof detailMetadata>;
export type Metadata = ReturnType<typeof homeMetadata> | Detail;
const ref = (id: string) => ({ '@id': id });
const person = (name: string) => ({ '@type': 'Person', name });

function detailNodes(page: Detail, canonical: string, image: string) {
  const { item, breadcrumbs, name, audio, time, spanish } = page;
  const { entry: { data, collection }, voices, links } = item;
  const authors = data.work?.credits?.filter(c => c.roles.includes('author')).map(c => person(c.name));
  const work = {
    '@id': canonical + '#work', '@type': collection === 'books' ? 'Book' : 'CreativeWork', name,
    ...(authors?.length && { author: authors }),
    ...(data.work?.publicationYear && { datePublished: data.work.publicationYear }),
    ...(collection === 'mcuj' && {
      author: { '@type': 'Organization', name: 'Casa Universal de Justicia' },
      dateCreated: data.work?.date,
    }),
    ...(data.work?.source && { citation: data.work.source }),
  };
  const breadcrumb = {
    '@id': canonical + '#breadcrumb', '@type': 'BreadcrumbList',
    itemListElement: breadcrumbs.map(({ name, href }, i) => ({
      '@type': 'ListItem', position: i + 1, name, item: new URL(href, canonical).href,
    })),
  };
  const nodes: object[] = [work, breadcrumb];
  const mainEntity = ref(audio ? canonical + '#audiobook' : work['@id']);
  if (audio) {
    nodes.push({
      ...mainEntity, '@type': 'Audiobook', name, image, url: canonical,
      isBasedOn: ref(work['@id']),
      ...(spanish && { inLanguage: 'es' }),
      ...(voices.length && { readBy: voices.map(person) }),
      ...(time && { duration: time.iso }),
    });
  }
  const relatedLink = Object.values(links);
  return { nodes, properties: {
    mainEntity, breadcrumb: ref(breadcrumb['@id']),
    ...(relatedLink.length && { relatedLink }),
  } };
}

function catalogNodes(items: CatalogItem[], canonical: string) {
  if (!items.length) return { nodes: [], properties: {} };
  const list = {
    '@id': canonical + '#catalog', '@type': 'ItemList', name: 'Catálogo',
    itemListElement: items.map(({ entry, detailUrl }, i) => ({
      '@type': 'ListItem', position: i + 1, name: entry.data.title, url: new URL(detailUrl!, canonical).href,
    })),
  };
  return { nodes: [list], properties: { mainEntity: ref(list['@id']) } };
}

export function pageMetadata(page: Metadata, canonical: string, image: string, logo: string) {
  const root = new URL('/', canonical).href;
  const organization = ref(root + '#organization');
  const website = ref(root + '#website');
  const title = page.title + ' | ' + siteName;
  const { nodes, properties } = 'item' in page
    ? detailNodes(page, canonical, image) : catalogNodes(page.items, canonical);
  const graph = {
    '@context': 'https://schema.org',
    '@graph': [
      { ...organization, '@type': 'Organization', name: siteName, url: root, logo, sameAs: [instagramUrl] },
      { ...website, '@type': 'WebSite', name: siteName, url: root, inLanguage: 'es', publisher: organization },
      { '@id': canonical + '#webpage', '@type': 'WebPage', url: canonical, name: title,
        description: page.description, image, inLanguage: 'es', isPartOf: website, ...properties },
      ...nodes,
    ],
  };
  // El parser HTML reconoce el cierre de script incluso dentro de una cadena JSON.
  const jsonLd = JSON.stringify(graph).replace(/[<>&\u2028\u2029]/g,
    c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
  return { title, description: page.description, jsonLd };
}
