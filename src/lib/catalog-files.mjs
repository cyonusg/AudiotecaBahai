import { readdirSync, readFileSync } from 'node:fs';
import { join, sep } from 'node:path';
import { parseFrontmatter } from '@astrojs/markdown-remark';
import { categories, editorialSchema, readCatalog } from './editorial.mjs';

// La lista esperada parte del Markdown, incluso cuando Astro omite un archivo.
export function readCatalogFiles(root) {
  const entries = [];
  for (const collection of Object.keys(categories)) {
    const dir = join(root, 'src/content', collection);
    const files = readdirSync(dir, { recursive: true }).filter(f => f.endsWith('.md')).sort();
    for (const file of files) {
      const id = file.split(sep).join('/');
      try {
        const { frontmatter, content } = parseFrontmatter(readFileSync(join(dir, file), 'utf8'));
        entries.push({ collection, id, data: editorialSchema.parse(frontmatter), body: content });
      } catch (cause) {
        throw new Error(`Revisar ${collection}/${id}`, { cause });
      }
    }
  }
  return readCatalog(entries);
}
