// Render sanitized timeline-v1 responses and support legacy servers during deployment.
// Never display an object, Excel snapshot, or malformed serialized JSON as a remark.
const transitions=new Map([
  ['status','Sales stage updated'],['salesstage','Sales stage updated'],['calloutcome','Call outcome updated'],
  ['assignedto','Employee assigned'],['tcnextrefollowupdate','Follow-up date updated'],
  ['tcnextfollowupstatus','Follow-up status updated'],['followupstatus','Follow-up status updated'],
  ['demostatus','Demo status updated'],['quotationstatus','Quotation status updated'],
  ['agreementstatus','Agreement status updated'],['paymentstatus','Payment status updated']
]);
const internal=new Set(['exceldata','excelrowkey','updates','activityhistory','callhistory','salesstageat','calloutcomeat','createdat','updatedat','assigneddate','uploadbatch','slno']);
const kinds=new Set(['status','followup','assignment','remark','activity']);
const key=v=>String(v??'').toLowerCase().replace(/[^a-z0-9]/g,'');
export function readableText(value,limit=2000) {
  if(typeof value!=='string'&&typeof value!=='number')return '';
  const s=String(value).trim();
  if(!s||/^(null|undefined|n\/a|--)$/i.test(s)||/^[{[]/.test(s)||/["'][^\r\n]{1,80}["']\s*:\s*["'].*["']\s*:\s*/s.test(s))return '';
  return s.length>limit?s.slice(0,limit-1)+'…':s;
}
function noteLabel(k){
  if(/^(?:mtu|directvisit)?up\d+$/.test(k))return 'Telecaller update';
  if(['tcnextfollowupnote','contactremarks','remarks','remark','notes','note','legacynote'].includes(k))return 'Remark added';
  return '';
}
function noteFields(value){
  let n;
  try{n=typeof value==='string'?JSON.parse(value):value}catch{n=null}
  if(n&&typeof n==='object'&&!Array.isArray(n)){
    const entries=Object.entries(n).flatMap(([k,v])=>{
      const nk=key(k),s=typeof v==='string'?readableText(v):'';
      return noteLabel(nk)&&s?[[nk,s]]:[];
    });
    return Object.fromEntries(entries);
  }
  const plain=readableText(value);
  return plain?{note:plain}:{};
}
function entry(h,i,kind,title,previousValue='',newValue='',description='',suffix=''){
  return {id:(readableText(h.id,180)||'activity-'+i)+suffix,kind,title:readableText(title,120)||'Lead activity',
    previousValue:readableText(previousValue,160),newValue:readableText(newValue,160),description:readableText(description),
    updatedBy:readableText(h.updatedBy,120)||'System',createdAt:h.createdAt};
}
export function normalizeHistory(history){
  if(!Array.isArray(history))return [];
  const rows=history.flatMap((h,i)=>{
    if(!h||typeof h!=='object')return [];
    if(kinds.has(h.kind)&&h.title){
      const normalized=entry(h,i,h.kind,h.title,h.previousValue,h.newValue,h.description);
      return [normalized];
    }
    const f=key(h.field),t=key(h.type),a=key(h.action);
    if(internal.has(f))return [];
    if(f==='notes'){
      const before=noteFields(h.previousValue),after=noteFields(h.newValue);
      const changed=Object.entries(after).filter(([k,v])=>before[k]!==v)
        .map(([k,v])=>entry(h,i,'remark',noteLabel(k),'','',v,'-'+k));
      if(!Object.keys(after).length&&Object.keys(before).length&&(h.newValue==null||/^\s*(null)?\s*$/i.test(String(h.newValue))))return [entry(h,i,'remark','Remarks cleared')];
      return changed;
    }
    if(noteLabel(f)||a==='remark'||t==='telecallerupdate'){
      const note=readableText(h.newValue)||readableText(h.description);
      return note?[entry(h,i,'remark',noteLabel(f)||'Remark added','','',note)]:[];
    }
    if(t==='followup'){
      const title={scheduled:'Follow-up scheduled',completed:'Follow-up completed',cancelled:'Follow-up cancelled'}[a]||'Follow-up updated';
      return [entry(h,i,'followup',title,h.previousValue,h.newValue,h.description)];
    }
    if(transitions.has(f)){
      const kind=f==='assignedto'?'assignment':f.includes('followup')?'followup':'status';
      const title=f==='status'&&/^(?:no answer|not answering|answering)$/i.test(String(h.newValue))?'Call outcome updated':transitions.get(f);
      const row=entry(h,i,kind,title,h.previousValue,h.newValue,['leadfieldupdated','excelfieldupdated'].includes(a)?'':h.description);
      return row.previousValue||row.newValue?[row]:[];
    }
    if(t==='leadcreated'||a==='leadcreated')return [entry(h,i,'activity','Lead created','','',h.description)];
    if(a==='leadimportedfromexcel'||a==='excelrowupdated')return [entry(h,i,'activity',a==='excelrowupdated'?'Lead data refreshed':'Lead imported')];
    if(t==='phonenumbersupdated')return [entry(h,i,'activity','Contact numbers updated')];
    if(t==='call'&&!f&&readableText(h.description))return [entry(h,i,'activity',h.action,'','',h.description)];
    return [];
  }).sort((a,b)=>(Date.parse(b.createdAt)||0)-(Date.parse(a.createdAt)||0));
  const seen=new Set();
  return rows.filter(r=>{
    const time=Date.parse(r.createdAt);
    const signature=JSON.stringify([r.kind,r.title,r.previousValue,r.newValue,r.description,r.updatedBy,Number.isFinite(time)?Math.floor(time/1000):r.id]);
    if(seen.has(signature))return false;
    seen.add(signature);return true;
  });
}
export function formatActivityTime(value){
  if(!value)return 'Date unavailable';
  const date=new Date(value);
  if(Number.isNaN(date.getTime()))return 'Date unavailable';
  return new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',day:'numeric',month:'short',year:'numeric',hour:'numeric',minute:'2-digit',hour12:true}).format(date);
}
export function followupLabel(value){
  if(!value)return 'Not scheduled';
  const input=String(value);
  const date=input.match(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/);
  if(!date)return readableText(input,64)||'Not scheduled';
  const [,y,m,d,h,min]=date;
  const day=new Date(Date.UTC(+y,+m-1,+d));
  const formatted=new Intl.DateTimeFormat('en-GB',{timeZone:'UTC',day:'numeric',month:'short',year:'numeric'}).format(day);
  if(!h)return formatted;
  return formatted+' · '+(String((+h)%12||12))+':'+min+' '+(+h>=12?'PM':'AM');
}
