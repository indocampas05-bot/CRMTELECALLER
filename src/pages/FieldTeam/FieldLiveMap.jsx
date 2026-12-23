import React,{useEffect,useMemo,useRef,useState} from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

const valid=p=>Number.isFinite(p?.lat)&&Number.isFinite(p?.lng)&&Math.abs(p.lat)<=90&&Math.abs(p.lng)<=180&&Number.isFinite(p.t);
const xy=p=>[p.lat,p.lng];
const time=t=>t?new Date(t).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',second:'2-digit'}):'—';
const km=x=>typeof x==='number'&&Number.isFinite(x)?x.toFixed(2)+' km':'Not recorded';
const coords=p=>valid(p)?p.lat.toFixed(5)+', '+p.lng.toFixed(5):'No GPS fix';
export function buildSegments(points){
 const runs=[];let run=null,previous=null;
 for(const p of points){
  if(!valid(p))continue;
  const connected=previous&&previous.shift===p.shift&&!p.gap&&p.t>previous.t&&p.t-previous.t<=120000&&Number.isFinite(p.distanceM)&&p.distanceM>0;
  if(connected){if(!run){run=[xy(previous)];runs.push(run);}run.push(xy(p));}
  else run=null;
  previous=p;
 }
 return runs;
}
const tooltip=(title,detail)=>{const node=document.createElement('div'),b=document.createElement('b'),line=document.createElement('div');b.textContent=title;line.textContent=detail;node.append(b,line);return node;};
export default function FieldLiveMap({executive,day,call,visits=[],name}){
 const [data,setData]=useState(null),[error,setError]=useState(''),[tileError,setTileError]=useState(false),[following,setFollowing]=useState(true),[selected,setSelected]=useState(null),[now,setNow]=useState(Date.now());
 const host=useRef(null),map=useRef(null),trailLayer=useRef(null),pointLayer=useRef(null),fitted=useRef(false),latestRef=useRef(null);
 useEffect(()=>{let alive=true,timer;const load=async()=>{try{const result=await call('/tracking/'+encodeURIComponent(executive)+'/'+encodeURIComponent(day));if(alive){if(!Array.isArray(result?.points))throw Error('Tracking endpoint did not return GPS points. Check backend version.');setData(result);setError('');setNow(Date.now());}}catch(e){if(alive){setError(e.message);setNow(Date.now());}}finally{if(alive)timer=setTimeout(load,day===new Date(Date.now()+19800000).toISOString().slice(0,10)?8000:30000);}};void load();return()=>{alive=false;clearTimeout(timer);};},[executive,day,call]);
 useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),1000);return()=>clearInterval(timer);},[]);
 const points=useMemo(()=>[...(data?.points||[])].filter(valid).sort((a,b)=>a.t-b.t),[data]);
 const last=valid(data?.lastPoint)?data.lastPoint:points.at(-1),first=valid(data?.firstPoint)?data.firstPoint:points[0],previous=points.length>1?points[points.length-2]:null;
 const selectedPoint=selected===null?null:points.find(x=>x.t===selected)||null;
 const isToday=day===new Date(now+19800000).toISOString().slice(0,10);
 const fresh=!!(isToday&&data?.shiftOpen&&last&&last.shift===data.openShift&&now-last.t<60000&&now-last.t>=-10000&&!error&&now-Number(data.serverAt)<30000);
 const status=!data?'Loading GPS':!last?'No GPS recorded':error?'Connection lost':!isToday?'Historical route':!data.shiftOpen?(data.shiftCount?'Shift closed':'Attendance unavailable'):fresh?'Live GPS':'Last known location';
 useEffect(()=>{
  const m=L.map(host.current,{scrollWheelZoom:false,zoomControl:false}).setView([11.94,79.8],11);
  map.current=m;L.control.zoom({position:'bottomleft'}).addTo(m);
  const tiles=L.tileLayer(import.meta.env.VITE_FIELD_MAP_TILE_URL||'https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:import.meta.env.VITE_FIELD_MAP_ATTRIBUTION||'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'});
  tiles.on('tileerror',()=>setTileError(true));tiles.on('tileload',()=>setTileError(false));tiles.addTo(m);
  trailLayer.current=L.layerGroup().addTo(m);pointLayer.current=L.layerGroup().addTo(m);fitted.current=false;
  m.on('dragstart',()=>setFollowing(false));
  let observer;if(typeof ResizeObserver!=='undefined'){observer=new ResizeObserver(()=>m.invalidateSize());observer.observe(host.current);}
  return()=>{observer?.disconnect();m.remove();map.current=null;trailLayer.current=null;pointLayer.current=null;};
 },[]);
 const fit=()=>{const m=map.current;if(!m)return;const all=[...points.map(xy),...(first?[xy(first)]:[])];if(all.length){m.fitBounds(all,{padding:[65,65],maxZoom:16});fitted.current=true;setFollowing(false);}};
 useEffect(()=>{
  const m=map.current,g=trailLayer.current;if(!m||!g)return;
  g.clearLayers();for(const run of buildSegments(points))L.polyline(run,{color:'#1859b6',weight:5,opacity:.82}).addTo(g);
  // Earlier individual points remain inspectable, including stationary fixes and gaps.
  const every=Math.max(1,Math.ceil(points.length/160));
  points.filter((x,i)=>i%every===0||x.gap).forEach(p=>{const marker=L.circleMarker(xy(p),{radius:3,color:'#526477',fillColor:'#fff',fillOpacity:.95,weight:1.5}).bindTooltip(tooltip('Recorded location',time(p.t))).addTo(g);marker.on('click',()=>{setSelected(p.t);setFollowing(false);});});
  if(first)L.circleMarker(xy(first),{radius:8,color:'#fff',weight:3,fillColor:'#6b7280',fillOpacity:1}).bindTooltip(tooltip('First GPS fix',time(first.t))).addTo(g);
  for(const v of visits){const lat=Number(v.inLat),lng=Number(v.inLng);if(v.inLat==null||v.inLng==null||!Number.isFinite(lat)||!Number.isFinite(lng)||Math.abs(lat)>90||Math.abs(lng)>180)continue;
   L.circleMarker([lat,lng],{radius:7,color:'#fff',weight:2,fillColor:'#b45309',fillOpacity:1}).bindTooltip(tooltip(v.schoolName||'School check-in',time(v.inAt))).addTo(g);}
  if(!fitted.current&&points.length){m.fitBounds(points.map(xy),{padding:[65,65],maxZoom:16});fitted.current=true;}
 },[points,first?.t,visits]);
 useEffect(()=>{
  const m=map.current,g=pointLayer.current;if(!m||!g)return;g.clearLayers();
  if(previous&&last&&previous.t!==last.t)L.circleMarker(xy(previous),{radius:6,color:'#fff',weight:2,fillColor:'#7c3aed',fillOpacity:1}).bindTooltip(tooltip('Previous fix',time(previous.t))).addTo(g);
  if(last){const color=fresh?'#0e8564':'#667085';L.circleMarker(xy(last),{radius:19,color,weight:1,opacity:.4,fillColor:color,fillOpacity:.13}).addTo(g);
   L.circleMarker(xy(last),{radius:9,color:'#fff',weight:3,fillColor:color,fillOpacity:1}).bindTooltip(tooltip(fresh?'Current GPS':'Last known GPS',time(last.t))).addTo(g);
   if(Number.isFinite(last.acc)&&last.acc>0&&last.acc<=1000)L.circle(xy(last),{radius:last.acc,color,weight:1,opacity:.5,fillOpacity:0}).addTo(g);
   if(following&&latestRef.current!==last.t){m.panTo(xy(last),{animate:false});latestRef.current=last.t;}
  }
  if(selectedPoint)L.circleMarker(xy(selectedPoint),{radius:10,color:'#fff',weight:3,fillColor:'#7c3aed',fillOpacity:1}).bindTooltip(tooltip('Selected earlier position',time(selectedPoint.t))).addTo(g);
 },[last?.t,previous?.t,selectedPoint?.t,following,fresh]);
 const select=p=>{if(!p)return;setSelected(p.t);setFollowing(false);map.current?.panTo(xy(p),{animate:false});};
 const follow=()=>{setSelected(null);setFollowing(true);if(last){map.current?.panTo(xy(last),{animate:false});latestRef.current=last.t;}};
 const timeline=useMemo(()=>{if(!points.length)return[];const list=[points[0]];for(const p of points.slice(1,-1)){if(p.gap||p.t-list.at(-1).t>=300000||p.phase!==list.at(-1).phase)list.push(p);}if(points.length>1)list.push(points.at(-1));return list.slice(-120).reverse();},[points]);
 const index=selectedPoint?points.findIndex(x=>x.t===selectedPoint.t):Math.max(0,points.length-1);
 return <section className="ft-card ft-live-card">
  <header className="ft-card-head"><div><h2>Live location & travel</h2><p>{name||executive} · {day} · GPS recorded during work hours</p></div><span className={'ft-pill '+(fresh?'ft-pill-green':'ft-pill-neutral')}><span className="ft-dot"/>{status}</span></header>
  <div className="ft-live-grid">
   <div className="ft-map-shell">
    <div ref={host} className="ft-map" aria-label="Executive GPS route map"/>
    <div className="ft-map-km"><span>{data?.distanceFinal?'Final GPS distance':'Recorded GPS distance'}</span><strong>{km(data?.distanceKm)}</strong><small>{last?time(last.t):'Waiting for a synced fix'}</small></div>
    <div className="ft-map-actions"><button type="button" className={following?'ft-map-on':'ft-outline'} onClick={follow} disabled={!last}>Follow current</button><button type="button" className="ft-outline" onClick={fit} disabled={!points.length}>Fit route</button></div>
    {!last&&<div className="ft-map-empty">No work-session location synced for this date.</div>}
    <div className="ft-map-legend"><span><i className="ft-legend-line"/>Travel</span><span><i className="ft-legend-dot ft-green"/>Latest</span><span><i className="ft-legend-dot ft-purple"/>Previous</span><span><i className="ft-legend-dot ft-gold"/>Visit</span></div>
   </div>
   <aside className="ft-location-panel">
    <div className="ft-position"><span className="ft-position-dot ft-green"/><div><span>{fresh?'Current location':'Last known location'}</span><b>{coords(last)}</b><small>{time(last?.t)}</small>{last&&<small>{Number.isFinite(last.acc)?'Accuracy ±'+Math.round(last.acc)+' m':'Accuracy not recorded'} · {Number.isFinite(last.speedKmh)?last.speedKmh.toFixed(1)+' km/h':'Speed unavailable'}</small>}</div></div>
    <div className="ft-position"><span className="ft-position-dot ft-purple"/><div><span>Previous GPS fix</span><b>{coords(previous)}</b><small>{time(previous?.t)}</small></div><button type="button" className="ft-outline" disabled={!previous} onClick={()=>select(previous)}>View</button></div>
    <div className="ft-position"><span className="ft-position-dot ft-gray"/><div><span>First GPS fix</span><b>{coords(first)}</b><small>{time(first?.t)}</small></div><button type="button" className="ft-outline" disabled={!first||!points.some(p=>p.t===first.t)} onClick={()=>select(first)}>View</button></div>
    <div className="ft-history-head"><h3>Location history</h3><small>{data?.pointCount??0} recorded fixes</small></div>
    {points.length>0&&<div className="ft-playback"><input aria-label="Inspect recorded GPS time" type="range" min={0} max={Math.max(0,points.length-1)} value={index} onChange={e=>select(points[Number(e.target.value)])}/><small>{time((selectedPoint||last)?.t)}</small></div>}
    <div className="ft-timeline">{timeline.map((p,i)=><button type="button" key={p.t} className={'ft-time-row '+(selected===p.t?'selected':'')} onClick={()=>select(p)}><span className="ft-dot"/><div><b>{time(p.t)}</b><small>{p.gap?'GPS resumed':p.phase==='visit'?'At school':'Travel'} · {coords(p)}</small></div><span>›</span></button>)}{!timeline.length&&<p className="ft-muted">Location history appears here after the phone syncs.</p>}</div>
   </aside>
  </div>
  {error&&<div className="ft-error" role="alert">Tracking refresh failed: {error}. Showing last available data.</div>}{tileError&&<div className="ft-error">Map tiles unavailable. Check network or tile provider. GPS totals remain available.</div>}
  <p className="ft-muted ft-map-foot">{data?.truncated?'Showing the latest 12,000 fixes; distance covers the recorded shift. ':''}Blue is recorded movement, not an estimated road route. GPS gaps are not connected. Today refreshes every 8 seconds; offline positions appear after sync.</p>
 </section>;
}
