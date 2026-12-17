import covers from 'virtual:catalog-covers';
import { getCollection } from 'astro:content';
import { categories, catalogOrder, readCatalog } from './editorial.mjs';

export async function getCatalog() {
  const collections = await Promise.all([
    getCollection('books'), getCollection('prayers'), getCollection('mcuj'),
  ]);
  return readCatalog(collections.flat());
}

export async function getCatalogGroups() {
  const entries = await getCatalog();
  return Object.entries(categories).map(([key, category]) => ({
    key, label: category.label,
    items: entries.filter(item => item.catalog && item.entry.collection === key).sort(catalogOrder),
  })).filter(group => group.items.length);
}

export type CatalogItem = Awaited<ReturnType<typeof getCatalog>>[number];

export async function getCover(image?: string) {
  if (!image) return;
  const load = covers[`/src/assets/${image}`];
  if (!load) throw new Error(`Portada no encontrada: ${image}`);
  return (await load()).default;
}

export async function getDetailPaths(collection: 'books' | 'prayers' | 'mcuj') {
  const entries = await getCatalog();
  return entries.flatMap(item => {
    if (item.entry.collection !== collection || !item.slug) return [];
    return [{ params: { slug: item.slug }, props: { item } }];
  });
}
