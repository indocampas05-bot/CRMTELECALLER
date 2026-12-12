import React, { useEffect, useState } from 'react';
import sim from '../services/localSimCallService';

export default function CompanionAccountStatus({username}) {
  const [status,setStatus]=useState(null);
  useEffect(()=>{
    let alive=true,timer;
    async function poll(){
      try {
        const result=await sim.companionStatus();
        if(alive)setStatus(result);
      } catch(e){
        if(alive)setStatus({state:'ERROR',message:e.message});
      } finally {if(alive)timer=setTimeout(poll,5000);}
    }
    poll();
    return ()=>{alive=false;clearTimeout(timer);};
  },[username]);
  const ready=status?.state==='READY';
  return <div role="status" style={{padding:'8px 12px',marginBottom:8,border:'1px solid #d1d5db',borderRadius:6,background:'#fff',fontSize:12}}>
    <strong>Call bridge account: {username}</strong>
    {' · '}{ready?'Phone connected':status?.state||'Checking connection'}
    {status?.deviceId&&<> · Device: {status.deviceId}</>}
    {!ready&&<div>{status?.message||'Checking your assigned Windows Companion.'} Set the Companion Telecaller Username to your actual CRM login, not your display name.</div>}
  </div>;
}
