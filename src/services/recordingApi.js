
const BASE=(import.meta.env.VITE_API_BASE || 'https://stood-rental-vigorous.ngrok-free.dev/api').replace(/\/+$/,'');
export function recordingToken() {
  return localStorage.getItem('token') || localStorage.getItem('accessToken') || localStorage.getItem('jwt') || '';
}
async function request(path, token, options={}) {
  if (!token || token!==recordingToken()) throw new Error('Session changed; recording access stopped.');
  const res=await fetch(BASE+path,{...options,cache:'no-store',
    headers:{Authorization:`Bearer ${token}`,'ngrok-skip-browser-warning':'true',Accept:'application/json',...options.headers}});
  if (!res.ok) {
    const body=await res.json().catch(()=>({}));
    throw new Error(body.message || body.detail || `Recording API failed (${res.status})`);
  }
  return res.json();
}
const route=(id,action)=>`/call-recordings/${encodeURIComponent(id)}/${action}`;
export const recordingApi={
  active:(token)=>request('/local-sim/calls/recording/active',token,{signal:AbortSignal.timeout(4000)}),
  status:(id,token)=>request(route(id,'status'),token),
  consent:(id,token)=>request(route(id,'consent'),token,{method:'POST'}),
  abandon:(id,token)=>request(route(id,'abandon'),token,{method:'POST'}),
  upload:(id,token,blob)=>{
    const body=new FormData();body.append('audio',blob,`${id}.wav`);
    return request(route(id,'upload'),token,{method:'POST',body});
  }
};
