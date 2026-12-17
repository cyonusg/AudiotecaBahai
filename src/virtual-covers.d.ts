declare module 'virtual:catalog-covers' {
  const covers: Record<string, () => Promise<{ default: import('astro').ImageMetadata }>>;
  export default covers;
}
