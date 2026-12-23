import React, {useState, useEffect, useMemo, useRef} from 'react';
import {
  FiArrowLeft, FiArrowRight, FiCalendar, FiCheck, FiChevronLeft, FiChevronRight,
  FiClock, FiEdit3, FiFilter, FiMessageSquare, FiPhone, FiPlus, FiRefreshCw,
  FiSearch, FiUser, FiX, FiInfo, FiCheckCircle, FiInbox, FiTrendingUp
} from 'react-icons/fi';
import {pipelineApi, outcomes, stages, columns} from './pipelineApi';
import {normalizeHistory, readableText, formatActivityTime, followupLabel} from './pipelineHistory';
import './Pipeline.css';

const dateParts = () => new Intl.DateTimeFormat('en-CA', {timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const states = ['Pending','Upcoming','Overdue','Completed','Cancelled','Missed'];
const toneFor = value => ({
  'Not Answering':'warning','Answering':'positive','Not Interested':'negative','Interested':'positive',
  'Demo':'blue','Quotation':'purple','Agreement':'purple','Payment':'warning','Client':'positive',
  'Pending':'warning','Upcoming':'blue','Overdue':'negative','Completed':'positive','Cancelled':'neutral','Missed':'negative'
}[value] || 'neutral');

function StatusPill({value}) {
  if(!value)return <span className="pl-unset">—</span>;
  return <span className={'pl-pill pl-pill-'+toneFor(value)}><span className="pl-pill-dot"/>{value}</span>;
}
function EmployeeSelect({options,value,onChange,all=true,disabled=false}) {
  return <select aria-label="Telecaller" value={value} disabled={disabled} onChange={e=>onChange(e.target.value)} required={!all}>
    <option value="">{all?'All telecallers':'Select telecaller'}</option>
    {options.map(e=><option key={e.username} value={e.username}>{e.fullName || e.username}</option>)}
  </select>;
}
function useEmployees(admin) {
  const [employees,setEmployees]=useState([]);
  const [error,setError]=useState('');
  useEffect(()=>{
    let active=true;
    if(admin)pipelineApi.employees().then(v=>{if(active)setEmployees(Array.isArray(v)?v:[])}).catch(e=>{if(active)setError(e.message)});
    return()=>{active=false};
  },[admin]);
  return {employees,error};
}
function initials(value) {
  return String(value||'Lead').trim().split(/\s+/).slice(0,2).map(s=>s[0]?.toUpperCase()).join('')||'L';
}
function dateTimeInput(row) {
  const value=String(row.rawFollowupDate||row.followupDate||'');
  if(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value))return value.slice(0,16);
  if(/^\d{4}-\d{2}-\d{2}$/.test(value))return value+'T09:00';
  return dateParts()+'T09:00';
}
function ModalShell({children,onClose,label,className='',busy=false}) {
  const ref=useRef(null);
  useEffect(()=>{
    const previous=document.activeElement;
    const panel=ref.current;
    panel?.focus();
    const handler=e=>{
      if(e.key==='Escape'&&!busy){e.preventDefault();onClose();}
      if(e.key==='Tab'&&panel){
        const tabbable=[...panel.querySelectorAll('button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),a[href],[tabindex="0"]')].filter(el=>el.getClientRects().length>0);
        if(!tabbable.length){e.preventDefault();return}
        if(!panel.contains(document.activeElement)||(e.shiftKey&&document.activeElement===tabbable[0])){if(e.shiftKey){e.preventDefault();tabbable.at(-1).focus()}}
        else if(!e.shiftKey&&document.activeElement===tabbable.at(-1)){e.preventDefault();tabbable[0].focus()}
      }
    };
    document.addEventListener('keydown',handler);
    const overflow=document.body.style.overflow;
    document.body.style.overflow='hidden';
    return()=>{document.removeEventListener('keydown',handler);document.body.style.overflow=overflow;previous?.focus?.()};
  },[onClose,busy]);
  return <div className="pl-overlay" onMouseDown={e=>{if(e.target===e.currentTarget&&!busy)onClose()}}>
    <section ref={ref} tabIndex={-1} className={'pl-dialog '+className} role="dialog" aria-modal="true" aria-label={label}>{children}</section>
  </div>;
}
function HistoryTimeline({detail,loading,error}) {
  const history=useMemo(()=>normalizeHistory(detail?.history),[detail?.history]);
  const [filter,setFilter]=useState('all');
  const [limit,setLimit]=useState(12);
  const filtered=filter==='all'?history:history.filter(h=>h.kind===filter);
  const icons={status:FiTrendingUp,followup:FiCalendar,assignment:FiUser,remark:FiMessageSquare,activity:FiCheckCircle};
  return <section className="pl-timeline-panel" aria-label="Activity history">
    <div className="pl-section-head">
      <div><h3>Activity history <span className="pl-count">{history.length}</span></h3><p>Recent updates and remarks</p></div>
      <select aria-label="Filter activity history" value={filter} onChange={e=>{setFilter(e.target.value);setLimit(12)}}>
        <option value="all">All activity</option><option value="status">Status changes</option>
        <option value="followup">Follow-ups</option><option value="assignment">Assignments</option><option value="remark">Remarks</option><option value="activity">Other activity</option>
      </select>
    </div>
    {loading?<div className="pl-history-empty"><span className="pl-spinner"/><p>Loading activity…</p></div>:
      error&&!detail?<div className="pl-history-empty"><FiInfo/><p>Unable to load history.</p></div>:
      !filtered.length?<div className="pl-history-empty"><FiClock/><h4>{history.length?'No matching activity':'No activity recorded'}</h4><p>{history.length?'Choose another activity filter.':'Updates and remarks will appear here.'}</p></div>:
      <div className="pl-timeline-scroll" tabIndex={0} aria-label="Activity entries">
        <ol className="pl-timeline">
          {filtered.slice(0,limit).map((h,i)=>{
            const Icon=icons[h.kind]||FiClock;
            return <li key={h.id+'-'+i} className="pl-timeline-item">
              <span className={'pl-timeline-icon pl-event-'+h.kind}><Icon size={15}/></span>
              <article className="pl-event-card">
                <div className="pl-event-header"><h4>{h.title}</h4><span className="pl-event-category">{h.kind==='status'?'Status':h.kind==='followup'?'Follow-up':h.kind==='remark'?'Remark':h.kind==='assignment'?'Assignment':'Activity'}</span></div>
                <div className="pl-event-meta"><span title={h.updatedBy}>{h.updatedBy}</span><span className="pl-meta-dot"/><time>{formatActivityTime(h.createdAt)}</time></div>
                {(h.previousValue||h.newValue)&&<div className="pl-transition">
                  <span className="pl-step-value">{h.previousValue||'Not set'}</span>
                  <FiArrowRight size={14} aria-hidden="true"/>
                  <span className="pl-step-value pl-step-current">{h.newValue||(h.kind==='followup'?'Cleared':'Not set')}</span>
                </div>}
                {h.description&&<p className="pl-event-description">{h.description}</p>}
              </article>
            </li>;
          })}
        </ol>
        {limit<filtered.length&&<button className="pl-button pl-load-more" type="button" onClick={()=>setLimit(n=>n+12)}>Show more activity ({filtered.length-limit})</button>}
      </div>}
  </section>;
}
function LeadEditor({row,admin,employees,onClose,onSaved,followups}) {
  const [detail,setDetail]=useState(null),[action,setAction]=useState(followups?'schedule':'stage'),[value,setValue]=useState('');
  const [remarks,setRemarks]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[loading,setLoading]=useState(true),[reload,setReload]=useState(0);
  const live=useMemo(()=>({...row,...(detail||{}), salesStage:detail?.salesStage||row.salesStage,callOutcome:detail?.callOutcome||row.callOutcome}),[row,detail]);
  useEffect(()=>{
    let active=true;setLoading(true);setError('');
    pipelineApi.detail(row.id).then(v=>{if(active){if(!v||typeof v!=='object')throw Error('Invalid lead details.');setDetail(v)}})
      .catch(e=>{if(active)setError(e.message)}).finally(()=>{if(active)setLoading(false)});
    return()=>{active=false};
  },[row.id,reload]);
  useEffect(()=>{
    setValue(action==='stage'?live.salesStage||'':action==='outcome'?live.callOutcome||'':action==='schedule'?dateTimeInput(live):action==='assign'?live.employee||'':'');
  },[action,live]);
  const closeRef=useRef(onClose);closeRef.current=onClose;
  const close=React.useCallback(()=>closeRef.current(),[]);
  const needsValue=['stage','outcome','schedule','assign'].includes(action);
  const openFollowup=Boolean(live.followupDate)&&!['Completed','Cancelled'].includes(live.status);
  const hasError=Boolean(error);
  const changeAction=next=>{setError('');setAction(next)};
  async function save(e){
    e.preventDefault();if(busy||!detail||loading)return;
    setBusy(true);setError('');
    try {
      await pipelineApi.mutate(row.id,{action,value,remarks:remarks.trim()});
      window.dispatchEvent(new Event('followups-changed'));
      await onSaved();close();
    } catch(e){setError(e.message||'Unable to save this update.')}finally{setBusy(false)}
  }
  const actions=[
    ['stage','Update sales stage'],['outcome','Update call outcome'],
    ['schedule',openFollowup?'Reschedule follow-up':'Schedule follow-up'],
    ...(openFollowup?[['complete','Complete follow-up'],['cancel','Cancel follow-up']]:[]),
    ...(admin?[['assign','Assign telecaller']]:[]),['remark','Add remark']
  ];
  return <ModalShell label={'Manage lead: '+live.name} onClose={close} busy={busy} className="pl-lead-dialog">
    <header className="pl-dialog-header">
      <div className="pl-lead-heading"><div className="pl-lead-avatar">{initials(live.name)}</div><div className="pl-lead-title"><h2>{live.name||'Lead'}</h2><div className="pl-lead-meta"><span>{live.leadId||'—'}</span><span className="pl-meta-dot"/><FiUser size={14}/><span>{live.employeeName||'Unassigned'}</span></div></div></div>
      <button className="pl-icon-button" type="button" onClick={close} disabled={busy} aria-label="Close lead details"><FiX size={20}/></button>
    </header>
    <div className="pl-lead-summary">
      <div><span className="pl-summary-label"><FiTrendingUp/> Sales stage</span><StatusPill value={live.salesStage}/></div>
      <div><span className="pl-summary-label"><FiPhone/> Call outcome</span><StatusPill value={live.callOutcome}/></div>
      <div><span className="pl-summary-label"><FiCalendar/> Next follow-up</span><strong>{followupLabel(live.rawFollowupDate||live.followupDate)}</strong></div>
    </div>
    {hasError&&<div className="pl-error pl-dialog-error" role="alert"><FiInfo/><span>{readableText(error,400)||'Something went wrong. Please retry.'}</span>{!detail&&!loading&&<button type="button" className="pl-button" onClick={()=>setReload(n=>n+1)}>Retry</button>}</div>}
    <div className="pl-dialog-content">
      <section className="pl-update-panel">
        <div className="pl-section-head"><div><h3>Update lead</h3><p>Manage follow-ups and sales progress</p></div></div>
        <form id="pl-lead-update-form" className="pl-form" onSubmit={save}>
          <label>Action<select value={action} onChange={e=>changeAction(e.target.value)} disabled={busy||loading}>{actions.map(([a,label])=><option key={a} value={a}>{label}</option>)}</select></label>
          {(action==='stage'||action==='outcome')&&<label>{action==='stage'?'Sales stage':'Call outcome'} <span className="pl-required">*</span><select required value={value} onChange={e=>setValue(e.target.value)} disabled={busy||loading}><option value="">Select {action==='stage'?'stage':'outcome'}</option>{(action==='stage'?stages:outcomes).map(s=><option key={s}>{s}</option>)}</select></label>}
          {action==='schedule'&&<label>Follow-up date & time (IST) <span className="pl-required">*</span><input type="datetime-local" required value={value} onChange={e=>setValue(e.target.value)} disabled={busy||loading}/></label>}
          {action==='assign'&&<label>Telecaller <span className="pl-required">*</span><EmployeeSelect all={false} options={employees} value={value} onChange={setValue} disabled={busy||loading}/></label>}
          {['complete','cancel'].includes(action)&&<div className="pl-action-notice"><FiInfo/><span>{action==='complete'?'This marks the current follow-up as completed.':'This cancels the current follow-up.'} The previous schedule remains in activity history.</span></div>}
          <label>Remarks {action==='remark'?<span className="pl-required">*</span>:<span className="pl-optional">Optional</span>}
            <textarea placeholder="Enter a clear update or next step…" value={remarks} maxLength={2000} onChange={e=>setRemarks(e.target.value)} disabled={busy||loading} required={action==='remark'}/>
            <span className="pl-character-count">{remarks.length}/2000</span>
          </label>
        </form>
      </section>
      <HistoryTimeline detail={detail} loading={loading} error={error}/>
    </div>
    <footer className="pl-dialog-footer">
      <button className="pl-button" type="button" onClick={close} disabled={busy}>Cancel</button>
      <button className="pl-button pl-primary" type="submit" form="pl-lead-update-form" disabled={busy||loading||!detail||(needsValue&&!value)||(action==='remark'&&!remarks.trim())}>{busy?<span className="pl-spinner pl-spinner-light"/>:<FiCheck/>}{busy?'Saving…':'Save update'}</button>
    </footer>
  </ModalShell>;
}

function LeadPicker({employee,onClose,onSelect}) {
  const [search,setSearch]=useState(''),[items,setItems]=useState([]),[error,setError]=useState(''),[loading,setLoading]=useState(true);
  useEffect(()=>{
    let active=true;setError('');setLoading(true);
    const t=setTimeout(()=>pipelineApi.leads({column:'All Leads',employee,search,size:100})
      .then(v=>{if(active)setItems(Array.isArray(v?.items)?v.items:[])}).catch(e=>{if(active){setItems([]);setError(e.message)}})
      .finally(()=>{if(active)setLoading(false)}),180);
    return()=>{active=false;clearTimeout(t)};
  },[employee,search]);
  const closeRef=useRef(onClose);closeRef.current=onClose;
  const close=React.useCallback(()=>closeRef.current(),[]);
  return <ModalShell onClose={close} label="Select a lead" className="pl-picker-dialog">
    <header className="pl-dialog-header"><div><h2>Schedule follow-up</h2><p>Select an assigned lead</p></div><button className="pl-icon-button" onClick={close} aria-label="Close"><FiX size={20}/></button></header>
    <div className="pl-picker-content">
      <div className="pl-search"><FiSearch/><input placeholder="Search school, lead ID or mobile" aria-label="Search assigned leads" value={search} onChange={e=>setSearch(e.target.value)}/></div>
      {error&&<p className="pl-error">{error}</p>}
      {loading?<div className="pl-history-empty"><span className="pl-spinner"/>Loading leads…</div>:
        !items.length?<div className="pl-history-empty"><FiInbox/><p>No matching leads.</p></div>:
        <div className="pl-picker-list">{items.map(r=><button key={r.id} className="pl-picker-row" onClick={()=>onSelect(r)}><span className="pl-small-avatar">{initials(r.name)}</span><span><b>{r.name}</b><small>{r.leadId} · {r.employeeName}</small></span><FiArrowRight/></button>)}</div>}
      {items.length===100&&<p className="pl-picker-hint">Showing 100 matches. Narrow your search to find a specific lead.</p>}
    </div>
  </ModalShell>;
}

export default function Pipeline({column,admin=false,onNavigate,followups=false}) {
  const {employees,error:employeeError}=useEmployees(admin);
  const [employee,setEmployee]=useState(''),[search,setSearch]=useState(''),[from,setFrom]=useState(''),[to,setTo]=useState(''),[status,setStatus]=useState('');
  const [choosing,setChoosing]=useState(false),[page,setPage]=useState(0),[data,setData]=useState([]),[total,setTotal]=useState(0),[loading,setLoading]=useState(true),[error,setError]=useState(''),[version,setVersion]=useState(0),[editing,setEditing]=useState(null);
  const invalid=from&&to&&from>to;
  useEffect(()=>{
    let active=true,inFlight=false;
    if(invalid){setError('Start date must not be after end date.');setData([]);setTotal(0);setLoading(false);return}
    setLoading(true);setError('');setData([]);setTotal(0);
    const params={employee,search,from,to};
    const run=async()=>{
      if(inFlight)return;inFlight=true;
      try {
        const result=followups?await pipelineApi.followups({...params,status}):await pipelineApi.leads({...params,column,page,size:25});
        if(active){const items=followups?result:result?.items;setData(Array.isArray(items)?items:[]);setTotal(followups?(Array.isArray(items)?items.length:0):Number(result?.total)||0);setError('')}
      } catch(e){if(active){setError(e.message);setData([]);setTotal(0)}}finally{inFlight=false;if(active)setLoading(false)}
    };
    const timer=setTimeout(run,180),poll=setInterval(()=>{if(!document.hidden)run()},15000);
    return()=>{active=false;clearTimeout(timer);clearInterval(poll)};
  },[employee,search,from,to,status,page,column,followups,version,invalid]);
  const filter=setter=>v=>{setter(v);setPage(0)};
  const visible=followups?data.slice(page*25,page*25+25):data;
  const totalPages=Math.max(1,Math.ceil(total/25));
  const hasFilters=Boolean(employee||search||from||to||status);
  const clear=()=>{setEmployee('');setSearch('');setFrom('');setTo('');setStatus('');setPage(0)};
  useEffect(()=>{if(!loading&&page>=totalPages)setPage(totalPages-1)},[loading,page,totalPages]);
  return <main className="pl-root">
    <header className="pl-page-header">
      <div><div className="pl-page-title"><h1>{followups?'Follow-ups':column}</h1><span className="pl-total">{total.toLocaleString('en-IN')}</span></div><p>{admin?'Manage and track lead activity across telecallers.':'Manage your assigned leads and follow-ups.'}</p></div>
      <div className="pl-actions">
        {!followups&&<button className="pl-button" onClick={()=>onNavigate?.('leads')}><FiArrowLeft/>All leads</button>}
        <button className="pl-button" onClick={()=>setVersion(v=>v+1)} disabled={loading}><FiRefreshCw/>Refresh</button>
        {followups&&<button className="pl-button pl-primary" onClick={()=>setChoosing(true)}><FiPlus/>Schedule follow-up</button>}
      </div>
    </header>
    <section className="pl-content-card">
      <div className="pl-filter">
        <label className="pl-search-filter">Search leads<div className="pl-search"><FiSearch/><input value={search} placeholder="School, lead ID, phone…" onChange={e=>filter(setSearch)(e.target.value)}/>{search&&<button className="pl-search-clear" type="button" onClick={()=>filter(setSearch)('')} aria-label="Clear search"><FiX/></button>}</div></label>
        {admin&&<label>Telecaller<EmployeeSelect options={employees} value={employee} onChange={filter(setEmployee)}/></label>}
        <label>{followups?'Scheduled from':'Updated from'}<input type="date" value={from} onChange={e=>filter(setFrom)(e.target.value)}/></label>
        <label>To<input type="date" value={to} min={from||undefined} onChange={e=>filter(setTo)(e.target.value)}/></label>
        {followups&&<label>Status<select value={status} onChange={e=>filter(setStatus)(e.target.value)}><option value="">All statuses</option>{states.map(s=><option key={s}>{s}</option>)}</select></label>}
        {hasFilters&&<button className="pl-button pl-clear-button" type="button" onClick={clear}><FiX/> Clear filters</button>}
      </div>
      {(error||employeeError)&&<div role="alert" className="pl-error pl-list-error"><FiInfo/><span>{readableText(error||employeeError,400)||'Unable to load data.'}</span></div>}
      <div className="pl-table-wrap"><table className="pl-table">
        <thead><tr><th>Lead</th><th>Contact</th><th>Telecaller</th><th>Call outcome</th><th>Sales stage</th><th>Follow-up</th>{followups&&<th>Status</th>}<th>Actions</th></tr></thead>
        <tbody>
          {loading?<tr><td colSpan={followups?8:7}><div className="pl-table-empty"><span className="pl-spinner"/><p>Loading leads…</p></div></td></tr>:
            !visible.length?<tr><td colSpan={followups?8:7}><div className="pl-table-empty"><FiInbox size={30}/><h3>No matching records</h3><p>{hasFilters?'Try a different search or filter.':'There are no records in this view yet.'}</p>{hasFilters&&<button className="pl-button" onClick={clear}>Clear filters</button>}</div></td></tr>:
            visible.map(r=><tr key={r.eventId||r.id}>
              <td><div className="pl-table-lead"><span className="pl-small-avatar">{initials(r.name)}</span><div><b>{r.name||'Lead'}</b><small>{r.leadId}{r.district?' · '+r.district:''}</small></div></div></td>
              <td className="pl-nowrap">{r.mobile||'—'}</td><td><span className="pl-employee"><FiUser/>{r.employeeName||'Unassigned'}</span></td>
              <td><StatusPill value={r.callOutcome}/></td><td><StatusPill value={r.salesStage}/></td>
              <td><span className="pl-date-cell">{followupLabel(r.rawFollowupDate||(followups?r.date:r.followupDate))}</span>{readableText(r.remarks)&&<small className="pl-remark-preview" title={readableText(r.remarks)}>{readableText(r.remarks)}</small>}</td>
              {followups&&<td><StatusPill value={r.status}/></td>}
              <td><div className="pl-row-actions"><button className="pl-button pl-manage" title="Manage lead" onClick={()=>setEditing(r)}><FiEdit3 size={14}/>Manage</button>{!admin&&onNavigate&&<button className="pl-icon-button pl-call-button" title="Open call panel" aria-label="Open call panel" onClick={()=>onNavigate('callpanel',{state:{leadId:r.leadId,lead:{...r,school:r.name,assignedTo:r.employee},action:'open'}})}><FiPhone size={16}/></button>}</div></td>
            </tr>)
          }
        </tbody>
      </table></div>
      <footer className="pl-pagination"><span>{total?('Showing '+(page*25+1)+'–'+Math.min((page+1)*25,total)+' of '+total.toLocaleString('en-IN')):'0 records'}</span><div><button className="pl-icon-button" aria-label="Previous page" disabled={loading||page===0} onClick={()=>setPage(p=>p-1)}><FiChevronLeft/></button><span className="pl-page-index">Page {page+1} of {totalPages}</span><button className="pl-icon-button" aria-label="Next page" disabled={loading||page+1>=totalPages} onClick={()=>setPage(p=>p+1)}><FiChevronRight/></button></div></footer>
    </section>
    {choosing&&<LeadPicker employee={employee} onClose={()=>setChoosing(false)} onSelect={r=>{setChoosing(false);setEditing(r)}}/>}
    {editing&&<LeadEditor row={editing} admin={admin} employees={employees} followups={followups} onClose={()=>setEditing(null)} onSaved={()=>setVersion(v=>v+1)}/>}
  </main>;
}

export function ConversionReport({period,from,to,employee='',admin=false}) {
  const [data,setData]=useState(null),[error,setError]=useState('');
  useEffect(()=>{
    let active=true;setData(null);setError('');
    const load=()=>pipelineApi.report({period,from,to,employee}).then(v=>{if(active){setData(v);setError('')}}).catch(e=>{if(active)setError(e.message)});
    load();const timer=setInterval(()=>{if(!document.hidden)load()},30000);
    return()=>{active=false;clearInterval(timer)};
  },[period,from,to,employee]);
  return <section className="pl-report">
    <div className="pl-section-head"><div><h2>Conversion report</h2><p>Lead activity in the selected period</p></div>{data&&<span className="pl-report-rate"><FiTrendingUp/>{data.conversionRate}% conversion</span>}</div>
    {error?<div className="pl-error">{error}</div>:!data?<div className="pl-history-empty"><span className="pl-spinner"/>Loading conversion data…</div>:<>
      <p className="pl-report-period">{followupLabel(data.from)} — {followupLabel(data.to)} · {data.distinctLeads} distinct leads</p>
      <div className="pl-metrics">{columns.map(s=><div key={s}><StatusPill value={s}/><strong>{data[s]??0}</strong></div>)}<div><small>Follow-ups due</small><strong>{data.followupsDue??0}</strong></div><div><small>Follow-ups completed</small><strong>{data.followupsCompleted??0}</strong></div></div>
      {admin&&data.employees?.length>0&&<div className="pl-table-wrap pl-report-table"><table className="pl-table"><thead><tr><th>Telecaller</th>{columns.map(s=><th key={s}>{s}</th>)}<th>Follow-ups due</th><th>Completed</th><th>Conversion</th></tr></thead><tbody>{data.employees.map(e=><tr key={e.username}><td>{e.name}</td>{columns.map(s=><td key={s}>{e[s]??0}</td>)}<td>{e.followupsDue??0}</td><td>{e.followupsCompleted??0}</td><td>{e.conversionRate}%</td></tr>)}</tbody></table></div>}
      <p className="pl-report-footnote">Unique leads are counted per stage or outcome. Conversion = clients ÷ distinct leads with recorded activity. Older undated stages may be absent.</p>
    </>}
  </section>;
}
