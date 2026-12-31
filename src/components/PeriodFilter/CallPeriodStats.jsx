// src/components/PeriodFilter/CallPeriodStats.jsx
// Call numbers (Total / Answered / Interested / Not answering / Talk time) for Today, This Week,
// This Month, This Year or a picked date. Numbers always come from the server (Indian time).
//   <CallPeriodStats title="My Calls" fetchStats={(filter) => callService.getStats(filter)} />
import React, { useCallback, useEffect, useRef, useState } from 'react';
import PeriodFilter, { DEFAULT_FILTER, filterLabel } from './PeriodFilter';

export const formatTalkTime = (secs) => {
  const s = Math.max(0, Number(secs) || 0);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  if (h > 0) return `${h}h ${m}m ${r}s`;
  if (m > 0) return `${m}m ${r}s`;
  return `${r}s`;
};

const pct = (n, total) => (total ? Math.round((n / total) * 100) : 0);

const CallPeriodStats = ({ title = 'Call Performance', fetchStats, refreshMs = 5000 }) => {
  const [filter, setFilter] = useState(DEFAULT_FILTER);
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const seq = useRef(0);
  const inFlight = useRef(null);
  const [updated, setUpdated] = useState(null);

  const load = useCallback(async (silent = false) => {
    const key = JSON.stringify(filter);
    if (silent && inFlight.current === key) return;
    inFlight.current = key;
    const mine = ++seq.current;
    if (!silent) { setLoading(true); setStats(null); setUpdated(null); } // never show another period's numbers
    setError('');
    try {
      const res = await fetchStats(filter);
      if (mine === seq.current) { setStats(res); setUpdated(new Date()); }
    } catch (e) {
      if (mine === seq.current) setError(e.message || 'Could not load call numbers');
    } finally {
      if (mine === seq.current) { setLoading(false); inFlight.current = null; }
    }
  }, [fetchStats, filter]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!refreshMs) return undefined;
    const t = setInterval(() => { if (!document.hidden) load(true); }, refreshMs);
    return () => clearInterval(t);
  }, [filter, load, refreshMs]);

  const total = stats?.totalCalls || 0;
  const cards = [
    { label: 'Total Calls', value: total, color: '#4338ca', bg: '#e0e7ff' },
    { label: 'Answered', value: stats?.answered || 0, sub: `${pct(stats?.answered || 0, total)}%`, color: '#16a34a', bg: '#dcfce7' },
    { label: 'Interested', value: stats?.interested || 0, sub: `${pct(stats?.interested || 0, total)}%`, color: '#b45309', bg: '#fef3c7' },
    { label: 'Not Answering', value: stats?.notAnswered || 0, sub: `${pct(stats?.notAnswered || 0, total)}%`, color: '#dc2626', bg: '#fee2e2' },
    { label: 'Talk Time', value: formatTalkTime(stats?.talkSecs), color: '#0369a1', bg: '#e0f2fe' },
  ];

  return (
    <div style={{ background: '#fff', border: '1px solid #e5e7eb', borderRadius: 14, padding: 16, marginBottom: 18 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 12 }}>
        <div>
          <h3 style={{ margin: 0, fontSize: 16, color: '#1e1e2f' }}>{title}</h3>
          <div style={{ fontSize: 12, color: '#6b7280' }}>{filterLabel(filter)} (Indian time){updated && !error && " · Updated " + updated.toLocaleTimeString("en-IN",{timeZone:"Asia/Kolkata"}) + " IST"}</div>
        </div>
        <PeriodFilter value={filter} onChange={setFilter} disabled={loading} />
      </div>
      {error ? (
        <div style={{ padding: 12, borderRadius: 10, background: '#fee2e2', color: '#b91c1c' }}>
          {error} <button type="button" onClick={() => load()} style={{ marginLeft: 8, cursor: 'pointer' }}>Retry</button>
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 }}>
          {cards.map((c) => (
            <div key={c.label} style={{ padding: 12, border: '1px solid #eee', borderRadius: 12, background: c.bg }}>
              <div style={{ fontSize: 22, fontWeight: 700, color: c.color }}>
                {loading ? '…' : c.value}
                {!loading && c.sub && <span style={{ fontSize: 12, marginLeft: 6 }}>{c.sub}</span>}
              </div>
              <div style={{ fontSize: 12, color: '#374151' }}>{c.label}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default CallPeriodStats;
