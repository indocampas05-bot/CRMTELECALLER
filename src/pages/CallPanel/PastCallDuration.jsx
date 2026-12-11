import React, { useState } from 'react';

// Call duration of earlier days, kept apart from TODAY'S PERFORMANCE. Days are Indian days.
const dayKey = (value) => new Date(value).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

const dayLabel = (key) => new Date(`${key}T00:00:00+05:30`).toLocaleDateString('en-IN', {
  timeZone: 'Asia/Kolkata', weekday: 'short', day: '2-digit', month: 'short', year: 'numeric',
});

const NOT_ANSWERED = ['no_answer', 'busy', 'rejected', 'completed', 'ended'];
const NOT_A_CALL = ['outcome_only', 'failed', 'cancelled']; // the phone never dialled

// Same counting rules as the server uses for today's numbers.
const groupByDay = (calls) => {
  const today = dayKey(Date.now());
  const days = new Map();
  calls.forEach((c) => {
    if (NOT_A_CALL.includes(c.callStatus) || !c.startedAt || Number.isNaN(Date.parse(c.startedAt))) return;
    const key = dayKey(c.startedAt);
    if (key >= today) return;
    if (!days.has(key)) days.set(key, { key, total: 0, answered: 0, notAnswered: 0, talkSecs: 0, calls: [] });
    const day = days.get(key);
    const secs = Number(c.durationSeconds) || 0;
    day.total += 1;
    day.calls.push(c);
    if (secs > 0 || c.callStatus === 'connected') { // talk time > 0 = answered
      day.answered += 1;
      day.talkSecs += secs;
    } else if (NOT_ANSWERED.includes(c.callStatus)) {
      day.notAnswered += 1;
    }
  });
  return [...days.values()].sort((a, b) => b.key.localeCompare(a.key));
};

const cell = { padding: '8px 12px', borderBottom: '1px solid #f3f4f6', textAlign: 'left', fontSize: 13 };
const linkButton = { background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: '#7b1113', fontWeight: 600, fontSize: 13 };

const PastCallDuration = ({ calls, fmtTime }) => {
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState('');
  const [expanded, setExpanded] = useState('');
  const allDays = open ? groupByDay(calls) : [];
  const days = date ? allDays.filter((d) => d.key === date) : allDays;

  return (
    <section className="ref-past-calls" style={{ background: '#fff', border: '1px solid #e5e7eb', borderRadius: 12, padding: '10px 14px', margin: '0 0 12px', color: '#1a1a1a' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <button type="button" style={linkButton} onClick={() => setOpen((v) => !v)}>
          {open ? '▾' : '▸'} PAST CALL DURATION
        </button>
        {open && (
          <label style={{ fontSize: 12, color: '#6b7280' }}>
            Date{' '}
            <input type="date" value={date} onChange={(e) => { setDate(e.target.value); setExpanded(e.target.value); }} />
            {date && <button type="button" style={{ ...linkButton, marginLeft: 8 }} onClick={() => { setDate(''); setExpanded(''); }}>All days</button>}
          </label>
        )}
      </div>
      {open && (days.length === 0 ? (
        <p style={{ fontSize: 13, color: '#6b7280' }}>{date ? 'No past calls on this date.' : 'No past calls yet.'}</p>
      ) : (
        <div style={{ maxHeight: 320, overflow: 'auto', marginTop: 8 }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr>{['Date', 'Total calls', 'Answered', 'Not answering', 'Talk time'].map((h) => <th key={h} style={{ ...cell, color: '#6b7280', fontSize: 11 }}>{h}</th>)}</tr>
            </thead>
            <tbody>
              {days.map((day) => (
                <React.Fragment key={day.key}>
                  <tr>
                    <td style={cell}>
                      <button type="button" style={linkButton} onClick={() => setExpanded(expanded === day.key ? '' : day.key)}>
                        {expanded === day.key ? '▾' : '▸'} {dayLabel(day.key)}
                      </button>
                    </td>
                    <td style={cell}>{day.total}</td>
                    <td style={cell}>{day.answered}</td>
                    <td style={cell}>{day.notAnswered}</td>
                    <td style={cell}><b>{fmtTime(day.talkSecs)}</b></td>
                  </tr>
                  {expanded === day.key && day.calls.map((c) => (
                    <tr key={c.id} style={{ background: '#fafafa' }}>
                      <td style={{ ...cell, paddingLeft: 30 }}>{c.time || '--'}</td>
                      <td style={cell} colSpan={2}>{c.name} · {c.number}</td>
                      <td style={cell}>{c.outcome}</td>
                      <td style={cell}>{c.duration}</td>
                    </tr>
                  ))}
                </React.Fragment>
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </section>
  );
};

export default PastCallDuration;

