const API_BASE =
  import.meta.env.VITE_API_BASE ||
  'https://stood-rental-vigorous.ngrok-free.dev/api';

const request = async (path) => {
  const token = localStorage.getItem('token');
  const response = await fetch(`${API_BASE}${path}`, {
    headers: {
      'Content-Type': 'application/json',
      'ngrok-skip-browser-warning': 'true',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });

  if (response.status === 401 || response.status === 403) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.message || body.error || 'You do not have permission to access reports.');
  }

  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.message || body.error || `Report request failed (${response.status})`);
  }

  return response.json();
};

// arg = 'MONTH' | { period: 'MONTH', from: 'yyyy-MM-dd', to: 'yyyy-MM-dd' }   (from/to win over period)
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

