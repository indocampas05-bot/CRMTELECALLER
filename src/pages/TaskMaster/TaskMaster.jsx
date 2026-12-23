import React,{useCallback,useEffect,useRef,useState} from 'react';
import {FiClipboard,FiRefreshCw,FiPlus,FiSearch,FiCalendar,FiClock,FiCheckCircle,FiAlertCircle,FiX,FiChevronLeft,FiChevronRight} from 'react-icons/fi';
import './TaskMaster.css';

const configured=(import.meta.env.VITE_API_BASE||'https://stood-rental-vigorous.ngrok-free.dev/api').trim().replace(/\/+$/,'');
const BASE=(/\/api$/i.test(configured)?configured:configured+'/api')+'/task-master';
const labels={VISIT:'School visit',FOLLOW_UP:'Re-follow-up',PAYMENT_COLLECTION:'Payment collection',PENDING:'Pending',IN_PROGRESS:'In progress',COMPLETED:'Completed',OVERDUE:'Overdue',CANCELLED:'Cancelled'};
const states=['PENDING','IN_PROGRESS','OVERDUE','COMPLETED','CANCELLED'];
const types=['VISIT','FOLLOW_UP','PAYMENT_COLLECTION'];
const today=()=>new Date(Date.now()+330*60000).toISOString().slice(0,10);
const prettyDate=d=>d?new Date(d+'T00:00:00+05:30').toLocaleDateString('en-IN',{day:'2-digit',month:'short',year:'numeric',timeZone:'Asia/Kolkata'}):'—';
const stamp=v=>v?new Date(v).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'}):'—';
const rupees=n=>Number(n||0).toLocaleString('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:2});
const blank=()=>({executive:'',leadId:'',type:'VISIT',scheduledDate:today(),scheduledTime:'',notes:'',paymentId:'',expectedAmount:''});
async function api(path='',method='GET',body){
 const token=localStorage.getItem('token');if(!token)throw Error('Please sign in again.');
 const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),method==='POST'?110000:25000);
 try{
 const response=await fetch(BASE+path,{method,signal:ctrl.signal,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json','ngrok-skip-browser-warning':'true'},body:body===undefined?undefined:JSON.stringify(body)});
 const data=await response.json().catch(()=>null);
 if(!response.ok)throw Error(data?.message||data?.error||'Task Master API failed (HTTP '+response.status+')');
 if(!data||typeof data!=='object')throw Error('Invalid backend response. Check URL and deployment.');return data;
 }catch(e){if(e.name==='AbortError')throw Error('Server timed out. Refresh before retrying.');throw e;}finally{clearTimeout(timer);}
}
const selectOptions=(items,label,empty='All')=><><option value="">{empty}</option>{items.map(x=><option key={x.username||x} value={x.username||x}>{x.name?x.name+' ('+x.username+')':label[x]||x}</option>)}</>;
function Badge({status}){return <span className={'tm-badge tm-'+String(status).toLowerCase()}>{labels[status]||status}</span>}
export default function TaskMaster({admin=false}){
 const [directory,setDirectory]=useState({people:[],links:[]}),[filters,setFilters]=useState({search:'',telecaller:'',executive:'',type:'',status:'',from:'',to:''});
 const [page,setPage]=useState(0),[data,setData]=useState(null),[error,setError]=useState(''),[directoryError,setDirectoryError]=useState(''),[loading,setLoading]=useState(true);
 const [form,setForm]=useState(null),[schoolSearch,setSchoolSearch]=useState(''),[schools,setSchools]=useState([]),[schoolPage,setSchoolPage]=useState(0),[selected,setSelected]=useState(null),[schoolLoading,setSchoolLoading]=useState(false),[schoolError,setSchoolError]=useState('');
 const [dues,setDues]=useState([]),[dueLoading,setDueLoading]=useState(false),[dueError,setDueError]=useState(''),[saving,setSaving]=useState(false),[message,setMessage]=useState(''),[formError,setFormError]=useState(''),[detail,setDetail]=useState(null),[cancelNote,setCancelNote]=useState(''),[detailError,setDetailError]=useState('');
 const serial=useRef(0);
 const load=useCallback(async(quiet=false)=>{
  const seq=++serial.current;if(!quiet)setLoading(true);
  const params=new URLSearchParams({...Object.fromEntries(Object.entries(filters).filter(([,v])=>v)),page:String(page)});
  try{const result=await api('?'+params);if(!Array.isArray(result.tasks))throw Error('Unexpected task response');if(seq===serial.current){setData(result);setError('');}}
  catch(e){if(seq===serial.current)setError(e.message);}
  finally{if(seq===serial.current)setLoading(false);}
 },[filters,page]);
 useEffect(()=>{setData(null);const timer=setTimeout(()=>load(),200);const poll=setInterval(()=>load(true),20000);return()=>{clearTimeout(timer);clearInterval(poll);serial.current++;};},[load]);
 const refreshDirectory=useCallback(()=>api('/options').then(x=>{setDirectory(x);setDirectoryError('');}).catch(e=>setDirectoryError(e.message)),[]);
 useEffect(()=>{refreshDirectory();const timer=setInterval(refreshDirectory,20000);return()=>clearInterval(timer);},[refreshDirectory]);
 const people=directory.people||[],executives=people.filter(x=>x.role==='MARKETING_EXECUTIVE'),callers=people.filter(x=>['TELECALLER','TELE_CALLER'].includes(x.role));
 const linked=executives.filter(x=>directory.links?.some(l=>l._id===x.username));
 const change=(k,v)=>{setFilters(x=>({...x,[k]:v}));setPage(0);};
 const changeForm=(k,v)=>setForm(x=>({...x,[k]:v}));
 const formOpen=!!form;
 useEffect(()=>{
  if(!formOpen)return;let alive=true;setSchoolLoading(true);setSchoolError('');
  const t=setTimeout(()=>api('/schools?'+new URLSearchParams({search:schoolSearch,page:String(schoolPage)})).then(x=>{if(alive)setSchools(x);}).catch(e=>{if(alive){setSchoolError(e.message);setSchools([]);}}).finally(()=>{if(alive)setSchoolLoading(false);}),250);
  return()=>{alive=false;clearTimeout(t);};
 },[formOpen,schoolSearch,schoolPage]);
 const leadId=form?.leadId,type=form?.type;
 useEffect(()=>{
  setDues([]);setDueError('');setDueLoading(false);
  if(!leadId||type!=='PAYMENT_COLLECTION')return;let alive=true;setDueLoading(true);
  api('/payment-due?leadId='+encodeURIComponent(leadId)).then(x=>{if(alive)setDues(x);}).catch(e=>{if(alive)setDueError(e.message);}).finally(()=>{if(alive)setDueLoading(false);});
  return()=>{alive=false;};
 },[leadId,type]);
 const begin=()=>{setForm({...blank(),executive:linked.length===1?linked[0].username:''});setSelected(null);setSchoolSearch('');setSchoolPage(0);setFormError('');setMessage('');};
 const choose=s=>{setSelected(s);setForm(f=>({...f,leadId:s.leadId,paymentId:'',expectedAmount:''}));};
 const create=async e=>{
  e.preventDefault();if(saving)return;if(!linked.some(x=>x.username===form.executive)){setFormError('Your assigned executive has changed. Choose your current executive and retry.');return;}setSaving(true);setFormError('');
  try{const result=await api('','POST',form);setForm(null);setMessage('Task assigned successfully.'+(result.planUnresolved?' Some schools on this daily plan still need address resolution in Field Team.':''));setFilters({search:'',telecaller:'',executive:'',type:'',status:'',from:'',to:''});setPage(0);await load(true);}
  catch(e){setFormError(e.message);}finally{setSaving(false);}
 };
 const open=t=>{setDetail(t);setCancelNote('');setDetailError('');};
 const cancel=async()=>{
  if(saving||!cancelNote.trim())return;setSaving(true);setDetailError('');
  try{const result=await api('/'+encodeURIComponent(detail.id)+'/status','PUT',{status:'CANCELLED',note:cancelNote,version:detail.version});setDetail(result);setMessage('Task cancelled. Existing school plan retained.');await load(true);}
  catch(e){setDetailError(e.message);}finally{setSaving(false);}
 };
 const counts=data?.counts||{},rows=data?.tasks||[];
 const cards=[['','Total tasks',Object.values(counts).reduce((a,b)=>a+b,0),FiClipboard],['PENDING','Pending',counts.PENDING||0,FiClock],['IN_PROGRESS','In progress',counts.IN_PROGRESS||0,FiRefreshCw],['COMPLETED','Completed',counts.COMPLETED||0,FiCheckCircle],['OVERDUE','Overdue',counts.OVERDUE||0,FiAlertCircle]];
 return <main className="tm-page">
  <header className="tm-head"><div><div className="tm-eyebrow"><FiClipboard/> Field operations</div><h1>Task Master</h1><p>{admin?'Monitor work assigned by telecallers and track marketing executive progress.':'Schedule school visits, follow-ups and pending payment collections for your marketing executive.'}</p></div><div className="tm-actions"><button className="tm-secondary" onClick={()=>{load();refreshDirectory();}} disabled={loading}><FiRefreshCw/> Refresh</button>{!admin&&<button className="tm-primary" onClick={begin}><FiPlus/> Assign task</button>}</div></header>
  {directoryError&&<div className="tm-error">{directoryError}</div>}
  {!admin&&!directoryError&&!linked.length&&<div className="tm-info">No marketing executive linked. Ask Super Admin to link your account in Field Team before assigning a task.</div>}
  {message&&<div className="tm-success">{message}<button aria-label="Dismiss" onClick={()=>setMessage('')}><FiX/></button></div>}
  <div className="tm-metrics">{cards.map(([key,label,value,Icon])=><button key={key} className={'tm-metric '+(filters.status===key?'tm-selected':'')} onClick={()=>change('status',key)}><span className="tm-metric-icon"><Icon/></span><span>{label}<strong>{data?value:'—'}</strong></span></button>)}</div>
  <section className="tm-panel">
   <div className="tm-section-head"><div><h2>Task schedule</h2><p>{data?data.total+' matching tasks':'Filter by school, executive, date and status'}</p></div><button className="tm-link" onClick={()=>{setFilters({search:'',telecaller:'',executive:'',type:'',status:'',from:'',to:''});setPage(0);}}>Clear filters</button></div>
   <div className="tm-filters">
    <label className="tm-search"><span>Search</span><div><FiSearch/><input placeholder="School, lead ID, employee" value={filters.search} onChange={e=>change('search',e.target.value)}/></div></label>
    {admin&&<label>Telecaller<select value={filters.telecaller} onChange={e=>change('telecaller',e.target.value)}>{selectOptions(callers,labels,'All telecallers')}</select></label>}
    <label>Marketing executive<select value={filters.executive} onChange={e=>change('executive',e.target.value)}>{selectOptions(executives,labels,'All executives')}</select></label>
    <label>Task type<select value={filters.type} onChange={e=>change('type',e.target.value)}>{selectOptions(types,labels,'All task types')}</select></label>
    <label>Status<select value={filters.status} onChange={e=>change('status',e.target.value)}>{selectOptions(states,labels,'All statuses')}</select></label>
    <label>From date<input type="date" value={filters.from} onChange={e=>change('from',e.target.value)}/></label><label>To date<input type="date" min={filters.from} value={filters.to} onChange={e=>change('to',e.target.value)}/></label>
   </div>
   {error&&<div className="tm-error">{error} <button className="tm-link" onClick={()=>load()}>Retry</button></div>}
   <div className="tm-table-wrap"><table className="tm-table"><thead><tr><th>School & task</th><th>Schedule (IST)</th>{admin&&<th>Assigned by</th>}<th>Marketing executive</th><th>Collection</th><th>Status</th><th>Details</th></tr></thead><tbody>
    {rows.map(t=><tr key={t.id}><td><strong>{t.school}</strong><small>{t.leadId} · {t.district}</small><span className="tm-type">{labels[t.type]}</span></td><td><strong>{prettyDate(t.scheduledDate)}</strong><small>{t.scheduledTime||'Any time'}</small></td>{admin&&<td>{t.telecallerName}<small>{t.assignedBy}</small></td>}<td>{t.executiveName}<small>{t.executive}</small></td><td>{t.type==='PAYMENT_COLLECTION'?<><strong>{rupees(t.collectedAmount)} / {rupees(t.expectedAmount)}</strong><small>Reported / target</small></>:'—'}</td><td><Badge status={t.effectiveStatus}/></td><td><button className="tm-secondary tm-small" onClick={()=>open(t)}>View task</button></td></tr>)}
    {!rows.length&&<tr><td className="tm-empty" colSpan={admin?7:6}><FiClipboard size={26}/><strong>{loading?'Loading tasks…':error?'Could not load tasks':'No matching tasks'}</strong><span>{!loading&&!error?'New assignments and status updates will appear here.':''}</span></td></tr>}
   </tbody></table></div>
   <div className="tm-paging"><span>Page {page+1} of {Math.max(1,Math.ceil((data?.total||0)/50))}</span><div><button className="tm-secondary tm-small" disabled={page===0||loading} onClick={()=>setPage(p=>p-1)}><FiChevronLeft/> Previous</button><button className="tm-secondary tm-small" disabled={loading||(page+1)*50>=(data?.total||0)} onClick={()=>setPage(p=>p+1)}>Next <FiChevronRight/></button></div></div>
  </section>
  {form&&<div className="tm-overlay" role="presentation"><section className="tm-modal" role="dialog" aria-modal="true" aria-label="Assign task"><div className="tm-modal-head"><div><h2>Assign task</h2><p>Schedule work for your linked marketing executive.</p></div><button className="tm-icon" disabled={saving} onClick={()=>setForm(null)} aria-label="Close"><FiX/></button></div>
   <form onSubmit={create} className="tm-form">
    <label>Marketing executive *<select required value={form.executive} onChange={e=>changeForm('executive',e.target.value)}>{selectOptions(linked,labels,'Select executive')}</select></label>
    <label>Task type *<select required value={form.type} onChange={e=>setForm(f=>({...f,type:e.target.value,paymentId:'',expectedAmount:''}))}>{types.map(t=><option key={t} value={t}>{labels[t]}</option>)}</select></label>
    <div className="tm-full"><label>School *<input placeholder="Search by school name, district or lead ID" value={schoolSearch} onChange={e=>{setSchoolSearch(e.target.value);setSchoolPage(0);}}/></label>
     {selected&&<div className="tm-selected-school"><strong>{selected.name}</strong><small>{selected.leadId} · {selected.city} · {selected.address}</small><button type="button" className="tm-link" onClick={()=>{setSelected(null);setForm(f=>({...f,leadId:'',paymentId:'',expectedAmount:''}));}}>Change</button></div>}
     {schoolError&&<div className="tm-error">{schoolError}</div>}
     {!selected&&<><div className="tm-school-list">{schoolLoading?<p>Searching schools…</p>:schools.length?schools.map(s=><button type="button" key={s.leadId} onClick={()=>choose(s)}><strong>{s.name}</strong><small>{s.leadId} · {s.city} · {s.address||'Address not recorded'}</small></button>):<p>No eligible schools found.</p>}</div><div className="tm-paging"><button type="button" className="tm-secondary tm-small" disabled={schoolPage===0||schoolLoading} onClick={()=>setSchoolPage(p=>p-1)}>Previous</button><span>Page {schoolPage+1}</span><button type="button" className="tm-secondary tm-small" disabled={schools.length<150||schoolLoading} onClick={()=>setSchoolPage(p=>p+1)}>Next</button></div></>}
    </div>
    <label>Scheduled date *<input required type="date" min={today()} value={form.scheduledDate} onChange={e=>changeForm('scheduledDate',e.target.value)}/></label><label>Time (IST)<input type="time" value={form.scheduledTime} onChange={e=>changeForm('scheduledTime',e.target.value)}/></label>
    {form.type==='PAYMENT_COLLECTION'&&<div className="tm-full tm-payment"><h3>Pending payment</h3>{dueLoading?<p>Checking CRM payment records…</p>:dueError?<p className="tm-error">{dueError}</p>:leadId&&!dues.length?<p>No pending payment records for this school.</p>:<><label>Payment record *<select required value={form.paymentId} onChange={e=>{const p=dues.find(x=>x.paymentId===e.target.value);setForm(f=>({...f,paymentId:e.target.value,expectedAmount:p?String(p.balance):''}));}}><option value="">Select pending payment</option>{dues.map(p=><option key={p.paymentId} value={p.paymentId}>{rupees(p.balance)} pending · {p.date||p.paymentId}</option>)}</select></label><label>Amount to collect (₹) *<input required type="number" min="0.01" max={dues.find(x=>x.paymentId===form.paymentId)?.balance} step="0.01" value={form.expectedAmount} onChange={e=>changeForm('expectedAmount',e.target.value)}/></label></>}<small>Collection reports require separate accounting verification; the payment ledger is not changed by a task.</small></div>}
    <label className="tm-full">Instructions / remarks<textarea rows={3} maxLength={2000} value={form.notes} onChange={e=>changeForm('notes',e.target.value)} placeholder="Visit purpose, contact details or collection instructions"/></label>
    {form.executive&&!linked.some(x=>x.username===form.executive)&&<div className="tm-error tm-full">Team assignment has changed. Select your current executive.</div>}{formError&&<div className="tm-error tm-full">{formError}</div>}
    <div className="tm-modal-actions tm-full"><button type="button" className="tm-secondary" disabled={saving} onClick={()=>setForm(null)}>Cancel</button><button type="submit" className="tm-primary" disabled={saving||!form.leadId||!linked.some(x=>x.username===form.executive)||(form.type==='PAYMENT_COLLECTION'&&(!form.paymentId||dueLoading))}>{saving?'Assigning…':'Assign task'}</button></div>
   </form></section></div>}
  {detail&&<div className="tm-overlay" role="presentation"><section className="tm-modal" role="dialog" aria-modal="true" aria-label="Task details"><div className="tm-modal-head"><div><h2>{detail.school}</h2><p>{detail.leadId} · {labels[detail.type]}</p></div><button className="tm-icon" disabled={saving} aria-label="Close" onClick={()=>setDetail(null)}><FiX/></button></div>
   <div className="tm-detail"><Badge status={detail.effectiveStatus}/><dl><div><dt>Scheduled</dt><dd>{prettyDate(detail.scheduledDate)} · {detail.scheduledTime||'Any time'}</dd></div><div><dt>Telecaller</dt><dd>{detail.telecallerName} ({detail.assignedBy})</dd></div><div><dt>Marketing executive</dt><dd>{detail.executiveName} ({detail.executive})</dd></div><div><dt>School address</dt><dd>{detail.address||detail.district||'Not recorded'}</dd></div><div><dt>Contact / phone</dt><dd>{detail.contact||'—'} · {detail.phone||'—'}</dd></div>{detail.type==='PAYMENT_COLLECTION'&&<div><dt>Collection</dt><dd>{rupees(detail.collectedAmount)} reported / {rupees(detail.expectedAmount)} assigned</dd></div>}<div><dt>Instructions</dt><dd>{detail.notes||'No instructions'}</dd></div><div><dt>Latest remarks</dt><dd>{detail.completionNotes||'No updates yet'}</dd></div></dl>
   <h3>Activity history</h3><ol className="tm-history">{[...(detail.history||[])].reverse().map((h,i)=><li key={i}><div><Badge status={h.status}/><small>{stamp(h.at)} · {h.by}</small></div>{h.note&&<p>{h.note}</p>}{detail.type==='PAYMENT_COLLECTION'&&<small>Reported collection: {rupees(h.collectedAmount)}</small>}</li>)}</ol>
   {['PENDING','IN_PROGRESS'].includes(detail.status)&&<div className="tm-cancel"><label>Cancel task (optional)<textarea value={cancelNote} onChange={e=>setCancelNote(e.target.value)} rows={2} maxLength={2000} placeholder="Reason for cancellation"/></label><button className="tm-danger" onClick={cancel} disabled={!cancelNote.trim()||saving}>{saving?'Saving…':'Cancel task'}</button><small>Cancellation does not remove an existing daily school assignment.</small></div>}{detailError&&<p className="tm-error">{detailError}</p>}
   </div></section></div>}
 </main>;
}
