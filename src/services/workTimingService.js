// Shared schedule API. Never report a save until the server confirms persisted settings.
const raw = (import.meta.env.VITE_API_BASE || 'https://stood-rental-vigorous.ngrok-free.dev/api').trim().replace(/\/+$/, '');
const API = /\/api$/i.test(raw) ? raw : raw + '/api';

async function request(path, { method = 'GET', body, signal } = {}) {
  const token = localStorage.getItem('token');
  if (!token) throw new Error('Sign in again to access work timings.');
  const ctrl = new AbortController();
  const cancel = () => ctrl.abort();
  if (signal?.aborted) ctrl.abort();
  else signal?.addEventListener('abort', cancel, { once:true });
  const timer = setTimeout(cancel, 15000);
  try {
    const response = await fetch(API + path, {
      method, signal: ctrl.signal,
      headers: { 'Content-Type':'application/json', 'ngrok-skip-browser-warning':'true', Authorization:'Bearer ' + token },
      ...(body !== undefined ? { body:JSON.stringify(body) } : {}),
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) throw new Error(data?.message || data?.error || (response.status === 404 ? 'Work timings API is not deployed. Restart the updated backend.' : 'Work timings request failed (HTTP ' + response.status + ').'));
    if (!data || typeof data.schedule !== 'object' || !data.schedule || !Number.isInteger(data.revision) || typeof data.configured !== 'boolean' || !Number.isFinite(data.serverNow)) {
      throw new Error('Invalid work timings response. Check the API deployment.');
    }
    return data;
  } catch (error) {
    if (error.name === 'AbortError' && !signal?.aborted) throw new Error('Work timings request timed out. Retry or reload before saving again.');
    throw error;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', cancel);
  }
}
export const workTimingService = { mine: signal => request('/work-timings/mine', {signal}) };
