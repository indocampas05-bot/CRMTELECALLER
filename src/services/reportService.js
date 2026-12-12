const rawBase = import.meta.env.VITE_API_BASE || import.meta.env.VITE_API_URL || '/api';
const API_BASE = rawBase.replace(/\/+$/, '');
async function request(path) {
  const token = localStorage.getItem('token') || localStorage.getItem('accessToken');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25000);
  try {
    const response = await fetch(`${API_BASE}${path}`, {
      cache:'no-store', signal:controller.signal,
      headers:{Accept:'application/json','ngrok-skip-browser-warning':'true',...(token?{Authorization:`Bearer ${token}`}:{})}
    });
    const data = await response.json().catch(()=>null);
    if(!response.ok) throw new Error(data?.message || data?.error || `Reports API failed (HTTP ${response.status})`);
    if(data===null || typeof data!=='object') throw new Error('Reports API did not return valid JSON. Check VITE_API_BASE and the running backend.');
    if(token !== (localStorage.getItem('token') || localStorage.getItem('accessToken'))) throw new Error('Login changed. Refresh the report.');
    return data;
  } finally {clearTimeout(timer);}
}
const q = (arg = 'MONTH') => {
  const f = typeof arg === 'string' ? { period: arg } : (arg || {});
  const p = new URLSearchParams();
  p.set('period', f.period || 'MONTH');
  if (f.from) { p.set('from', f.from); if (f.to) p.set('to', f.to); }
  return p.toString();
};

export const reportService = {
  getMyReport: (period = 'MONTH') =>
    request(`/reports/mine?${q(period)}`),

  getOverallReport: (period = 'MONTH') =>
    request(`/reports/overall?${q(period)}`),

  getTelecallerReports: (period = 'MONTH') =>
    request(`/reports/telecallers?${q(period)}`),

  getTelecallerReport: (username, period = 'MONTH') =>
    request(`/reports/telecallers/${encodeURIComponent(username)}?${q(period)}`),
};

