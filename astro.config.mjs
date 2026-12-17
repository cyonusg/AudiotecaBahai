// @ts-check
import { defineConfig } from 'astro/config';
import mdx from '@astrojs/mdx';
import tailwindcss from '@tailwindcss/vite';

import sitemap from '@astrojs/sitemap';
import { readFile } from 'node:fs/promises';
import { parse } from 'ultrahtml';
import { querySelectorAll } from 'ultrahtml/selector';
import { readCatalogFiles } from './src/lib/catalog-files.mjs';

const site = 'https://audiotecabahai.org';
// El catálogo ya aplica la autorización editorial. El XML sigue sus enlaces reales.
const publicPages = new Set();

// Vite emite los originales incluso si nadie invoca el import dinámico de una portada.
// En el build solo se importan archivos usados por alguna tarjeta pública.
/** @returns {import('vite').Plugin} */
function catalogCovers() {
  const name = 'virtual:catalog-covers';
  let root = '';
  return {
    name: 'portadas-del-catalogo',
    configResolved(config) {
      root = config.command === 'build' ? config.root : '';
    },
    resolveId(id) {
      if (id === name) return '\0' + name;
    },
    load(id) {
      if (id !== '\0' + name) return;
      // En desarrollo, permitir altas de archivos sin reiniciar el servidor local.
      if (!root) return "export default import.meta.glob('/src/assets/*.{png,jpg,jpeg,webp,svg}')";
      const files = new Set();
      for (const { catalog, entry: { data } } of readCatalogFiles(root)) {
        if (catalog && data.image) files.add(data.image);
      }
      const imports = [...files].map(file => {
        if (!/^[^/\\?#]+\.(png|jpe?g|webp|svg)$/.test(file) || file === 'logo.png') {
          throw new Error('Nombre de portada inválido: ' + file);
        }
        const path = JSON.stringify('/src/assets/' + file);
        return `${path}: () => import(${path})`;
      });
      return `export default { ${imports.join(',')} }`;
    },
  };
}

// https://astro.build/config
export default defineConfig({
  site,
  vite: {
    plugins: [tailwindcss(), catalogCovers()],
  },
  integrations: [
    mdx(),
    {
      name: 'catalogo-indexable',
      hooks: {
        'astro:build:done': async ({ dir }) => {
          publicPages.clear();
          const home = parse(await readFile(new URL('index.html', dir), 'utf8'));
          const paths = ['/', ...querySelectorAll(home, 'a[data-detail]').map(a => a.attributes.href)];
          for (const path of paths) {
            const page = path === '/' ? home : parse(await readFile(new URL(path.slice(1) + 'index.html', dir), 'utf8'));
            const excluded = querySelectorAll(page, 'meta').some(({ attributes: meta }) =>
              /^refresh$/i.test(meta['http-equiv']) ||
              (/^(robots|googlebot|bingbot)$/i.test(meta.name) && /\b(noindex|none)\b/i.test(meta.content)));
            if (!excluded) publicPages.add(path);
          }
        },
      },
    },
    sitemap({
      filter(page) {
        const url = new URL(page);
        return url.origin === site && publicPages.has(url.pathname);
      },
    }),
  ],
});
