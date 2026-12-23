import React,{useEffect,useState} from 'react';
import {periodRange} from './period';
const today=()=>new Date(Date.now()+330*60000).toISOString().slice(0,10);
const label=s=>s?s.toLowerCase().replaceAll('_',' ').replace(/^./,c=>c.toUpperCase()):'Not synced';
const colors={PRESENT:'#147a49',ABSENT:'#b42328',HALF_DAY:'#a65c00',CASUAL_LEAVE:'#6948be',MEDICAL_LEAVE:'#087aa4',SICK_LEAVE:'#007f87',HALF_DAY_LEAVE:'#a36709',IN_PROGRESS:'#2563eb',CHECKOUT_MISSING:'#b45309',SHORT_HOURS:'#b45309',WEEKLY_OFF:'#747b87',NOT_MARKED:'#777',FUTURE:'#999'};
const hours=n=>Math.floor((n||0)/3600000)+'h '+Math.floor(((n||0)%3600000)/60000)+'m';
const stamp=t=>t?new Date(t).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'}):'Not recorded';
export default function AttendancePanel({call,executive,day,setDay}){
 const [period,setPeriod]=useState('Month'),[data,setData]=useState(null),[error,setError]=useState(''),[selected,setSelected]=useState(day),[reload,setReload]=useState(0);
 const range=periodRange(day,period==='Today'?'Day':period);
 useEffect(()=>{setSelected(day)},[day]);
 useEffect(()=>{if(!executive||!range)return;let alive=true,timer;const load=async()=>{try{const r=await call('/attendance/'+encodeURIComponent(executive)+'?from='+range.from+'&to='+range.to);if(alive){setData(r);setError('')}}catch(e){if(alive)setError(e.message)}finally{if(alive)timer=setTimeout(load,30000)}};setData(null);setError('');void load();return()=>{alive=false;clearTimeout(timer)}},[call,executive,range?.from,range?.to,reload]);
 const rows=data?.days||[],counts=rows.reduce((a,r)=>(a[r.status]=(a[r.status]||0)+1,a),{}),item=rows.find(r=>r.date===selected),total=rows.reduce((a,r)=>a+r.workedMs,0);
 const months={};for(const r of rows)(months[r.date.slice(0,7)]??=[]).push(r);
 return <section className="ft-card"><div className="ft-card-head"><div><h2>Attendance calendar</h2><p>09:30 AM – 06:30 PM IST · Full day: 9h · Half day: 4h 30m</p></div><button className="ft-outline" type="button" onClick={()=>setReload(x=>x+1)}>Refresh</button></div>
 <div className="ft-controls"><label>Reporting period<select value={period} onChange={e=>{setPeriod(e.target.value);if(e.target.value==='Today')setDay(today())}}>{['Today','Day','Week','Month','Year'].map(p=><option key={p} value={p}>{p==='Day'?'Date-wise':p}</option>)}</select></label><label>Calendar date<input type="date" value={day} onChange={e=>{if(e.target.value){setDay(e.target.value);if(period==='Today')setPeriod('Day')}}}/></label></div>
 {!executive?<p className="ft-muted">Select a marketing executive.</p>:error?<p className="ft-error" role="alert">{error}</p>:!data?<p>Loading calendar…</p>:<>
 <div className="ft-metrics ft-dashboard-metrics">{[['Present',counts.PRESENT||0],['Half day',counts.HALF_DAY||0],['Absent',counts.ABSENT||0],['Recorded hours',hours(total)]].map(([l,v])=><div className="ft-card" key={l}><span>{l}</span><strong>{v}</strong></div>)}</div>
 <div className="ft-att-months">{Object.entries(months).map(([month,days])=><div className="ft-att-month" key={month}><h3>{new Date(month+'-01T00:00:00Z').toLocaleDateString('en-IN',{month:'long',year:'numeric',timeZone:'UTC'})}</h3><div className="ft-att-grid">{['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(d=><span className="ft-att-weekday" key={d}>{d}</span>)}{Array.from({length:(new Date(days[0].date+'T00:00:00Z').getUTCDay()+6)%7},(_,i)=><span key={'blank'+i}/>)}{days.map(r=><button type="button" title={r.date+' · '+label(r.status)} aria-pressed={selected===r.date} key={r.date} onClick={()=>setSelected(r.date)} style={{color:colors[r.status]||'#555',background:(colors[r.status]||'#777')+'15',outline:selected===r.date?'2px solid #7b1113':'none'}}><b>{r.date.slice(-2)}</b><small>{label(r.status)}</small></button>)}</div></div>)}</div>
 <div className="ft-att-legend">{Object.entries(counts).map(([s,n])=><span key={s} style={{color:colors[s]||'#555'}}><i style={{background:colors[s]||'#555'}}/>{label(s)}: {n}</span>)}</div>
 {item&&<div className="ft-att-detail"><h3>{item.date} · {label(item.status)}</h3><p>Check-in: {stamp(item.firstIn)} · Check-out: {stamp(item.lastOut)}</p><p>Recorded hours: <b>{hours(item.workedMs)}</b>{item.status==='IN_PROGRESS'&&' · Live elapsed (provisional): '+hours(item.liveMs)}{item.late?' · Checked in after 09:30':''}</p>{item.approvedLeave?.length>0&&<p>Approved: {item.approvedLeave.join(', ')}</p>}</div>}</>}
 </section>;
}
