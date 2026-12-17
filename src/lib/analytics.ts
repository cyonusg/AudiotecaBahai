import { outboundClick } from './outbound.mjs';

declare global {
  interface Window { dataLayer?: unknown[] }
}

const container = 'GTM-TH2SSFCR';
const preference = 'audioteca.analytics.v1';

function readChoice() {
  try { return localStorage.getItem(preference); }
  catch { return null; }
}

// Google procesa los argumentos de gtag en el orden en que llegan a dataLayer.
function gtag(..._args: unknown[]) {
  (window.dataLayer ??= []).push(arguments);
}

function loadContainer() {
  gtag('consent', 'default', {
    analytics_storage: 'denied', ad_storage: 'denied',
    ad_user_data: 'denied', ad_personalization: 'denied',
  });
  gtag('consent', 'update', { analytics_storage: 'granted' });
  // La ruta, el título y el referente reales pueden revelar la obra consultada.
  gtag('set', {
    page_location: location.origin + '/',
    page_title: location.pathname === '/' ? 'Catálogo' : 'Ficha',
    page_referrer: '',
    allow_google_signals: false,
    allow_ad_personalization_signals: false,
  });
  window.dataLayer!.push({ 'gtm.start': Date.now(), event: 'gtm.js' });
  const script = document.createElement('script');
  script.async = true;
  script.referrerPolicy = 'no-referrer';
  script.src = 'https://www.googletagmanager.com/gtm.js?id=' + container;
  document.head.append(script);
}

function revoke() {
  gtag('consent', 'update', { analytics_storage: 'denied' });
  for (const cookie of document.cookie.split(';')) {
    const name = cookie.split('=')[0].trim();
    if (!/^_ga(?:_[A-Za-z0-9]+)?$/.test(name)) continue;
    const expired = name + '=; Max-Age=0; Path=/';
    document.cookie = expired;
    document.cookie = expired + '; Domain=' + location.hostname;
  }
  // Descargar también los scripts y escuchadores que haya instalado el contenedor.
  location.reload();
}

export function initAnalytics(config: { enabled: boolean; approved: boolean }) {
  if (!config.enabled || !config.approved) return;
  const panel = document.getElementById('analytics-consent')!;
  const status = document.getElementById('analytics-choice')!;
  const settings = document.getElementById('privacy-settings')!;
  const edit = settings.querySelector('button')!;
  const ids = new Map<HTMLAnchorElement, string>();
  for (const link of document.querySelectorAll<HTMLAnchorElement>('a[data-resource][data-destination]')) {
    ids.set(link, link.dataset.resource!);
  }
  const tracking = { ...config, consent: false, ids };
  let editing = false;

  function apply(choice: string | null) {
    const active = tracking.consent;
    tracking.consent = choice === 'granted';
    panel.hidden = tracking.consent || choice === 'denied';
    status.textContent = tracking.consent ? 'Medición aceptada' : choice === 'denied' ? 'Medición rechazada' : '';
    if (tracking.consent && !active) loadContainer();
    if (!tracking.consent && active) revoke();
  }

  settings.hidden = false;
  edit.addEventListener('click', () => {
    editing = true;
    panel.hidden = false;
    panel.focus();
  });
  for (const button of panel.querySelectorAll('button')) {
    button.addEventListener('click', () => {
      try { localStorage.setItem(preference, button.value); }
      catch { /* Si el almacenamiento está bloqueado, decidir solo en esta página. */ }
      apply(button.value);
      if (editing) edit.focus({ preventScroll: true });
      editing = false;
    });
  }
  window.addEventListener('storage', event => {
    if (event.key === preference || event.key === null) apply(readChoice());
  });
  window.addEventListener('pageshow', event => {
    if (event.persisted) apply(readChoice());
  });

  document.addEventListener('click', event => {
    if (!tracking.consent || event.defaultPrevented || !(event.target instanceof Element)) return;
    const link = event.target.closest('a[data-resource][data-destination]');
    if (!(link instanceof HTMLAnchorElement)) return;
    const payload = outboundClick(link, link.dataset.destination, tracking);
    if (payload) window.dataLayer?.push(payload);
  });
  apply(readChoice());
}
