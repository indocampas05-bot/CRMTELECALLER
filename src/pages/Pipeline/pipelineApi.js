const base=(import.meta.env.VITE_API_BASE || 'https://stood-rental-vigorous.ngrok-free.dev/api').replace(/\/$/,'');
async function request(path,params={},body) {
  const query=new URLSearchParams(Object.entries(params).filter(([,v])=>v!==''&&v!==undefined&&v!==null));
  const token=localStorage.getItem('token');
  const res=await fetch(base+'/pipeline'+path+(query.size?'?'+query:''),{
    method:body?'PUT':'GET',headers:{'Content-Type':'application/json','ngrok-skip-browser-warning':'true',...(token?{Authorization:'Bearer '+token}:{})},
    ...(body?{body:JSON.stringify(body)}:{})
  });
  if(res.status===401){localStorage.removeItem('token');localStorage.removeItem('user');window.location.href='/login';throw Error('Session expired');}
  const json=await res.json().catch(()=>null);
  if(!res.ok)throw Error(json?.message||json?.error||'Request failed ('+res.status+')');
  return json;
}
export const pipelineApi={
  employees:()=>request('/employees'),
  leads:params=>request('/leads',params),
  followups:params=>request('/followups',params),
  detail:id=>request('/leads/'+encodeURIComponent(id)),
  mutate:(id,data)=>request('/leads/'+encodeURIComponent(id),{},data),
  report:params=>request('/report',params)
};
export const outcomes=['Not Answering','Answering'];
export const stages=['Not Interested','Interested','Demo','Quotation','Agreement','Payment','Client'];
export const columns=[...outcomes,...stages];
export const pageId=label=>'lead-'+label.toLowerCase().replaceAll(' ','-');
export const istDay=value=>value?new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',day:'2-digit',month:'short',year:'numeric'}).format(new Date(value)):'—';
