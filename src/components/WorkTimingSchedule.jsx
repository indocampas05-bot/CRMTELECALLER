import React, {useEffect,useState} from 'react';
import {FiClock,FiCoffee} from 'react-icons/fi';
import {workTimingService} from '../services/workTimingService';

const styles={
 card:{background:'#fff',border:'1px solid #e6e8ee',borderRadius:14,padding:18,marginBottom:20,color:'#172235'},
 header:{display:'flex',alignItems:'center',justifyContent:'space-between',flexWrap:'wrap',gap:10},
 grid:{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(135px,1fr))',gap:12,marginTop:14},
 tile:{padding:'11px 12px',background:'#f8f8fa',borderRadius:9,minWidth:0},
 label:{fontSize:12,color:'#606979',marginBottom:4},
 value:{fontWeight:700,fontSize:15},
};
const remaining=ms=>{
 const seconds=Math.max(0,Math.ceil(ms/1000));
 return [Math.floor(seconds/3600),Math.floor(seconds/60)%60,seconds%60].map(v=>String(v).padStart(2,'0')).join(':');
};
export default function WorkTimingSchedule(){
 const [data,setData]=useState(null),[error,setError]=useState(''),[now,setNow]=useState(Date.now());
 useEffect(()=>{
  let alive=true,busy=false,current=null;
  const refresh=async()=>{
   if(busy||!alive)return;busy=true;current=new AbortController();
   try{const response=await workTimingService.mine(current.signal);if(alive){setData({...response,receivedAt:Date.now()});setError('');}}
   catch(e){if(alive)setError(e.message||'Could not load work timing schedule.');}
   finally{busy=false;}
  };
  void refresh();
  const tick=setInterval(()=>setNow(Date.now()),1000),poll=setInterval(refresh,15000);
  const visible=()=>{if(!document.hidden)void refresh();};
  document.addEventListener('visibilitychange',visible);
  return ()=>{alive=false;current?.abort();clearInterval(tick);clearInterval(poll);document.removeEventListener('visibilitychange',visible);};
 },[]);
 if(!data)return <section style={styles.card}><strong><FiClock/> Work schedule</strong><p role="status">{error||'Loading the shared schedule…'}</p></section>;
 const s=data.schedule,serverNow=data.serverNow+Math.max(0,now-data.receivedAt);
 const active=[data.activeBreak,data.nextBreak].find(b=>b&&serverNow>=b.startAt&&serverNow<b.endAt);
 const next=!active&&data.nextBreak?.startAt>serverNow?data.nextBreak:null;
 const rows=[
  ['Shift',s.shiftStart+' – '+s.shiftEnd],['Working hours',s.workingHours+' h'],['Grace time',s.graceTime+' min'],
  ['Lunch',s.enableLunch?s.lunchStart+' – '+s.lunchEnd:'Disabled'],
  ['Morning tea',s.enableTeaBreak?s.morningTeaStart+' – '+s.morningTeaEnd:'Disabled'],
  ['Evening tea',s.enableTeaBreak?s.eveningTeaStart+' – '+s.eveningTeaEnd:'Disabled']
 ];
 return <section style={styles.card} aria-label="Shared telecaller work schedule">
  <div style={styles.header}><div><h3 style={{fontSize:17,margin:'0 0 5px',color:'#7b1113'}}><FiClock/> {s.shiftName}</h3><span style={{fontSize:12,color:'#606979'}}>Work schedule · IST · {data.configured?'Configured by admin':'Original defaults — not yet published'}</span></div>
    {active?<div style={{background:'#fff1dd',color:'#85520b',padding:'9px 12px',borderRadius:9,fontWeight:700}}><FiCoffee/> {active.label} break {s.showBreakTimer?' · '+remaining(active.endAt-serverNow):' · Active'}</div>
      :next?<div style={{background:'#eef5ff',color:'#245086',padding:'9px 12px',borderRadius:9}}>Next: {next.label} · {next.start}</div>:null}
  </div>
  {error&&<p role="status" style={{color:'#a51e27',fontSize:13}}>Last saved schedule shown; refresh failed: {error}</p>}
  <div style={styles.grid}>{rows.map(([label,value])=><div key={label} style={styles.tile}><div style={styles.label}>{label}</div><div style={styles.value}>{value}</div></div>)}</div>
 </section>;
}
