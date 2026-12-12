
import React,{useEffect,useRef,useState} from 'react';
import {recordingApi as api,recordingToken} from '../services/recordingApi';
import {encodeCallWav} from '../services/callWav';
import './CallAudioRecorder.css';

const activeStatuses=new Set(['CONNECTED','ON_HOLD']);
const MAX_BYTES=75*1024*1024;
function release(s) {
  for(const stream of [s?.display,s?.mic]) stream?.getTracks().forEach(t=>t.stop());
  try{s?.node?.disconnect();}catch{}
  try{s?.ctx?.close().catch(()=>{});}catch{}
}
export default function CallAudioRecorder() {
  const [call,setCall]=useState(null),[phase,setPhase]=useState('idle');
  const [message,setMessage]=useState(''),[notice,setNotice]=useState(false);
  const [levels,setLevels]=useState([0,0]);
  const live=useRef(null), pending=useRef(null), mounted=useRef(false), busy=useRef(false);
  const active=useRef(null), attempted=useRef(''), uploading=useRef(false);
  const update=(p,m)=>{if(mounted.current){setPhase(p);setMessage(m||'');}};
  async function upload() {
    const item=pending.current;
    if(!item || uploading.current || !mounted.current) return;
    uploading.current=true;
    try {
      const status=await api.status(item.id,item.token);
      if(status.recordingStatus==='READY'){
        pending.current=null;update('saved','Recording saved to CRM — available in Super Admin Call Recordings.');return;
      }
      if(status.recordingStatus==='RECORDING_AUTHORIZED'){
        update('pending','Audio captured. Waiting for the phone to report call end.');return;
      }
      if(status.recordingStatus!=='AWAITING_UPLOAD') throw new Error(`Server recording status: ${status.recordingStatus}`);
      update('uploading','Uploading call audio…');
      const result=await api.upload(item.id,item.token,item.blob);
      if(result.recordingStatus!=='READY') throw new Error('Server did not confirm saved audio.');
      pending.current=null;update('saved','Recording saved to CRM — available in Super Admin Call Recordings.');
    }catch(e){update('pending',`${e.message} — retry upload before closing this page.`);}
    finally{uploading.current=false;}
  }
  async function stop(reason='Call ended') {
    const s=live.current;
    if(!s || s.stopping) return;
    s.stopping=true;
    update('stopping',reason);
    // Stop physical capture immediately; flush the worklet's already-buffered samples.
    for(const stream of [s.display,s.mic]) stream?.getTracks().forEach(t=>t.stop());
    if(s.node) {
      await new Promise(resolve=>{
        const timer=setTimeout(resolve,300);
        s.done=()=>{clearTimeout(timer);resolve();};
        s.node.port.postMessage('stop');
      });
    }
    release(s);
    if(live.current===s)live.current=null;
    if(!mounted.current) return;
    if(!s.authorized) {update('error',reason);return;}
    try{
      if(!s.chunks.length || !s.micPeak || !s.remotePeak)
        throw new Error('Both audio channels were not detected. Check Phone Link playback and headset microphone.');
      const blob=encodeCallWav(s.chunks,s.ctx.sampleRate);
      // The actual WAV sample length is stored separately from phone talk time by the server.
      pending.current={id:s.id,token:s.token,blob};
      update('pending','Audio captured. Saving after call end…');
      await upload();
    }catch(e){
      try{await api.abandon(s.id,s.token);}catch{}
      update('error',e.message);
    }
  }
  async function start() {
    if(!active.current || !notice || live.current || pending.current || busy.current) return;
    const c=active.current, token=recordingToken(), s={id:c.requestId,token,chunks:[],bytes:0,micPeak:0,remotePeak:0};
    busy.current=true; live.current=s; attempted.current=c.requestId;
    update('starting','Choose Phone Link window audio or the dedicated PC system audio.');
    try{
      if(!navigator.mediaDevices?.getDisplayMedia || !window.AudioContext || !window.AudioWorkletNode)
        throw new Error('Use current Edge/Chrome on HTTPS or localhost.');
      // Must occur inside the explicit user click. Never save any display/video frames.
      s.display=await navigator.mediaDevices.getDisplayMedia({
        video:true,audio:true,systemAudio:'include',windowAudio:'window',selfBrowserSurface:'exclude',surfaceSwitching:'exclude'
      });
      if(!mounted.current || s.stopping) throw new Error('Recording cancelled.');
      if(!s.display.getAudioTracks().length) throw new Error('No playback audio shared. Enable Share audio.');
      if(s.display.getVideoTracks()[0]?.getSettings().displaySurface==='browser')
        throw new Error('A browser tab is not Phone Link playback. Select the Phone Link window or dedicated system audio.');
      s.mic=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false},video:false});
      if(!mounted.current || s.stopping) throw new Error('Recording cancelled.');
      s.ctx=new AudioContext({sampleRate:16000});
      if(s.ctx.sampleRate!==16000)throw new Error('This browser did not support 16 kHz capture.');
      await s.ctx.audioWorklet.addModule(`${import.meta.env.BASE_URL}call-pcm-worklet.js`);
      await s.ctx.resume();
      const now=await api.active(token);
      if(!mounted.current || s.stopping || now.requestId!==s.id || !activeStatuses.has(now.status))
        throw new Error('Call is no longer active.');
      await api.consent(s.id,token);
      s.authorized=true;
      if(!mounted.current || s.stopping) throw new Error('Recording cancelled.');
      s.node=new AudioWorkletNode(s.ctx,'call-pcm',{numberOfInputs:2,numberOfOutputs:1,outputChannelCount:[1],channelCount:1,channelCountMode:'explicit'});
      s.node.port.postMessage({control:true,paused:now.status==='ON_HOLD',muted:!!now.muted});
      s.node.port.onmessage=e=>{
        if(e.data.done){s.done?.();return;}
        const pcm=e.data.pcm;
        if(!pcm || s.bytes+pcm.byteLength>MAX_BYTES){void stop('Recording size limit reached.');return;}
        s.chunks.push(pcm);s.bytes+=pcm.byteLength;
        let a=0,b=0;
        for(let i=0;i<pcm.length;i+=2){a=Math.max(a,Math.abs(pcm[i]));b=Math.max(b,Math.abs(pcm[i+1]));}
        s.micPeak=Math.max(s.micPeak,a);s.remotePeak=Math.max(s.remotePeak,b);
        if(mounted.current)setLevels([a,b]);
      };
      s.ctx.createMediaStreamSource(s.mic).connect(s.node,0,0);
      s.ctx.createMediaStreamSource(s.display).connect(s.node,0,1);
      const silence=s.ctx.createGain();silence.gain.value=0;s.node.connect(silence).connect(s.ctx.destination);
      for(const track of [...s.display.getTracks(),...s.mic.getAudioTracks()])
        track.addEventListener('ended',()=>{void stop('Audio sharing or headset capture stopped.');},{once:true});
      update('recording','Recording microphone and selected playback audio.');
    }catch(e){
      release(s);
      if(s.authorized){try{await api.abandon(s.id,s.token);}catch{}}
      if(live.current===s)live.current=null;
      if(!s.authorized)attempted.current='';
      update('error',e.message||'Could not start recording.');
    }finally{busy.current=false;}
  }
  useEffect(()=>{
    mounted.current=true;
    let cancelled=false,timer;
    async function poll(){
      try{
        const token=recordingToken();
        if(live.current && live.current.token!==token) { const old=live.current; old.stopping=true; release(old);live.current=null;update('error','Login session changed; recording stopped.'); }
        if(pending.current && pending.current.token!==token)pending.current=null;
        const next=await api.active(token);
        if(cancelled || token!==recordingToken())return;
        const current=next.requestId&&activeStatuses.has(next.status)?next:null;
        active.current=current;setCall(current);
        const s=live.current;
        if(s&&(!current||s.id!==current.requestId))void stop('Call ended or changed.');
        else if(s?.node&&!s.stopping)s.node.port.postMessage({control:true,paused:current.status==='ON_HOLD',muted:!!current.muted});
        if(pending.current)void upload();
      }catch(e){
        if(cancelled)return;
        const hadCall=!!active.current;
        active.current=null;setCall(null);
        if(live.current)void stop('Lost call status — recording stopped for privacy.');
        else if(hadCall)update('error',e.message || 'Could not retrieve your call recording session.');
      }finally{if(!cancelled)timer=setTimeout(poll,1000);}
    }
    poll();
    return ()=>{
      cancelled=true;mounted.current=false;clearTimeout(timer);
      const s=live.current;if(s){s.stopping=true;release(s);live.current=null;}
      // In-memory audio is intentionally not retained after logout/unmount.
      pending.current=null;
    };
  },[]);
  useEffect(()=>{setNotice(false);setLevels([0,0]);},[call?.requestId]);
  useEffect(()=>{
    const warn=e=>{if(live.current||pending.current){e.preventDefault();e.returnValue='';}};
    window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn);
  },[]);
  async function discard(){
    const item=pending.current;if(!item||uploading.current)return;
    try{await api.abandon(item.id,item.token);pending.current=null;update('idle','Recording discarded.');}
    catch(e){update('pending',e.message);}
  }
  if(!call&&!['recording','starting','stopping','pending','uploading','saved','error'].includes(phase))return null;
  const canStart=call&&!live.current&&!pending.current&&!busy.current&&attempted.current!==call.requestId;
  return <aside className="crm-audio-recorder" aria-label="Call audio recorder">
    <strong>{phase==='recording'?'● REC — Call audio':'Call audio recording'}</strong>
    {call&&<small>{call.direction==='incoming'?'Incoming':'Outgoing'} · {call.leadMobile||'Unknown number'}</small>}
    {canStart&&<>
      <small>Tell the caller the call will be recorded and obtain agreement. Use a dedicated workstation; system sharing can include other app sounds. Select Phone Link window audio if offered.</small>
      <label><input type="checkbox" checked={notice} onChange={e=>setNotice(e.target.checked)}/> Caller agreed to recording.</label>
      <button disabled={!notice} onClick={start}>Start recording</button>
    </>}
    {phase==='recording'&&<>
      <div className="crm-audio-levels"><label>Mic <meter min="0" max="32767" value={levels[0]}/></label><label>Playback <meter min="0" max="32767" value={levels[1]}/></label></div>
      <button onClick={()=>stop('Stopped by telecaller.')}>Stop recording</button>
    </>}
    {message&&<small role="status">{message}</small>}
    {phase==='pending'&&<div><button onClick={upload}>Retry upload</button> <button onClick={discard}>Discard audio</button></div>}
    {!call&&['saved','error'].includes(phase)&&<button onClick={()=>update('idle','')}>Dismiss</button>}
  </aside>;
}
