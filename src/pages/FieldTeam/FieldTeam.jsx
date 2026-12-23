import AttendancePanel from './AttendancePanel';
import SchoolRequests from './SchoolRequests';
import React, { useEffect, useRef, useState } from 'react';
import './FieldTeam.css';
import FieldLiveMap from './FieldLiveMap';
import FieldLeavePanel from './FieldLeavePanel';
import {periodRange} from './period';

const configuredBase=(import.meta.env.VITE_API_BASE||'https://stood-rental-vigorous.ngrok-free.dev/api').trim().replace(/\/+$/,'');
const BASE=/\/api$/i.test(configuredBase)?configuredBase:configuredBase+'/api';
const enc=encodeURIComponent;
const today=()=>new Date(Date.now()+330*60000).toISOString().slice(0,10);
async function call(path,method='GET',body){
  const token=localStorage.getItem('token');
  if(!token)throw Error('Please sign in again');
  const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),path.startsWith('/plans/')&&method==='POST'?110000:25000);
  try{
    const r=await fetch(BASE+'/field-team'+path,{method,headers:{'Content-Type':'application/json','ngrok-skip-browser-warning':'true',Authorization:`Bearer ${token}`},body:body===undefined?undefined:JSON.stringify(body),signal:controller.signal});
    const data=await r.json().catch(()=>null);
    if(!r.ok)throw Error(data?.message||data?.error||(r.status===404?'Field API not deployed at '+BASE:r.status===401?'Session expired. Sign in again.':`HTTP ${r.status}`));
    if(!data||typeof data!=='object')throw Error('Invalid API response. Check backend address and deployment.');
    return data;
  }catch(e){if(e.name==='AbortError')throw Error('Server response timed out. Refresh before retrying.');throw e;}
  finally{clearTimeout(timer);}
}
const stamp=v=>v?new Date(v).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'}):'—';
const role=x=>x.role==='MARKETING_EXECUTIVE';
const fmt=v=>typeof v==='number'&&Number.isFinite(v)?v.toFixed(2)+' km':'Not synced';
const duration=v=>typeof v==="number"&&Number.isFinite(v)&&v>=0?Math.floor(v/3600000)+"h "+Math.floor(v/60000)%60+"m "+Math.floor(v/1000)%60+"s":"Not recorded";
const ids=record=>Object.entries(record||{}).filter(([,v])=>v&&typeof v==='object'&&typeof v.__fieldAsset==='string');
const labels={'attendance-in':'Attendance check-in','attendance-out':'Attendance check-out','history':'School visit history','visit-in':'School check-in','visit-out':'School check-out','visit-feedback':'Marketing executive discussion updates (mobile)'};
const brief={
  'attendance-in':['at','dayIn','startKm','meterFormat','accuracy','lat','lng'],
  'attendance-out':['at','dayIn','startKm','endKm','meterFormat','kmGps','kmMeter','totalDistanceKm','gpsGapCount','distanceBreakdown'],
  'history':['schoolName','date','inAt','outAt','durationMs','status','travelKm','atSchoolKm','updateStatus','updateMissingAtCheckout','remarks','feedback','inLat','inLng','outLat','outLng'],
  'visit-in':['schoolId','at','accuracy','lat','lng'],
  'visit-out':['schoolId','at','how','durationMs','travelKm','atSchoolKm','updateStatus','updateMissingAtCheckout','remarks','feedback','lat','lng'],
  'visit-feedback':['schoolId','visitId','updateStatus','met','designation','notes','remarks','level','strength','products','followUp','feedback']
};
class MapGuard extends React.Component{
 constructor(props){super(props);this.state={failed:false,revision:0};}
 static getDerivedStateFromError(){return {failed:true};}
 render(){return this.state.failed?<section className="ft-card"><h2>Live map unavailable</h2><p className="ft-error">The map could not start. Other field controls remain available.</p><button type="button" onClick={()=>this.setState(s=>({failed:false,revision:s.revision+1}))}>Retry map</button></section>:<FieldLiveMap key={this.state.revision} {...this.props}/>;}
}
function PeriodReport({executive,day,period}){
 const [data,setData]=useState(null),[error,setError]=useState('');
 const range=periodRange(day,period);
 useEffect(()=>{if(!executive||!range)return;let live=true;setData(null);setError('');
   const load=()=>call('/period/'+enc(executive)+'?from='+enc(range.from)+'&to='+enc(range.to)).then(x=>{if(live){setData(x);setError('');}}).catch(e=>{if(live)setError(e.message);});
   void load();const t=setInterval(load,30000);return()=>{live=false;clearInterval(t);};
 },[executive,day,period]);
 return <section className="ft-card"><h2>{period} travel & visits · {range?.from}{range?.to!==range?.from?' to '+range?.to:''}</h2>{error&&<p className="ft-error">{error}</p>}{!data?<p className="ft-muted">Loading period report…</p>:<>
 <div className="ft-metrics">{[['Recorded GPS total',fmt(data.distanceKm)],['Completed visits',data.completedVisits],['Work shifts',data.shifts.length],['Shifts with distance',data.shiftsWithDistance]].map(([label,value])=><div key={label} className="ft-card"><span>{label}</span><strong>{value}</strong></div>)}</div>
 <div className="ft-scroll"><table><thead><tr><th>Work date / attendance in</th><th>Attendance out</th><th>Recorded GPS km</th><th>GPS gaps</th><th>Status</th></tr></thead><tbody>{data.shifts.map(x=><tr key={x.dayIn}><td>{stamp(x.dayIn)}</td><td>{stamp(x.dayOut)}</td><td>{fmt(x.totalDistanceKm)}</td><td>{x.gpsGapCount??'—'}</td><td>{x.final?'Completed':'Open / not closed'}</td></tr>)}{!data.shifts.length&&<tr><td colSpan="5">No recorded shifts in this period</td></tr>}</tbody></table></div>
 <h3>School visits</h3><div className="ft-scroll"><table><thead><tr><th>Date</th><th>School</th><th>Check-in / out</th><th>Time at school</th><th>Travel to school</th><th>Update</th></tr></thead><tbody>{data.visits.map(x=><tr key={x.id}><td>{x.date}</td><td>{x.schoolName||x.schoolId}</td><td>{stamp(x.inAt)}<small>{x.outAt?stamp(x.outAt):'Checkout not recorded'}</small></td><td>{duration(x.durationMs)}</td><td>{fmt(x.travelKm)}</td><td>{x.updateStatus||'Not recorded'}</td></tr>)}{!data.visits.length&&<tr><td colSpan="6">No saved visit records</td></tr>}</tbody></table></div><p className="ft-muted">Totals sum recorded shifts once. Missing GPS periods and unrecorded visits are not estimated.</p>
 </>}</section>;
}
function TelecallerAudit({day,period,actor,openLead}){
 const [rows,setRows]=useState([]),[page,setPage]=useState(0),[error,setError]=useState(''),[loading,setLoading]=useState(true);
 const range=periodRange(day,period);
 useEffect(()=>setPage(0),[day,period,actor]);
 useEffect(()=>{if(!range)return;let active=true;setLoading(true);setRows([]);setError('');
   call('/telecaller-activity?from='+enc(range.from)+'&to='+enc(range.to)+'&actor='+enc(actor)+'&page='+page).then(x=>{if(active)setRows(x);}).catch(e=>{if(active)setError(e.message);}).finally(()=>{if(active)setLoading(false);});
   return()=>{active=false;};
 },[day,period,actor,page]);
 return <section className="ft-card"><h2>Recorded telecaller updates</h2><p className="ft-muted">{range?.from} — {range?.to} · Current-role audit only. Legacy UP values with unknown authors remain in lead details.</p>{error&&<p className="ft-error">{error}</p>}<div className="ft-scroll"><table><thead><tr><th>Time / telecaller</th><th>School / lead</th><th>Field / action</th><th>Previous</th><th>New update</th><th>Details</th></tr></thead><tbody>{rows.map((x,i)=>{const a=x.activityHistory||{};return <tr key={(a.id||x.leadId)+'-'+i}><td>{stamp(a.createdAt)}<small>{a.updatedBy}</small></td><td>{x.school||x.name}<small>{x.district} · {x.leadId}</small></td><td>{a.field||a.action||a.type}</td><td className="ft-wrap">{a.previousValue||'—'}</td><td className="ft-wrap">{a.newValue||a.description||'—'}</td><td><button type="button" className="ft-outline" onClick={()=>openLead(x.leadId)}>View lead</button></td></tr>;})}{!rows.length&&<tr><td colSpan="6">{loading?'Loading audit…':'No recorded matching updates'}</td></tr>}</tbody></table></div><div className="ft-controls ft-paging"><button type="button" className="ft-outline" disabled={page===0||loading} onClick={()=>setPage(p=>p-1)}>Previous</button><span>Page {page+1}</span><button type="button" className="ft-outline" disabled={rows.length<100||loading} onClick={()=>setPage(p=>p+1)}>Next</button></div></section>;
}
function field(v,k){if(v===undefined||v===null||v==='')return '—';if(['at','inAt','outAt','dayIn'].includes(k))return stamp(v);if(k==='durationMs')return duration(v);if(typeof v==='boolean')return v?'Yes':'No';if(typeof v==='object')return JSON.stringify(v,null,2);return String(v);}

const tcFields=['noNumber','notExistNumber','notAnswering','totalNumberOfAnswering','afternoonCallFollowup','conveyForHeadOffice','tcNextRefollowupDate'];
const planningFields=['alreadySoftwareUsers','shareProfile','meNextVisitDate','fiftyPercentSubscription','newSchoolFound','demoScheduling','acceptedSubscription','rejected','schoolClosed','numberOfNoNeed','cmoVisitWithMarketingExecutive','nextAcademyYearFollowup','icInstalled','appointmentSecured','directVisit'];
const basicFields=['leadId','school','name','mobile','phoneNumber','additionalMobiles','email','schoolAddress','schoolCurrentLocation','district','area','category','campaign','status','assignedTo','assignedDate','source','lastContact','slNo','uploadBatch','createdAt','updatedAt'];
const pretty=k=>({tcNextRefollowupDate:'Telecaller next follow-up',meNextVisitDate:'Marketing executive next visit',schoolCurrentLocation:'School location (CRM)',schoolAddress:'School address',up1:'UP1',up2:'UP2',up3:'UP3',up4:'UP4',up5:'UP5',disc:'Discussion',desig:'Designation',met:'Person met',inAt:'Check-in time',outAt:'Check-out time',at:'Recorded time',createdAt:'Created time',updatedAt:'Updated time',updateStatus:'Update status',travelKm:'Travel distance (km)',durationMs:'Visit duration',demo:'Demo completed',adm:'Admission interest'}[k]||String(k).replace(/([a-z0-9])([A-Z])/g,'$1 $2').replace(/^./,c=>c.toUpperCase()));
function leadValue(v,k){
  if(v===null||v===undefined||v==='')return '—';
  if(['createdAt','updatedAt','at','inAt','outAt','dayIn'].includes(k)){
    const d=new Date(v);if(!Number.isNaN(d.getTime()))return stamp(v);
  }
  if(k==='durationMs'&&typeof v==='number')return duration(v);
  if(typeof v==='boolean')return v?'Yes':'No';
  if(v&&typeof v==='object'&&v.__fieldAsset)return 'Proof photo synced — see visit report';
  if(Array.isArray(v)&&v.every(x=>typeof x!=='object'))return v.join(', ')||'—';
  return typeof v==='object'?JSON.stringify(v,null,2):String(v);
}
function LeadAddressCell({lead:l}){
  const area=[l.area,l.city||l.district].map(v=>String(v||'').trim()).filter((v,i,a)=>v&&a.findIndex(x=>x.toLowerCase()===v.toLowerCase())===i).join(', ');
  return <div className="ft-wrap">
    {l.address?<><div>{l.address}</div>{l.addressSource&&<small>{l.addressSource}</small>}</>:<><div>Full address not recorded</div>{area&&<small>Area / district only: {area}</small>}</>}
    <small>{l.locationStatus==='RESOLVED'&&Number.isFinite(l.lat)&&Number.isFinite(l.lng)?'Resolved: '+l.lat.toFixed(6)+', '+l.lng.toFixed(6):'Location not verified'}</small>
  </div>;
}
function LeadFields({data={},keys=Object.keys(data)}){
  return <dl className="ft-lead-fields">{keys.map(k=><React.Fragment key={k}><dt>{pretty(k)}</dt><dd>{leadValue(data[k],k)}</dd></React.Fragment>)}</dl>;
}
function ActivityList({items=[]}){
  return items.length?<div className="ft-scroll"><table><thead><tr><th>Updated by / time</th><th>Action / field</th><th>Previous value</th><th>New value / details</th></tr></thead><tbody>{items.map((a,i)=><tr key={i}><td><b>{a.updatedBy||'Not recorded'}</b><small>{a.createdAt?stamp(a.createdAt):'Time not recorded'}</small><small>{a.source||'Source not recorded'}</small></td><td>{a.action||a.type||'Update'}<small>{a.field||'—'}</small></td><td className="ft-wrap">{a.previousValue||'—'}</td><td className="ft-wrap">{a.newValue||a.description||'—'}{a.newValue&&a.description&&<small>{a.description}</small>}</td></tr>)}</tbody></table></div>:<p className="ft-muted">No matching audit records.</p>;
}
function LeadDetailDialog({selection,day,onClose}){
  const [tab,setTab]=useState(selection.tab||'lead'),[data,setData]=useState(null),[error,setError]=useState(''),[loading,setLoading]=useState(true),[reload,setReload]=useState(0);
  const seq=useRef(0);
  useEffect(()=>{
    let cancelled=false,inFlight=false;
    const load=async()=>{if(cancelled||inFlight)return;inFlight=true;const n=++seq.current;
      try{const result=await call('/lead-detail?leadId='+enc(selection.id)+'&executive='+enc(selection.executive||'')+'&day='+enc(day));
        if(!cancelled&&n===seq.current){setData(result);setError('');}
      }catch(e){if(!cancelled&&n===seq.current){setError(e.message);setData(null);}}
      finally{inFlight=false;if(!cancelled)setLoading(false);}
    };
    void load();const timer=setInterval(load,30000);
    return()=>{cancelled=true;seq.current++;clearInterval(timer);};
  },[selection.id,selection.executive,day,reload]);
  useEffect(()=>{const key=e=>{if(e.key==='Escape')onClose();};document.addEventListener('keydown',key);return()=>document.removeEventListener('keydown',key);},[onClose]);
  const lead=data?.lead||{},summary=data?.summary||{};
  const filteredAudit=(data?.telecallerActivity||[]).filter(a=>!selection.actor||a.updatedBy===selection.actor);
  const filteredOther=(data?.otherActivity||[]).filter(a=>!selection.actor||a.updatedBy===selection.actor);
  const remaining=Object.keys(lead).filter(k=>![...basicFields,...tcFields,...planningFields,'notes','excelData','updates','callHistory','up1','up2','up3','up4','up5'].includes(k));
  return <div className="ft-overlay ft-lead-overlay" role="dialog" aria-modal="true" aria-label="School lead details"><div className="ft-lead-dialog">
    <header className="ft-lead-title"><div><small>CRM / LEAD CONTEXT</small><h2>{summary.name||selection.id}</h2><span className="ft-muted">{selection.id}{summary.city?' · '+summary.city:''}</span></div><div className="ft-controls"><button type="button" className="ft-outline" onClick={()=>{setLoading(true);setReload(v=>v+1);}}>Refresh details</button><button type="button" onClick={onClose}>Close</button></div></header>
    <nav className="ft-lead-tabs" aria-label="Lead detail sections">{[['lead','Full lead details'],['crm','Telecaller / CRM updates'],['field','Marketing executive updates']].map(([key,label])=><button type="button" key={key} className={tab===key?'':'ft-outline'} aria-pressed={tab===key} onClick={()=>setTab(key)}>{label}</button>)}</nav>
    {error&&<p role="alert" className="ft-error">{error}</p>}
    {loading&&!data&&<p className="ft-muted">Loading live CRM data…</p>}
    {data?.snapshotOnly&&<p className="ft-muted">Saved assignment details only — the CRM lead is no longer available.</p>}
    {data&&tab==='lead'&&<>
      <h3>School & contact information</h3><LeadAddressCell lead={summary}/><LeadFields data={{...lead,schoolAddress:summary.address||lead.schoolAddress}} keys={basicFields}/>
      {lead.callHistory&&<details className="ft-detail"><summary>Saved call totals</summary><LeadFields data={lead.callHistory}/></details>}
      <details className="ft-detail"><summary>All original Excel columns ({Object.keys(lead.excelData||{}).length})</summary>{lead.excelData&&Object.keys(lead.excelData).length?<LeadFields data={lead.excelData}/>:<p className="ft-muted">No Excel snapshot stored.</p>}</details>
      {remaining.length>0&&<details className="ft-detail"><summary>Other lead fields</summary><LeadFields data={lead} keys={remaining}/></details>}
    </>}
    {data&&tab==='crm'&&<>
      <h3>Telecalling fields in CRM</h3><LeadFields data={lead} keys={tcFields}/>
      <h3>Saved UP history (all dates)</h3><p className="ft-muted">Current UP columns from notes, Excel and legacy fields. These values alone do not identify their author.</p>
      {(data.crmUpdates||[]).length?<div className="ft-scroll"><table><thead><tr><th>Update</th><th>Saved text</th></tr></thead><tbody>{data.crmUpdates.map(u=><tr key={u.field}><td><b>{u.field}</b></td><td className="ft-wrap">{u.text}</td></tr>)}</tbody></table></div>:<p className="ft-muted">No saved UP values.</p>}
      <details className="ft-detail"><summary>Other saved notes and update list</summary><LeadFields data={lead} keys={['notes','updates']}/></details>
      <h3>Telecaller activity history {selection.actor?'· '+selection.actor:''}</h3><p className="ft-muted">Recorded actor, timestamp and changed fields. Roles are resolved from the current account directory; historical roles may differ.</p><ActivityList items={filteredAudit}/>
      <details className="ft-detail"><summary>Admin / other / unknown-actor activity ({filteredOther.length})</summary><ActivityList items={filteredOther}/></details>
    </>}
    {data&&tab==='field'&&<>
      <h3>Mobile visit updates · {day} (IST)</h3><p className="ft-muted">{selection.executive?'Executive: '+selection.executive:'All executives assigned this lead on the selected date'}. Only synced field records with matching school IDs are shown.</p>
      {!(data.fieldUpdates||[]).length&&<p className="ft-muted">No matching school assignment for this date.</p>}
      {(data.fieldUpdates||[]).map(team=><section className="ft-field-team" key={team.executive}><h4>{team.executive}<small>Assigned telecaller: {team.telecaller||'—'}</small></h4>{!team.records.length&&<p className="ft-muted">Assigned; no synced visit records yet.</p>}{team.records.map(({kind,data:r},i)=><details className="ft-detail" key={i} open={kind==='visit-feedback'}><summary>{labels[kind]||kind} · {r.at||r.inAt?stamp(r.at||r.inAt):r.updateStatus||'Details'}</summary><LeadFields data={r}/></details>)}</section>)}
      <details className="ft-detail"><summary>CRM marketing / visit planning columns (not mobile submissions)</summary><LeadFields data={lead} keys={planningFields}/></details>
    </>}
    <footer className="ft-muted">Read-only live CRM context. Existing lead updates, assignment records and mobile feedback are never overwritten.</footer>
  </div></div>;
}
function LeadSummaryCell({lead}){
  return <><b>{lead.name||'Unnamed school'}</b><small>{lead.leadId} · {lead.city||'District not recorded'}</small>{lead.category&&<small>{lead.category}</small>}</>;
}
function LeadContactCell({lead}){
  return <><b>{lead.contact||'—'}</b><small>{[lead.phone,...(Array.isArray(lead.extra)?lead.extra:[])].filter(Boolean).join(' / ')||'Phone not recorded'}</small>{lead.email&&<small>{lead.email}</small>}</>;
}
function LeadUpdateCell({lead}){
  return <><b>{lead.status||'Status not recorded'}</b>{lead.latestUp&&<small className="ft-up-preview">{lead.latestUpKey}: {lead.latestUp}</small>}{lead.tcNextRefollowupDate&&<small>TC follow-up: {lead.tcNextRefollowupDate}</small>}{lead.meNextVisitDate&&<small>ME next visit: {lead.meNextVisitDate}</small>}</>;
}

export default function FieldTeam({admin=false}){
  const [directory,setDirectory]=useState({people:[],links:[],assignmentHistory:[]});
  const [reassignEditor,setReassignEditor]=useState(null),[reassignBusy,setReassignBusy]=useState(false),[reassignError,setReassignError]=useState('');
  const reassignLock=useRef(false);
  const [executive,setExecutive]=useState(''),[telecaller,setTelecaller]=useState(''),[day,setDay]=useState(today());
  const [overview,setOverview]=useState([]);
  const [section,setSection]=useState('field'),[period,setPeriod]=useState('Day'),[pane,setPane]=useState('overview');
  const [resolution,setResolution]=useState({});
  const [addressEditor,setAddressEditor]=useState(null),[addressBusy,setAddressBusy]=useState(false),[addressError,setAddressError]=useState('');const addressLock=useRef(false);const activeScope=useRef('');activeScope.current=executive+'|'+day;
  const [report,setReport]=useState(null),[leads,setLeads]=useState([]),[search,setSearch]=useState(''),[picked,setPicked]=useState([]);
  const [error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false),[photo,setPhoto]=useState(null);
  const reportSeq=useRef(0),directorySeq=useRef(0),photoSeq=useRef(0),leadSeq=useRef(0),overviewSeq=useRef(0);
  const [districts,setDistricts]=useState([]),[district,setDistrict]=useState('');
  const [actor,setActor]=useState(''),[appliedActor,setAppliedActor]=useState(''),[leadPanel,setLeadPanel]=useState(null);
  const [leadPage,setLeadPage]=useState(0),[leadBusy,setLeadBusy]=useState(false),[leadError,setLeadError]=useState(''),[searched,setSearched]=useState(false);
  const [appliedSearch,setAppliedSearch]=useState(''),[appliedDistrict,setAppliedDistrict]=useState('');
  const [overviewError,setOverviewError]=useState(''),[directoryError,setDirectoryError]=useState(''),[reportError,setReportError]=useState('');
  const [diagnostic,setDiagnostic]=useState(null),[checking,setChecking]=useState(false),[refreshing,setRefreshing]=useState(false),[resolvingBatch,setResolvingBatch]=useState(false);const geoBatchLock=useRef(false);
  const reportFlight=useRef(null),actionLock=useRef(false);
  const people=Array.isArray(directory.people)?directory.people:[], execs=people.filter(role), callers=people.filter(x=>['TELECALLER','TELE_CALLER'].includes(x.role));
  const linked=directory.links?.find(x=>x._id===executive);
  const teamConflict=(ex,tc,links=directory.links||[])=>{
    const currentCaller=links.find(x=>x._id===ex)?.telecaller||'';
    const currentExecutive=links.find(x=>x.telecaller===tc)?._id||'';
    return {currentCaller,currentExecutive,conflict:!!((currentCaller&&currentCaller!==tc)||(currentExecutive&&currentExecutive!==ex))};
  };
  const selectedConflict=teamConflict(executive,telecaller);
  const reassignment=reassignEditor?teamConflict(reassignEditor.executive,reassignEditor.telecaller,reassignEditor.links):null;
  const employeeLabel=username=>people.find(p=>p.username===username)?.name||username||'Unassigned';
  const openReassignment=(ex,tc)=>{
    setReassignEditor({executive:ex,telecaller:tc,reason:'',links:[...(directory.links||[])]});
    setReassignError('');
  };

  const fieldView=!admin||section==='field';
  const getDirectory=async()=>{const seq=++directorySeq.current;try{const d=await call('/directory');if(seq!==directorySeq.current)return;if(!Array.isArray(d?.people)||!Array.isArray(d?.links))throw Error('Invalid field directory. Check backend version.');setDirectory(d);setDirectoryError('');setExecutive(x=>d.people.some(y=>y.username===x&&role(y))?x:(d.people.find(role)?.username||''));}catch(e){if(seq===directorySeq.current)setDirectoryError(e.message);}};
  const loadReport=async(e=executive,d=day,force=false)=>{
    if(!e)return;const scope=e+'|'+d;if(!force&&reportFlight.current?.scope===scope)return;
    const seq=++reportSeq.current;reportFlight.current={scope,seq};
    try{const x=await call(`/report/${enc(e)}/${enc(d)}`);if(seq===reportSeq.current&&activeScope.current===scope){
      if(!Array.isArray(x?.schools)||!x?.records||x.executive!==e||x.date!==d)throw Error('Invalid field report. Check the deployed backend version.');
      setReport(x);setReportError('');
    }}catch(err){if(seq===reportSeq.current&&activeScope.current===scope)setReportError(err.message);}
    finally{if(reportFlight.current?.seq===seq)reportFlight.current=null;}
  };
  const loadLeads=async(q=search,dist=district,page=0,by=actor)=>{
    const seq=++leadSeq.current;setLeadBusy(true);setLeadError('');setSearched(false);setLeads([]);
    setAppliedSearch(q.trim());setAppliedDistrict(dist);setAppliedActor(by);setLeadPage(page);
    try{const rows=await call('/leads?search='+enc(q.trim())+'&district='+enc(dist)+'&page='+page+'&actor='+enc(by));
      if(seq===leadSeq.current){if(!Array.isArray(rows))throw Error('Invalid lead response');setLeads(rows);setSearched(true);}
    }catch(e){if(seq===leadSeq.current)setLeadError(e.message);}
    finally{if(seq===leadSeq.current)setLeadBusy(false);}
  };
  const loadDistricts=async()=>{try{const d=await call('/lead-districts');setDistricts(Array.isArray(d)?d:[]);}catch(e){setLeadError(e.message);}};
  const loadOverview=async(d=day)=>{const seq=++overviewSeq.current;try{const rows=await call('/overview/'+enc(d));if(seq===overviewSeq.current){if(!Array.isArray(rows))throw Error('Invalid executive overview response');setOverview(rows);setOverviewError('');}}catch(e){if(seq===overviewSeq.current)setOverviewError(e.message);}};

  useEffect(()=>{void getDirectory();const t=setInterval(getDirectory,30000);return()=>{clearInterval(t);directorySeq.current++;};},[]);
  useEffect(()=>{setReport(null);setReportError('');setResolution({});setPicked([]);setPhoto(null);setLeadPanel(null);setAddressEditor(null);setAddressError('');photoSeq.current++;reportSeq.current++;reportFlight.current=null;setError('');},[executive,day]);
  useEffect(()=>{if(!fieldView||pane==='leaves'||!executive)return;void loadReport(executive,day);const t=setInterval(()=>loadReport(executive,day),day===today()?15000:30000);return()=>{clearInterval(t);};},[executive,day,fieldView,pane]);
  useEffect(()=>{if((!admin&&pane==='schools')||(admin&&section==='crm')){if(!admin)void loadDistricts();void loadLeads(search,district,0,actor);}return()=>{leadSeq.current++;};},[admin,section,pane]);
  useEffect(()=>{if(!admin||!fieldView||pane!=='overview')return;setOverview([]);setOverviewError('');void loadOverview(day);const t=setInterval(()=>loadOverview(day),30000);return()=>{overviewSeq.current++;clearInterval(t);};},[admin,day,section,pane]);
  const action=async(fn)=>{if(actionLock.current)return;actionLock.current=true;setBusy(true);setError('');setNotice('');try{await fn();}catch(e){setError(e.message);}finally{actionLock.current=false;setBusy(false);}};
  const link=()=>{
    if(!executive||!telecaller)return;
    if(selectedConflict.conflict){openReassignment(executive,telecaller);return;}
    return action(async()=>{const result=await call(`/links/${enc(executive)}`,'PUT',{telecaller});if(result.saved!==true)throw Error('Assignment not confirmed. Refresh before retrying.');setNotice('Team assignment saved');await getDirectory();await loadOverview();await loadReport();});
  };
  const saveReassignment=async event=>{
    event.preventDefault();
    if(!admin||!reassignEditor||!reassignment?.conflict||reassignLock.current)return;
    if(!reassignEditor.reason.trim()){setReassignError('Enter a reason for the reassignment.');return;}
    const {executive:ex,telecaller:tc,reason}=reassignEditor;
    reassignLock.current=true;setReassignBusy(true);setReassignError('');setError('');setNotice('');
    try{
      const result=await call(`/links/${enc(ex)}/reassign`,'PUT',{telecaller:tc,reason:reason.trim(),expectedTelecaller:reassignment.currentCaller,expectedExecutive:reassignment.currentExecutive});
      if(result.saved!==true)throw Error('Reassignment not confirmed. Refresh before retrying.');
      setReassignEditor(null);setExecutive(ex);setTelecaller(tc);
      setNotice('Team reassigned successfully. '+employeeLabel(tc)+' is now linked to '+employeeLabel(ex)+'. Previous tasks and work records are unchanged.');
      await getDirectory();await loadOverview();if(activeScope.current===ex+'|'+day)await loadReport(ex,day,true);
    }catch(e){setReassignError(e.message);}
    finally{reassignLock.current=false;setReassignBusy(false);}
  };
  const assign=()=>action(async()=>{if(!executive||!picked.length)throw Error('Select an executive and at least one lead');if(picked.length>10)throw Error('Select up to 10 schools per assignment so addresses can be checked.');const x=await call(`/plans/${enc(executive)}/${enc(day)}`,'POST',{leadIds:picked});if(x.saved!==true)throw Error('Assignment save not confirmed');setNotice(x.unresolved>0?`Daily plan saved; ${x.unresolved} school location(s) still need resolution before visit check-in.`:'School addresses resolved and daily plan saved');setPicked([]);await loadReport(executive,day,true);});
  const resolveSchool=async (leadId,batch=false)=>{
    if(!batch&&geoBatchLock.current)return null;
    const ex=executive,d=day,scope=ex+'|'+d;
    setResolution(x=>({...x,[leadId]:{busy:true}}));
    try{
      const result=await call(`/plans/${enc(ex)}/${enc(d)}/resolve-location`,'POST',{leadId});
      if(activeScope.current!==scope)return null;
      setReport(r=>r&&r.executive===ex&&r.date===d?{...r,schools:r.schools.map(s=>s.leadId===leadId?{...s,...result.school}:s)}:r);
      const confirmed=result.resolved===true||(result.school?.locationStatus==='RESOLVED'&&result.resolved!==false);
      setResolution(x=>({...x,[leadId]:{message:confirmed?'Location saved. Refresh the mobile school list.':result.message||'Address still needs resolution.',ok:confirmed}}));
      if(!batch)await loadReport(ex,d,true);
      return {...result,resolved:confirmed};
    }catch(e){if(activeScope.current===scope)setResolution(x=>({...x,[leadId]:{message:e.message,ok:false}}));return {resolved:false,retryBlocked:true,message:e.message};}
  };
  const editAddress=school=>{
    if(addressLock.current)return;
    setAddressEditor({leadId:school.leadId,name:school.name,address:school.address||'',executive,day});setAddressError('');
  };
  const saveAddress=async event=>{
    event.preventDefault();
    if(addressLock.current||!addressEditor)return;
    const {executive:ex,day:d,leadId,address}=addressEditor,scope=ex+'|'+d;
    if(activeScope.current!==scope)return;
    if(address.trim().length<12||address.trim().length>500){setAddressError('Enter a full school street address, locality, city and PIN code.');return;}
    addressLock.current=true;setAddressBusy(true);setAddressError('');
    try{
      const result=await call(`/plans/${enc(ex)}/${enc(d)}/edit-address`,'POST',{leadId,address:address.trim()});
      if(activeScope.current!==scope)return;
      if(result.saved!==true||!result.school)throw Error('Address save was not confirmed. Refresh before retrying.');
      const confirmed=result.resolved===true;
      const notice=result.addressNotice?' '+result.addressNotice:'';
      setResolution(x=>({...x,[leadId]:{ok:confirmed,message:(confirmed?'Address & new coordinates saved. Refresh the executive app.':'Address saved; location still pending. '+(result.message||'Retry resolution.'))+notice}}));
      setAddressEditor(null);
      setReport(r=>r&&r.executive===ex&&r.date===d?{...r,schools:r.schools.map(x=>x.leadId===leadId?{...x,...result.school}:x)}:r);
      await loadReport(ex,d,true);
      if(!admin)void loadLeads(appliedSearch,appliedDistrict,leadPage,appliedActor);
    }catch(e){if(activeScope.current===scope)setAddressError(e.message);}
    finally{addressLock.current=false;setAddressBusy(false);}
  };
  const showPhoto=async(id,label)=>{const seq=++photoSeq.current;try{const a=await call(`/photo/${enc(executive)}/${enc(id)}`);if(seq===photoSeq.current)setPhoto({src:'data:image/jpeg;base64,'+a.base64,label});}catch(e){if(seq===photoSeq.current)setError(e.message);}};
  const schools=report?.schools||[],records=report?.records||{};
  const timings=Array.isArray(report?.visitTimings)?report.visitTimings:(records.history||[]).map(v=>({...v,id:v.vid,durationMs:Number.isFinite(v.inAt)&&v.inAt>0&&Number.isFinite(v.outAt)&&v.outAt>=v.inAt?v.outAt-v.inAt:null}));
  const visitLine=id=>timings.filter(v=>v.schoolId===id);
  const selectedName=execs.find(x=>x.username===executive)?.name||executive;
  const schoolNames=Object.fromEntries(schools.map(x=>[x.id,x.name]));
  const status=(id)=>{const histories=records.history||[];const completed=(records['visit-out']||[]).some(v=>v.schoolId===id)||histories.some(v=>v.schoolId===id&&['completed','auto'].includes(v.status));const active=(records['visit-in']||[]).some(v=>v.schoolId===id)||histories.some(v=>v.schoolId===id);const saved=(records['visit-feedback']||[]).some(v=>v.schoolId===id&&v.updateStatus==='SAVED')||histories.some(v=>v.schoolId===id&&v.updateStatus==='SAVED');return completed?(saved?'Completed · Update saved':'Completed · Update pending'):active?'In progress':'Pending';};
  const refreshPage=async()=>{if(refreshing)return;setRefreshing(true);setNotice('Refreshing field data…');try{await Promise.allSettled([getDirectory(),fieldView&&pane!=='leaves'?loadReport(executive,day,true):Promise.resolve(),admin&&fieldView&&pane==='overview'?loadOverview():Promise.resolve(),((!admin&&pane==='schools')||(admin&&section==='crm'))?loadLeads(appliedSearch,appliedDistrict,leadPage,appliedActor):Promise.resolve()]);setNotice('Refresh finished. Any failed requests are shown below.');}finally{setRefreshing(false);}};
  const checkGeocoding=async()=>{
    const status=await call('/status');
    if(status.module!=='field-team'||status.ready!==true)throw Error('Unexpected backend response');
    if(Number(status.version)<12)throw Error('Deploy Field Team backend v12 before using the new Geocoding checks.');
    const geo=await call('/geocoding-status');
    const message='Field API v'+status.version+' reachable. '+geo.message;
    setDiagnostic({ok:geo.ok===true,message,code:geo.code});
    return geo;
  };
  const testBackend=async()=>{if(checking)return;setChecking(true);setDiagnostic(null);try{await checkGeocoding();}catch(e){setDiagnostic({ok:false,message:e.message});}finally{setChecking(false);}};
  const mayCorrectSchool=s=>admin||!s.assignedBy||s.assignedBy===linked?.telecaller;
  const unresolvedSchools=schools.filter(s=>mayCorrectSchool(s)&&s.locationStatus!=='RESOLVED'&&day>=today()&&status(s.id)==='Pending');
  const resolvePending=async()=>{
    if(geoBatchLock.current||addressBusy||checking||!unresolvedSchools.length||Object.values(resolution).some(x=>x.busy))return;
    geoBatchLock.current=true;setResolvingBatch(true);setNotice('');setError('');
    const ex=executive,d=day,scope=ex+'|'+d;
    let count=0,attempted=0;
    try{
      const geo=await checkGeocoding();
      if(!geo.ok){setNotice('Address resolution paused. Ask Super Admin to correct the server Geocoding configuration, then retry.');return;}
      for(const school of unresolvedSchools.slice(0,10)){
        if(activeScope.current!==scope)break;
        const x=await resolveSchool(school.leadId,true);if(!x)break;
        attempted++;if(x.resolved)count++;
        if(x.retryBlocked){setDiagnostic({ok:false,message:x.message||'Geocoding unavailable; check backend configuration.'});break;}
      }
      if(activeScope.current===scope){await loadReport(ex,d,true);setNotice(count+' of '+attempted+' addresses resolved. Review any remaining address or configuration errors and retry. A maximum of 10 are processed at a time.');}
    }catch(e){if(activeScope.current===scope)setDiagnostic({ok:false,message:e.message});}
    finally{geoBatchLock.current=false;setResolvingBatch(false);}
  };
  const openRecords=(username,p='reports')=>{setSection('field');setExecutive(username);setPane(p);window.scrollTo({top:0,behavior:'smooth'});};
  return <main className="ft-page">
    <header className="ft-header"><div><h1>{admin?'Marketing Executive Management':'My Marketing Executive'}</h1><span>Track field work, school visits and leave requests.</span></div><div className="ft-controls"><button type="button" disabled={checking} className="ft-outline" onClick={testBackend}>{checking?'Checking…':'Check backend / Geocoding'}</button><button type="button" disabled={refreshing} onClick={refreshPage}>{refreshing?'Refreshing…':'Refresh'}</button></div></header>
    {diagnostic&&<div role="status" className={diagnostic.ok?'ft-notice':'ft-error'}>{diagnostic.message}{!diagnostic.ok&&<div style={{marginTop:6}}>Keep the Android and website map keys unchanged. The backend needs its own Geocoding API key. <a href="https://console.cloud.google.com/apis/credentials" target="_blank" rel="noreferrer">Google Cloud credentials</a> · <a href="https://developers.google.com/maps/api-security-best-practices" target="_blank" rel="noreferrer">Key restrictions help</a></div>}</div>}
    {[error,directoryError,fieldView&&pane!=='leaves'?reportError:'',fieldView&&pane==='overview'?overviewError:''].filter(Boolean).map((message,i)=><div key={i} role="alert" className="ft-error">{message}</div>)}{notice&&<div role="status" className="ft-notice">{notice}</div>}
    {admin&&<nav className="ft-main-tabs" aria-label="Field team sections"><button type="button" className={section==='field'?'':'ft-outline'} onClick={()=>setSection('field')}>Marketing Executives</button><button type="button" className={section==='crm'?'':'ft-outline'} onClick={()=>setSection('crm')}>Telecaller Updates</button></nav>}
    {fieldView&&<nav className="ft-workspace-tabs" aria-label="Executive workspace">{[['overview','Overview & live map'],['schools','Schools & assignments'],['reports','Reports & updates'],['attendance','Attendance calendar'],['leaves','Leave requests'],['schoolRequests','New school submissions']].map(([key,label])=><button type="button" key={key} aria-pressed={pane===key} className={pane===key?'ft-tab-active':'ft-outline'} onClick={()=>setPane(key)}>{label}</button>)}</nav>}
    {fieldView&&pane!=='leaves'&&<section className="ft-card ft-team-controls"><h2>{admin?'Select field executive':'Assigned executive'}</h2><div className="ft-controls">
      <label>Marketing Executive<select value={executive} onChange={e=>setExecutive(e.target.value)}><option value="">Select executive</option>{execs.map(x=><option key={x.username} value={x.username}>{x.name} ({x.username})</option>)}</select></label>
      {admin&&pane==='schools'&&<><label>Telecaller<select value={telecaller} onChange={e=>setTelecaller(e.target.value)}><option value="">Select telecaller</option>{callers.map(x=><option key={x.username} value={x.username}>{x.name} ({x.username})</option>)}</select></label><button type="button" disabled={busy||!executive||!telecaller} onClick={link}>{selectedConflict.conflict?'Reassign team':'Assign team'}</button></>}
      <label>Work date (IST)<input type="date" value={day} onChange={e=>e.target.value&&setDay(e.target.value)}/></label>
    </div><p className="ft-muted">{executive?(linked?'Linked telecaller: '+employeeLabel(linked.telecaller)+' ('+linked.telecaller+')':'No telecaller linked'):'No executive selected'}</p>
    {admin&&pane==='schools'&&<>
      <div className="ft-scroll"><table><thead><tr><th>Telecaller</th><th>Marketing Executive</th><th>Last changed</th><th>Action</th></tr></thead><tbody>
        {directory.links.map(x=><tr key={x._id}><td><b>{employeeLabel(x.telecaller)}</b><small>{x.telecaller}</small></td><td><b>{employeeLabel(x._id)}</b><small>{x._id}</small></td><td>{stamp(x.updatedAt)}<small>{x.assignedBy||'—'}</small></td><td><div className="ft-reassign-actions"><button type="button" onClick={()=>openReassignment(x._id,x.telecaller)} disabled={busy||reassignBusy}>Reassign</button><button type="button" className="ft-outline" onClick={()=>openRecords(x._id)}>View records</button></div></td></tr>)}
        {!directory.links.length&&<tr><td colSpan="4" className="ft-muted">No active teams. Select both employees to assign a team.</td></tr>}
      </tbody></table></div>
      {!!directory.assignmentHistory?.length&&<details className="ft-detail ft-reassign-history"><summary>Team assignment history</summary><div className="ft-scroll"><table><thead><tr><th>Date & time (IST)</th><th>Executive</th><th>Previous telecaller</th><th>New telecaller</th><th>Changed by / reason</th></tr></thead><tbody>{directory.assignmentHistory.map((h,i)=><tr key={i}><td>{stamp(h.at)}</td><td>{employeeLabel(h.executive)}<small>{h.executive}</small></td><td>{employeeLabel(h.fromTelecaller)}</td><td>{employeeLabel(h.toTelecaller)}</td><td>{h.changedBy}<small>{h.reason}</small></td></tr>)}</tbody></table></div></details>}
    </>}</section>}
    {fieldView&&pane==='overview'&&executive&&<>
       <div className="ft-metrics ft-dashboard-metrics">{[['Assigned schools',report?.assigned],['Completed visits',report?.completed],['Pending schools',report?.pending],['Discussion updates',report?.updates]].map(([label,value])=><div className="ft-card" key={label}><span>{label}</span><strong>{value??'—'}</strong></div>)}</div>
       <MapGuard key={executive+'|'+day} executive={executive} day={day} call={call} name={selectedName} visits={records.history||[]}/>
    </>}
    {fieldView&&pane==='attendance'&&<AttendancePanel call={call} executive={executive} day={day} setDay={setDay}/>}
    {fieldView&&pane==='schoolRequests'&&<SchoolRequests call={call} executive={executive} day={day} setDay={setDay}/>}
    {fieldView&&pane==='leaves'&&<FieldLeavePanel key={admin?'all':'linked'} call={call} admin={admin} execs={execs} executive={executive} day={day} setDay={setDay}/>}
    {fieldView&&pane==='overview'&&admin&&<section className="ft-card"><h2>All Marketing Executives · {day}</h2><div className="ft-scroll"><table><thead><tr><th>Executive</th><th>Telecaller</th><th>Attendance In / Out</th><th>Assigned</th><th>Completed</th><th>Updates</th><th>Missing updates</th><th>GPS km</th><th>Details</th></tr></thead><tbody>{overview.map(x=><tr key={x.username}><td>{x.name}</td><td>{x.telecaller||'Unassigned'}</td><td>{x.attendanceIn} / {x.attendanceOut}</td><td>{x.assigned}</td><td>{x.completed}</td><td>{x.updates}</td><td>{x.missingUpdates??"—"}</td><td>{fmt(x.distanceKm)}</td><td><button type="button" className="ft-outline" onClick={()=>openRecords(x.username,'overview')}>View map</button></td></tr>)}{!overview.length&&<tr><td colSpan="9">No executive overview loaded</td></tr>}</tbody></table></div></section>}
    {((admin&&section==='crm')||(fieldView&&pane==='reports'))&&<section className="ft-card ft-period-controls"><div className="ft-controls">{admin&&section==='crm'&&<label>Anchor date (IST)<input type="date" value={day} onChange={e=>e.target.value&&setDay(e.target.value)}/></label>}{admin&&section==='crm'&&<label>Telecaller<select value={actor} onChange={e=>{setActor(e.target.value);void loadLeads(search,district,0,e.target.value);}}><option value="">All telecallers</option>{callers.map(c=><option key={c.username} value={c.username}>{c.name} ({c.username})</option>)}</select></label>}<label>Reporting period<select value={period} onChange={e=>{setPeriod(e.target.value);if(e.target.value==='Today')setDay(today())}}>{['Today','Day','Week','Month','Year'].map(x=><option key={x} value={x}>{x==='Day'?'Date-wise':x}</option>)}</select></label><p className="ft-muted">Week: Monday–Sunday · month and year use calendar dates.</p></div></section>}
    {admin&&section==='crm'&&<TelecallerAudit day={day} period={period} actor={actor} openLead={id=>setLeadPanel({id,executive:'',tab:'crm',actor})}/>}
    {((!admin&&pane==='schools')||(admin&&section==='crm'))&&<section className="ft-card"><h2>{admin?'Telecaller lead updates · CRM':'Assign schools from Leads'}</h2>
      <p className="ft-muted">{admin?'Browse school leads across the CRM. Filter by recorded telecaller actor to find their updates. Full UP history and mobile visit submissions are kept separate.':'Search your authorized school leads. Full CRM details and existing updates are available before assigning. Already assigned schools are retained.'}</p>
      <div className="ft-controls">
        {admin?<><label>District<input value={district} onChange={e=>setDistrict(e.target.value)} placeholder="All districts"/></label></>:<label>District<select value={district} onChange={e=>{setDistrict(e.target.value);void loadLeads(search,e.target.value,0);}}><option value="">All assigned districts</option>{districts.map(d=><option key={d} value={d}>{d}</option>)}</select></label>}
        <label>Search leads<input value={search} onChange={e=>setSearch(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')loadLeads();}} placeholder="School name / Lead ID / phone"/></label>
        <button type="button" disabled={leadBusy} onClick={()=>loadLeads()}>Search</button><button type="button" className="ft-outline" disabled={leadBusy} onClick={()=>{setSearch('');setDistrict('');setActor('');void loadLeads('','',0,'');}}>Clear</button>
        {!admin&&<button type="button" disabled={busy||!executive||!picked.length||day<today()||!report||report.executive!==executive||report.date!==day} onClick={assign}>Assign {picked.length} selected</button>}
      </div>
      <div className="ft-scroll ft-leads"><table><thead><tr>{!admin&&<th>Select</th>}<th>School / lead</th><th>Contact</th><th>Address / pin</th><th>CRM status / latest UP</th><th>Details</th></tr></thead><tbody>
        {leads.map(l=>{const already=schools.some(s=>s.leadId===l.leadId);return <tr key={l.leadId}>
          {!admin&&<td><input type="checkbox" aria-label={'Select '+l.name} disabled={already||!report} checked={already||picked.includes(l.leadId)} onChange={e=>setPicked(p=>e.target.checked?[...new Set([...p,l.leadId])]:p.filter(v=>v!==l.leadId))}/>{already&&<small>Assigned</small>}</td>}
          <td><LeadSummaryCell lead={l}/></td><td><LeadContactCell lead={l}/></td><td><LeadAddressCell lead={l}/></td><td><LeadUpdateCell lead={l}/></td>
          <td><button type="button" className="ft-outline" disabled={!admin&&!executive} onClick={()=>setLeadPanel({id:l.leadId,executive:admin?'':executive,tab:admin?'crm':'lead',actor:admin?appliedActor:''})}>View details</button></td>
        </tr>;})}
        {!leads.length&&<tr><td colSpan={admin?5:6}>{leadBusy?'Loading school leads…':leadError?'Search failed. Try again.':searched?'No matching school leads. Check filters or clear search.':'Search for a school.'}</td></tr>}
      </tbody></table></div>
      {leadError&&<p role="alert" className="ft-error">{leadError}</p>}{!admin&&!districts.length&&<p className="ft-muted">No assigned districts found. Ask Super Admin to check district access.</p>}
      <div className="ft-controls ft-paging"><small>{leads.length} results · Page {leadPage+1}{!admin&&picked.length?' · '+picked.length+' selected':''}</small><button type="button" className="ft-outline" disabled={leadBusy||leadPage===0} onClick={()=>loadLeads(appliedSearch,appliedDistrict,leadPage-1,appliedActor)}>Previous</button><button type="button" className="ft-outline" disabled={leadBusy||leads.length<150} onClick={()=>loadLeads(appliedSearch,appliedDistrict,leadPage+1,appliedActor)}>Next</button></div>
    </section>}
    {fieldView&&pane==='reports'&&executive&&<PeriodReport executive={executive} day={day} period={period}/>}
    {fieldView&&pane==='schools'&&executive&&report&&<><section className="ft-card"><h2>Executive work profile</h2><div className="ft-profile">{Object.entries(report.profile||{}).map(([k,v])=><div key={k}><small>{k}</small><b>{v||'—'}</b></div>)}</div></section><section className="ft-metrics">{[['Assigned schools',report.assigned],['Visited schools',report.visited],['Completed assigned',report.completed],['Pending assigned',report.pending],['School updates',report.updates],['GPS distance',fmt(report.distanceKm)]].map(([l,v])=><div className="ft-card" key={l}><span>{l}</span><strong>{v??'—'}</strong></div>)}</section>
    <section className="ft-card"><h2>Assigned school list · {day}</h2>{unresolvedSchools.length>0&&<div className="ft-location-help"><div><b>{unresolvedSchools.length} school location{unresolvedSchools.length===1?"":"s"} pending</b><p className="ft-muted">Check the Geocoding connection first. Resolve up to 10 pending addresses without editing the lead or guessing a location.</p></div><div className="ft-controls"><button type="button" className="ft-outline" disabled={checking||resolvingBatch} onClick={testBackend}>{checking?"Checking…":"Test Geocoding"}</button><button type="button" disabled={resolvingBatch||checking||addressBusy||Object.values(resolution).some(x=>x.busy)} onClick={resolvePending}>{resolvingBatch?"Resolving…":"Resolve pending locations"}</button></div></div>}<p className="ft-muted">Edit an unvisited assigned school's address and resolve its GPS coordinates. The CRM master is updated only with district permission. Historical visits are retained.</p><div className="ft-scroll"><table><thead><tr><th>School / lead</th><th>Contact</th><th>CRM address</th><th>Latest CRM update</th><th>Visit status</th><th>Details</th></tr></thead><tbody>{schools.map(s=>{const l=s.currentLead||s;return <tr key={s.id}><td><LeadSummaryCell lead={l}/>{!s.currentLead&&<small>Assignment snapshot only</small>}{s.assignedBy&&<small>Assigned by: {s.assignedBy}</small>}{!mayCorrectSchool(s)&&<small>Prior team assignment · contact Super Admin for address edits</small>}</td><td><LeadContactCell lead={l}/></td><td><LeadAddressCell lead={s}/><small className={s.locationStatus==='RESOLVED'?'ft-live':'ft-muted'}>{s.locationStatus==='RESOLVED'?'Resolved · '+(s.locationAccuracy||'address match'):'Location needs resolution'}</small>{mayCorrectSchool(s)&&day>=today()&&status(s.id)==='Pending'&&<button type="button" className="ft-outline" disabled={resolvingBatch||addressBusy||resolution[s.leadId]?.busy} onClick={()=>editAddress(s)}>Edit address</button>}{mayCorrectSchool(s)&&s.locationStatus!=='RESOLVED'&&day>=today()&&status(s.id)==='Pending'&&<button type="button" className="ft-outline" disabled={resolvingBatch||addressBusy||resolution[s.leadId]?.busy} onClick={()=>resolveSchool(s.leadId)}>{resolution[s.leadId]?.busy?'Resolving…':'Resolve address'}</button>}{s.locationError&&!resolution[s.leadId]?.message&&<small className="ft-row-error">{s.locationError}</small>}{resolution[s.leadId]?.message&&<small role="status" className={resolution[s.leadId].ok?'ft-live':'ft-row-error'}>{resolution[s.leadId].message}</small>}</td><td><LeadUpdateCell lead={l}/></td><td>{status(s.id)}{visitLine(s.id).map(v=><small key={v.id||v.vid}>Time at school: {duration(v.durationMs)}<br/>{stamp(v.inAt)} → {v.outAt?stamp(v.outAt):'Checkout pending'}</small>)}</td><td><button type="button" className="ft-outline" onClick={()=>setLeadPanel({id:s.leadId,executive,tab:'field',actor:''})}>Lead & visit details</button></td></tr>;})}{!schools.length&&<tr><td colSpan="6">No assignments for this date</td></tr>}</tbody></table></div></section>
    </>}
    {fieldView&&pane==='reports'&&executive&&report&&<>
    <section className="ft-card"><h2>School-wise visit performance · {day}</h2>
      {report.missingUpdates>0&&<p role="alert" style={{color:'#b91c1c',fontWeight:700}}>{report.missingUpdates} school visit update(s) not completed. Auto checkout recorded; discussion pending.</p>}
      <div className="ft-scroll"><table><thead><tr><th>School</th><th>Check-in</th><th>Check-out</th><th>Time spent</th><th>Travel to school</th><th>Movement at school</th><th>Update</th></tr></thead><tbody>
      {timings.map(v=><tr key={v.id||v.vid}><td>{v.schoolName||schoolNames[v.schoolId]||v.schoolId}</td><td>{stamp(v.inAt)}</td><td>{v.outAt?stamp(v.outAt)+(v.status==='auto'?' (Auto)':' (Manual)'):'Checkout not recorded'}</td><td>{duration(v.durationMs)}</td><td>{fmt(v.travelKm)}</td><td>{fmt(v.atSchoolKm)}</td><td>{v.updateStatus==='SAVED'?'Saved':v.updateMissingAtCheckout?'Missing update':v.outAt?'Not recorded':'Pending'}{v.feedback?.notes&&<small>{v.feedback.notes}</small>}</td></tr>)}
      {!timings.length&&<tr><td colSpan="7">No synced school visit history for this date</td></tr>}
      </tbody></table></div>
      {(records['attendance-out']||[]).map((r,i)=><details className="ft-detail" key={r.id||i}><summary>Final travel breakdown · {stamp(r.at)}</summary><p>GPS total: {fmt(typeof r.totalDistanceKm==='number'?r.totalDistanceKm:r.kmGps!=null?Number(r.kmGps):null)} · Meter: {fmt(r.kmMeter!=null?Number(r.kmMeter):null)}</p>{(Array.isArray(r.distanceBreakdown)?r.distanceBreakdown:[]).map((line,j)=><div key={j} style={{padding:'5px 0'}}>{line.label}: <b>{fmt(line.km)}</b>{typeof line.durationMs==='number'?' · '+duration(line.durationMs):''}</div>)}{!!r.gpsGapCount&&<p className="ft-muted">GPS gaps: {r.gpsGapCount}. Missing travel is not estimated.</p>}</details>)}
      </section>
    <section className="ft-card ft-section-title"><h2>Marketing executive work records · {day}</h2><p className="ft-muted">Attendance, visit proof, check-in / check-out and mobile discussion updates. Separate from CRM telecalling history.</p></section>
    {Object.entries(labels).map(([kind,title])=><section className="ft-card" key={kind}><h2>{title} <span className="ft-count">{(records[kind]||[]).length}</span></h2>{(records[kind]||[]).length? (records[kind]||[]).map((r,i)=><details key={r.vid||r.visitId||r.id||i} className="ft-detail"><summary>{r.schoolName||schoolNames[r.schoolId]||schoolNames[r.firstSchoolId]||r.schoolId||title} · {r.at||r.inAt?stamp(r.at||r.inAt):r.updateStatus||'Details'}</summary><dl>{brief[kind].filter(k=>r[k]!==undefined).map(k=><React.Fragment key={k}><dt>{k}</dt><dd>{field(r[k],k)}</dd></React.Fragment>)}</dl>{kind==='visit-feedback'&&<details><summary>All submitted update fields</summary><pre>{JSON.stringify(r,null,2)}</pre></details>}<div className="ft-controls">{ids(r).map(([k,v])=><button type="button" className="ft-outline" key={k} onClick={()=>showPhoto(v.__fieldAsset,k)}>View {k}</button>)}</div></details>):<p className="ft-muted">No synced records for this date.</p>}</section>)}
    </>}
    {fieldView&&pane!=='leaves'&&executive&&!report&&!reportError&&<p className="ft-muted">Loading work records…</p>}
    {admin&&reassignEditor&&<div className="ft-overlay" role="dialog" aria-modal="true" aria-labelledby="ft-reassign-title"><div className="ft-reassign-dialog">
      <div className="ft-reassign-header"><div><h2 id="ft-reassign-title">Reassign field team</h2><p>Change the active Telecaller–Marketing Executive link.</p></div><button type="button" className="ft-outline" aria-label="Close reassignment" disabled={reassignBusy} onClick={()=>setReassignEditor(null)}>×</button></div>
      <form onSubmit={saveReassignment}>
        <div className="ft-reassign-fields"><label>Telecaller<select required value={reassignEditor.telecaller} disabled={reassignBusy} onChange={e=>{setReassignEditor(x=>({...x,telecaller:e.target.value}));setReassignError('');}}><option value="">Select telecaller</option>{callers.map(x=><option key={x.username} value={x.username}>{x.name} ({x.username})</option>)}</select></label>
        <label>Marketing Executive<select required value={reassignEditor.executive} disabled={reassignBusy} onChange={e=>{setReassignEditor(x=>({...x,executive:e.target.value}));setReassignError('');}}><option value="">Select executive</option>{execs.map(x=><option key={x.username} value={x.username}>{x.name} ({x.username})</option>)}</select></label></div>
        <div className="ft-reassign-preview">
          <h3>Assignment after saving</h3>
          <div className="ft-reassign-pair"><div><small>Telecaller</small><b>{employeeLabel(reassignEditor.telecaller)}</b></div><span aria-hidden="true">→</span><div><small>Marketing Executive</small><b>{employeeLabel(reassignEditor.executive)}</b></div></div>
          {reassignment?.conflict?<ul>{reassignment.currentCaller&&reassignment.currentCaller!==reassignEditor.telecaller&&<li>{employeeLabel(reassignment.currentCaller)} will no longer be linked to {employeeLabel(reassignEditor.executive)}.</li>}{reassignment.currentExecutive&&reassignment.currentExecutive!==reassignEditor.executive&&<li>{employeeLabel(reassignment.currentExecutive)} will become unassigned.</li>}</ul>:<p className="ft-muted">Select a different linked employee to change an existing team. Use Assign team for a completely new pair.</p>}
          <p className="ft-muted">Existing school visits, pending and completed tasks, and payment collection reports stay with their original employees. Only new assignments use the new team.</p>
        </div>
        <label>Reason for reassignment *<textarea autoFocus required maxLength={500} rows={3} placeholder="Enter the reason for this team change" value={reassignEditor.reason} disabled={reassignBusy} onChange={e=>setReassignEditor(x=>({...x,reason:e.target.value}))}/></label>
        {reassignError&&<p role="alert" className="ft-error">{reassignError} <button type="button" className="ft-outline" disabled={reassignBusy} onClick={async()=>{setReassignEditor(null);await getDirectory();}}>Close & refresh</button></p>}
        <div className="ft-controls ft-reassign-footer"><button type="button" className="ft-outline" disabled={reassignBusy} onClick={()=>setReassignEditor(null)}>Cancel</button><button type="submit" disabled={reassignBusy||!reassignment?.conflict||!reassignEditor.executive||!reassignEditor.telecaller||!reassignEditor.reason.trim()}>{reassignBusy?'Saving…':'Confirm reassignment'}</button></div>
      </form>
    </div></div>}
    {addressEditor&&<div className="ft-overlay" role="dialog" aria-modal="true" aria-label="Edit assigned school address"><div className="ft-address-dialog">
      <h2>Edit school address</h2><b>{addressEditor.name}</b>
      <form onSubmit={saveAddress}>
        <label htmlFor="field-school-address">Full postal address</label>
        <textarea id="field-school-address" autoFocus rows={5} required maxLength={500} value={addressEditor.address} disabled={addressBusy} onChange={e=>setAddressEditor(x=>({...x,address:e.target.value}))}/>
        <p className="ft-muted">Include door number, street, locality, city, state and PIN. This updates the assigned destination. CRM master changes require district permission. If lookup fails, the corrected address remains saved but check-in is unavailable until resolved.</p>
        {addressError&&<p role="alert" className="ft-error">{addressError}</p>}
        <div className="ft-controls"><button type="button" className="ft-outline" disabled={addressBusy} onClick={()=>setAddressEditor(null)}>Cancel</button><button type="submit" disabled={addressBusy}>{addressBusy?'Saving & resolving…':'Save & resolve location'}</button></div>
      </form>
    </div></div>}
    {leadPanel&&<LeadDetailDialog key={leadPanel.id+"|"+leadPanel.executive+"|"+day} selection={leadPanel} day={day} onClose={()=>setLeadPanel(null)}/>}
    {photo&&<div className="ft-overlay" role="dialog" aria-modal="true" aria-label="Proof photo"><div><button type="button" onClick={()=>{photoSeq.current++;setPhoto(null);}}>Close</button><p>{photo.label}</p><img src={photo.src} alt={photo.label}/></div></div>}
    <footer className="ft-muted">Live map updates every 8 seconds while open; reports refresh separately. Offline records appear after sync.</footer>
  </main>;
}
