// CRM-APP (TELECALLERS)/src/services/callService.js
const API_BASE = import.meta.env.VITE_API_BASE || 'https://api.indocrm.tech/api';
const getToken = () => localStorage.getItem('token');
const request = async (endpoint, options = {}) => {
  const token = getToken();
  const headers = {
    'Content-Type': 'application/json',
    'ngrok-skip-browser-warning': 'true',
    ...options.headers,
  };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const response = await fetch(`${API_BASE}${endpoint}`, {
    cache: "no-store",
    ...options,
    headers,
  });
  if (response.status === 401) {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    window.location.href = '/login';
    throw new Error('Session expired. Please login again.');
  }
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.message || error.error || `API error: ${response.status}`);
  }
  return response.json();
};
// ?period=today|week|month|year  or  ?from=yyyy-MM-dd[&to=yyyy-MM-dd]   (Indian time, decided by the server)
const filterQuery = (filter) => {
  if (!filter) return '';
  const p = new URLSearchParams();
  if (filter.from) { p.set('from', filter.from); if (filter.to) p.set('to', filter.to); }
  else p.set('period', String(filter.period || 'today').toLowerCase());
  return `?${p.toString()}`;
};
export const callService = {
  // Create
  create: (data) => request('/calls', {
    method: 'POST',
    body: JSON.stringify(data),
  }),
  // Update
  update: (id, data) => request(`/calls/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  }),
  updateStatus: (id, status) => request(`/calls/${id}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  }),
  updateOutcome: (id, outcome) => request(`/calls/${id}/outcome`, {
    method: 'PATCH',
    body: JSON.stringify({ outcome }),
  }),
  // Get
  getById: (id) => request(`/calls/${id}`),
  getByLead: (leadId) => request(`/calls/lead/${leadId}`),
  getMyCalls: (filter) => request(`/calls/agent${filterQuery(filter)}`),
  getAgentCalls: (username, filter) => request(`/calls/agent/${encodeURIComponent(username)}${filterQuery(filter)}`),
  // no filter = today. filter = { period } or { from, to }
  getStats: (filter) => request(`/calls/stats${filterQuery(filter)}`),
  // today / week / month / year in one request
  getPeriodStats: () => request('/calls/stats/periods'),
  getAllStats: (filter) => request(`/calls/stats/all${filterQuery(filter)}`),
  getByDateRange: (start, end) => request(`/calls/date-range?start=${start}&end=${end}`),
  // Delete
  delete: (id) => request(`/calls/${id}`, {
    method: 'DELETE',
  }),
  deleteByLead: (leadId) => request(`/calls/lead/${leadId}`, {
    method: 'DELETE',
  }),
};
export default callService;

