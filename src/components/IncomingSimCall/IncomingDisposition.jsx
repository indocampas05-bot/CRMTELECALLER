import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { INCOMING_OUTCOMES as outcomes } from '../../services/callOutcomes';
import { localSimCallService as sim } from '../../services/localSimCallService';


const fmt = s => `${Math.floor((Number(s)||0)/60)}:${String((Number(s)||0)%60).padStart(2,'0')}`;

function Form({ call, count, onSaved, onLater }) {
  const options = call.matches || [];
  const initial = options.length === 1 ? options[0] : null;
  const [leadId,setLeadId] = useState(initial?.leadId || '');
  const [name,setName] = useState(call.contactPerson || initial?.name || '');
  const [org,setOrg] = useState(call.leadName || initial?.school || '');
  const [outcome,setOutcome] = useState(call.outcome || (call.status === 'rejected' ? 'Rejected' : call.status === 'no_answer' ? 'Missed' : ''));
  const [notes,setNotes] = useState(call.notes || '');
  const [saving,setSaving] = useState(false);
  const [error,setError] = useState('');
  function choose(id) {
    const selected = options.find(x => x.leadId === id);
    setLeadId(id);
    setName(selected?.name || '');
    setOrg(selected?.school || '');
  }
  async function save(e) {
    e.preventDefault();
    if(saving) return;
    if(!name.trim() && !org.trim()) { setError('Enter the caller name or organisation. If unknown, enter Unknown.'); return; }
    setSaving(true); setError('');
    try {
      await sim.saveIncomingDisposition(call.requestId,{leadId,callerName:name,organisation:org,outcome,notes});
      onSaved(call.requestId);
    } catch(e) { setError(e.message || 'Save failed. Please retry.'); }
    finally { setSaving(false); }
  }
  return <div className="incoming-disposition-backdrop">
    <section className="incoming-disposition" role="dialog" aria-modal="true" aria-labelledby="incoming-disposition-title">
      <div className="incoming-disposition-head"><h2 id="incoming-disposition-title">Incoming call — save details</h2><span>{count} pending</span></div>
      <div className="incoming-summary"><b>{call.leadMobile || 'Unknown number'}</b><span>Talk time: {fmt(call.duration)}</span><span>Status: {call.status?.replaceAll('_',' ')}</span><span>Ended: {call.endedAt ? new Date(call.endedAt).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'}) + ' IST' : '—'}</span></div>
      <small>{options.length === 1 ? 'Matching CRM lead found. Verify the caller details.' : options.length > 1 ? 'Multiple matching leads. Choose the correct one.' : 'No matching lead in your assigned districts. Enter caller details.'}</small>
      <form onSubmit={save}>
        {options.length > 0 && <label>Match existing lead<select value={leadId} onChange={e=>choose(e.target.value)}><option value="">No link / unknown caller</option>{options.map(l=><option key={l.leadId} value={l.leadId}>{l.school || l.name || l.leadId} — {l.district}</option>)}</select></label>}
        <label>Caller name<input maxLength={150} value={name} onChange={e=>setName(e.target.value)} placeholder="Name / Unknown"/></label>
        <label>School / Company<input maxLength={200} value={org} onChange={e=>setOrg(e.target.value)} placeholder="Organisation name"/></label>
        <label>Outcome *<select required value={outcome} onChange={e=>setOutcome(e.target.value)}><option value="">Choose outcome</option>{outcomes.map(o=><option key={o}>{o}</option>)}</select></label>
        <label>Call notes<textarea maxLength={2000} rows={3} value={notes} onChange={e=>setNotes(e.target.value)} placeholder="Who called and why?"/></label>
        {error && <div role="alert" className="incoming-sim-error">{error}</div>}
        <div className="incoming-disposition-actions"><button type="button" disabled={saving} onClick={onLater}>Save later</button><button type="submit" disabled={saving}>{saving?'Saving…':'Save call details'}</button></div>
      </form>
    </section>
  </div>;
}
export default function IncomingDisposition({ active }) {
  const [pending,setPending] = useState([]);
  const [later,setLater] = useState(false);
  const [history,setHistory] = useState(null);
  const [error,setError] = useState('');
  const [savedIds,setSavedIds] = useState([]);
  useEffect(()=>{
    let stopped=false, timer, inFlight=false;
    async function poll(){
      if (inFlight || stopped) return;
      inFlight=true;
      try {
        const rows=await sim.pendingIncoming();
        if(!stopped) { setPending(Array.isArray(rows)?rows:[]); setError(''); }
      } catch(e) { if(!stopped) setError(e.message||'Unable to load incoming calls'); }
      finally { inFlight=false; if(!stopped) timer=setTimeout(poll,1800); }
    }
    const onEnd = () => { clearTimeout(timer); poll(); };
    poll();
    window.addEventListener('incoming-call-ended',onEnd);
    return ()=>{stopped=true;clearTimeout(timer);window.removeEventListener('incoming-call-ended',onEnd);};
  },[]);
  const historyOpen=history!==null;
  useEffect(()=>{
    if(!historyOpen)return undefined;
    let stopped=false,timer;
    async function refresh(){
      try {const rows=await sim.incomingHistory();if(!stopped)setHistory(Array.isArray(rows)?rows:[]);}
      catch(e){if(!stopped)setError(e.message||'Unable to refresh history');}
      finally{if(!stopped)timer=setTimeout(refresh,2500);}
    }
    timer=setTimeout(refresh,2500);
    return ()=>{stopped=true;clearTimeout(timer);};
  },[historyOpen]);
  const visible=pending.filter(c=>!savedIds.includes(c.requestId));
  const call=visible[0]?.matches ? visible[0] : null;
  useEffect(()=>{setLater(false);},[call?.requestId]);
  async function openHistory(){
    try {setHistory(await sim.incomingHistory()); setError('');}
    catch(e){setError(e.message||'Unable to load history');}
  }
  function saved(id){
    setSavedIds(ids=>[...ids,id]);
    setPending([]);
    setHistory(null);setLater(false);
    window.dispatchEvent(new Event('incoming-disposition-saved'));
    window.dispatchEvent(new Event('crm-lead-changed'));
  }
  return <>
    {!active && <div className="incoming-history-launch">
      {call && later && <button onClick={()=>setLater(false)}>Pending incoming details ({visible.length})</button>}
      <button onClick={openHistory}>Incoming call history</button>
      {error && <small role="alert">{error}</small>}
    </div>}
    {call && !later && createPortal(<div hidden={active}><Form key={call.requestId} call={call} count={visible.length} onSaved={saved} onLater={()=>setLater(true)}/></div>,document.body)}
    {history && !active && (!call || later) && <div className="incoming-disposition-backdrop"><section className="incoming-disposition incoming-history" role="dialog" aria-modal="true" aria-label="Incoming call history">
      <div className="incoming-disposition-head"><h2>Incoming call history</h2><button onClick={()=>setHistory(null)}>Close</button></div>
      {history.length===0 && <p>No incoming calls saved yet.</p>}
      {history.map(c=><article key={c.requestId}><b>{c.leadName || c.contactPerson || 'Unknown caller'}</b><span>{c.leadMobile || 'Unknown number'}</span><span>{c.endedAt ? new Date(c.endedAt).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'}) : '—'} · {fmt(c.duration)} · {c.status}</span><span>{c.outcome || 'Details pending'}</span>{c.notes && <p>{c.notes}</p>}</article>)}
    </section></div>}
  </>;
}
