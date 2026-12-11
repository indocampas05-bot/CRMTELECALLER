
// Standard little-endian stereo PCM WAV, left agent microphone / right Windows playback.
export function encodeCallWav(chunks, rate) {
  const count=chunks.reduce((a,c)=>a+c.length,0);
  if (!count || count%2 || !Number.isInteger(rate) || rate<8000 || rate>48000) throw new Error('Invalid audio samples');
  const bytes=count*2;
  if (bytes+44>100*1024*1024) throw new Error('Audio exceeds upload size');
  const ab=new ArrayBuffer(44+bytes), v=new DataView(ab);
  const ascii=(offset,s)=>{ for(let i=0;i<s.length;i++) v.setUint8(offset+i,s.charCodeAt(i)); };
  ascii(0,'RIFF'); v.setUint32(4,36+bytes,true); ascii(8,'WAVE'); ascii(12,'fmt ');
  v.setUint32(16,16,true); v.setUint16(20,1,true); v.setUint16(22,2,true);
  v.setUint32(24,rate,true); v.setUint32(28,rate*4,true); v.setUint16(32,4,true); v.setUint16(34,16,true);
  ascii(36,'data'); v.setUint32(40,bytes,true);
  let offset=44;
  for(const chunk of chunks) for(const x of chunk){v.setInt16(offset,x,true);offset+=2;}
  return new Blob([ab],{type:'audio/wav'});
}
