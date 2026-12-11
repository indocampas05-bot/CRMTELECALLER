// src/components/PeriodFilter/PeriodFilter.jsx
// One filter used by every dashboard / report / performance page:
//   Today | This Week | This Month | This Year   or   a picked date (or From - To).
// value = { period: 'today'|'week'|'month'|'year'|'custom', from: 'yyyy-MM-dd', to: 'yyyy-MM-dd' }
import React from 'react';

export const PERIODS = [
  { key: 'today', label: 'Today' },
  { key: 'week', label: 'This Week' },
  { key: 'month', label: 'This Month' },
  { key: 'year', label: 'This Year' },
];

export const DEFAULT_FILTER = { period: 'today', from: '', to: '' };

/** yyyy-MM-dd of today in Indian time (used as the max of the date pickers). */
export const todayIST = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

const isCustom = (f) => !!(f && f.from);

/** Query string for /calls/stats, /telecallers/call-performance, /reports/... */
export const filterToQuery = (f = DEFAULT_FILTER) => {
  const p = new URLSearchParams();
  if (isCustom(f)) {
    p.set('from', f.from);
    if (f.to) p.set('to', f.to);
  } else {
    p.set('period', (f.period || 'today').toLowerCase());
  }
  return p.toString();
};

/** "Today", "This Week" ... or "10 Dec 2026" / "01 Dec 2026 - 10 Dec 2026" */
export const filterLabel = (f = DEFAULT_FILTER) => {
  if (isCustom(f)) {
    const fmt = (d) => new Date(`${d}T00:00:00+05:30`).toLocaleDateString('en-IN', {
      timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric',
    });
    return f.to && f.to !== f.from ? `${fmt(f.from)} - ${fmt(f.to)}` : fmt(f.from);
  }
  return PERIODS.find((p) => p.key === f.period)?.label || 'Today';
};

export const sameFilter = (a, b) =>
  (a?.period || '') === (b?.period || '') && (a?.from || '') === (b?.from || '') && (a?.to || '') === (b?.to || '');

const tab = (active) => ({
  padding: '7px 14px', borderRadius: 999, border: '1px solid #7b1113', cursor: 'pointer',
  fontWeight: 600, fontSize: 13, background: active ? '#7b1113' : '#fff', color: active ? '#fff' : '#7b1113',
});
const dateInput = { padding: '6px 8px', borderRadius: 8, border: '1px solid #d1d5db', fontSize: 13 };

const PeriodFilter = ({ value = DEFAULT_FILTER, onChange, disabled = false }) => {
  const max = todayIST();
  const custom = isCustom(value);

  const pick = (key) => onChange({ period: key, from: '', to: '' });
  const setFrom = (from) => {
    if (!from) return pick('today');
    // keep "to" only if it is not before "from"
    const to = value.to && value.to >= from ? value.to : '';
    onChange({ period: 'custom', from, to });
  };
  const setTo = (to) => onChange({ period: 'custom', from: value.from || to, to });

  return (
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
      {PERIODS.map((p) => (
        <button key={p.key} type="button" disabled={disabled} onClick={() => pick(p.key)}
          style={tab(!custom && value.period === p.key)}>
          {p.label}
        </button>
      ))}
      <span style={{ fontSize: 12, color: '#6b7280', marginLeft: 6 }}>Date</span>
      <input type="date" style={dateInput} max={max} disabled={disabled} value={value.from || ''}
        onChange={(e) => setFrom(e.target.value)} aria-label="From date" />
      <span style={{ fontSize: 12, color: '#6b7280' }}>to</span>
      <input type="date" style={dateInput} max={max} min={value.from || undefined} disabled={disabled}
        value={value.to || ''} onChange={(e) => setTo(e.target.value)} aria-label="To date" />
      {custom && (
        <button type="button" disabled={disabled} onClick={() => pick('today')}
          style={{ ...tab(false), borderColor: '#d1d5db', color: '#6b7280' }}>
          Clear
        </button>
      )}
    </div>
  );
};

export default PeriodFilter;
