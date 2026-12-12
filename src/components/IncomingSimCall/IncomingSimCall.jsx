import React, { useEffect, useRef, useState } from 'react';
import { localSimCallService as sim } from '../../services/localSimCallService';
import './IncomingSimCall.css';
import IncomingDisposition from './IncomingDisposition';

export default function IncomingSimCall() {
  const [call, setCall] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [stale, setStale] = useState(false);
  const previousCall = useRef(null);
  useEffect(() => {
    let cancelled = false;
    let timer;
    async function poll() {
      try {
        const token = localStorage.getItem("token");
        const data = await sim.activeIncoming();
        if (!cancelled && token === localStorage.getItem("token")) {
          const next = data?.requestId ? data : null;
          if (previousCall.current && !next) {
            window.dispatchEvent(new CustomEvent('incoming-disposition-saved'));
          }
          previousCall.current = next?.requestId || null;
          setCall(next);
          setStale(false);
        }
      } catch (e) {
        if (!cancelled) setStale(true);
      } finally {
        if (!cancelled) timer = setTimeout(poll, 1000);
      }
    }
    poll();
    return () => { cancelled = true; clearTimeout(timer); };
  }, []);
  useEffect(() => { setError(''); }, [call?.requestId]);
  async function run(action) {
    if (!call || busy || stale) return;
    const id = call.requestId;
    setBusy(true);
    setError('');
    try {
      const parent = await sim[action](id);
      if (parent.followUpRequestId) {
        const result = await sim.waitForAction(parent.followUpRequestId);
        if (!result.ok) throw new Error(result.message);
      } else if (parent.status === 'RINGING' && (action === 'answer' || action === 'reject')) {
        throw new Error('No command was queued.');
      }
      const latest = await sim.activeIncoming();
      setCall(latest?.requestId ? latest : null);
    } catch (e) { setError(e.message || 'Phone command failed.'); }
    finally { setBusy(false); }
  }
  if (!call) return <><IncomingDisposition active={false} /></>;
  const ringing = call.status === 'RINGING';
  const connected = call.status === 'CONNECTED' || call.status === 'ON_HOLD';
  const disabled = stale || busy;
  return (
    <><IncomingDisposition active={true} /><aside className="incoming-sim" role="region" aria-label="Incoming SIM call">
      <div className="incoming-sim-heading">{ringing ? 'Incoming SIM call' : call.status === 'ON_HOLD' ? 'Incoming call on hold' : 'Incoming call connected'}</div>
      <strong>{call.leadMobile || 'Unknown caller'}</strong>
      <small>{stale ? 'Connection lost — controls disabled' : 'Voice follows the phone’s actual audio route'}</small>
      {connected && <small>Talk time: {Math.floor((call.duration || 0) / 60)}:{String((call.duration || 0) % 60).padStart(2, '0')}</small>}
      <div className="incoming-sim-actions">
        {ringing && <>
          <button disabled={disabled} onClick={() => run('answer')}>Answer</button>
          <button disabled={disabled} className="danger" onClick={() => run('reject')}>Reject</button>
        </>}
        {connected && <>
          <button disabled={disabled} onClick={() => run(call.muted ? 'unmute' : 'mute')}>{call.muted ? 'Unmute' : 'Mute'}</button>
          <button disabled={disabled} onClick={() => run(call.status === 'ON_HOLD' ? 'resume' : 'hold')}>{call.status === 'ON_HOLD' ? 'Resume' : 'Hold'}</button>
          <button disabled={disabled} className="danger" onClick={() => run('hangup')}>End call</button>
        </>}
      </div>
      {busy && <small role="status">Waiting for phone confirmation…</small>}
      {error && <small className="incoming-sim-error" role="alert">{error}</small>}
    </aside></>
  );
}
