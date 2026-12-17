// El navegador relaciona cada enlace del catálogo con su código de recurso.
const destinations = new Set(['spotify', 'youtube', 'pdf', 'texto']);

export function outboundClick(link, destination, settings = {}) {
  if (settings.enabled !== true || settings.approved !== true || settings.consent !== true) return;
  if (!destinations.has(destination) || !(settings.ids instanceof Map)) return;

  // El ID editorial puede revelar el título. Solo sale un código opaco asignado al recurso.
  const code = settings.ids.get(link);
  if (typeof code !== 'string' || !/^r[0-9]{6}$/.test(code)) return;
  return { event: 'outbound_click', resource_id: code, destination };
}
