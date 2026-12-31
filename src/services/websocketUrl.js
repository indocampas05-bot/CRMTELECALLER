// SockJS takes HTTP(S), not ws(s). Do not send production SockJS traffic to the SPA.
export function resolveSockJsUrl({ wsBase, apiBase, apiUrl, pageOrigin } = {}) {
  const fallback = 'https://api.indocrm.tech';
  const origin = pageOrigin || fallback;
  const api = String(apiBase || apiUrl || fallback).trim();
  let source = String(wsBase || '').trim();
  // Legacy relative /ws is a development proxy, not a deployed endpoint.
  if (!source || source.startsWith('/')) {
    const url = new URL(api, origin);
    url.pathname = url.pathname.replace(/\/+$/, '').replace(/\/api$/, '') + '/ws';
    url.search = '';
    url.hash = '';
    source = url.href;
  }
  const url = new URL(source, origin);
  if (url.protocol === 'wss:') url.protocol = 'https:';
  if (url.protocol === 'ws:') url.protocol = 'http:';
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Invalid SockJS URL');
  if (new URL(origin).protocol === 'https:' && url.protocol !== 'https:') {
    throw new Error('HTTPS pages require an HTTPS SockJS endpoint');
  }
  url.pathname = url.pathname.replace(/\/+$/, '');
  url.search = '';
  url.hash = '';
  return url.toString();
}
