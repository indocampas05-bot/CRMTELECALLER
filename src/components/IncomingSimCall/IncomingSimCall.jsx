import React, { useEffect, useRef, useState } from 'react';
import { localSimCallService as sim } from '../../services/localSimCallService';
import './IncomingSimCall.css';
import IncomingDisposition from './IncomingDisposition';
import { leadService } from '../../services/leadService';

function IncomingContact({ requestId }) {
  const [open,setOpen] = useState(false), [matches,setMatches] = useState([]);
  const [leadId,setLeadId] = useState(''), [name,setName] = useState(''), [number,setNumber] = useState('');
  const [busy,setBusy] = useState(false), [message,setMessage] = useState('');
  async function begin(){
    setOpen(true);setBusy(true);setMessage('');
    try{
      const list = await sim.activeIncomingMatches(requestId);
      const rows = Array.isArray(list) ? list : [];
      setMatches(rows);setLeadId(rows.length===1 ? rows[0].leadId : '');
      if(!rows.length) setMessage('No matching school. Use the Call Panel to select the correct school.');
    }catch(e){setMessage(e.message || 'Could not find matching school');}
    finally{setBusy(false);}
  }
  async function save(e){
    e.preventDefault();if(!leadId || busy)return;
    setBusy(true);setMessage('');
    try{
      await leadService.addNamedContact(leadId,name,number);
      setName('');setNumber('');setMessage('Contact saved to this school.');
    }catch(e){setMessage(e.message || 'Could not save contact');}
    finally{setBusy(false);}
  }
  return <div className="incoming-contact">
    {!open ? <button type="button" onClick={begin}>+ Add school contact</button> : <>
      {matches.length>0 && <form onSubmit={save}>
        <label>School<select required value={leadId} onChange={e=>setLeadId(e.target.value)}><option value="">Choose school</option>{matches.map(m=><option key={m.leadId} value={m.leadId}>{m.school || m.name} — {m.district}</option>)}</select></label>
        <label>Contact name<input required maxLength={150} value={name} onChange={e=>setName(e.target.value)}/></label>
        <label>Phone number<input type="tel" required maxLength={24} value={number} onChange={e=>setNumber(e.target.value)}/></label>
        <button type="submit" disabled={busy || !leadId}> {busy?'Saving…':'Save contact'} </button>
      </form>}
      {message && <small role="status">{message}</small>}
      <button type="button" disabled={busy} onClick={()=>setOpen(false)}>Close contact form</button>
    </>}
  </div>;
}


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
            window.dispatchEvent(new CustomEvent('incoming-call-ended'));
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
    if (action === 'recoverEnded' && !window.confirm('Check your phone: confirm only if the call is completely ended and the phone is idle.')) return;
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
      if (action === 'recoverEnded' && !latest?.requestId) window.dispatchEvent(new CustomEvent('incoming-call-ended'));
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
      {call.recoveryRequired && <small>Connection interrupted. Confirm recovery only after the phone call has ended.</small>}
      <div className="incoming-sim-actions"><button disabled={disabled} onClick={() => run('recoverEnded')}>Phone idle — clear old call</button></div>
      {connected && !stale && <IncomingContact key={call.requestId} requestId={call.requestId}/> }
      {busy && <small role="status">Waiting for phone confirmation…</small>}
      {error && <small className="incoming-sim-error" role="alert">{error}</small>}
    </aside></>
  );
}
