import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { editorialSchema } from './lib/editorial.mjs';

function markdown(collection: string) {
  return defineCollection({
    loader: glob({
      base: `./src/content/${collection}`,
      pattern: '**/*.md',
      // Dos archivos con el mismo ID editorial deben llegar al validador sin sobrescribirse.
      generateId: ({ entry }) => entry,
    }),
    schema: editorialSchema,
  });
}

export const collections = {
  books: markdown('books'),
  prayers: markdown('prayers'),
  mcuj: markdown('mcuj'),
};
