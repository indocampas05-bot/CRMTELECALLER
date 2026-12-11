
const assert=require('node:assert/strict'),fs=require('fs'),vm=require('vm');
let C;const messages=[];
const context={AudioWorkletProcessor:class{constructor(){this.port={postMessage:(x)=>messages.push(x)}}},registerProcessor:(n,c)=>{C=c},Int16Array,Math};
vm.runInNewContext(fs.readFileSync(require('node:path').join(__dirname,'../public/call-pcm-worklet.js'),'utf8'),context);
const p=new C(),out=[[new Float32Array(128)]],inputs=[[new Float32Array(128).fill(.5)],[new Float32Array(128).fill(-.5)]];
p.process(inputs,out);p.port.onmessage({data:{control:true,paused:true}});p.process(inputs,out);
p.port.onmessage({data:{control:true,muted:true}});p.process(inputs,out);p.port.onmessage({data:'stop'});
const pcm=messages[0].pcm;assert.equal(pcm.length,512);assert.equal(pcm[0],16384);assert.equal(pcm[1],-16383);assert.equal(pcm[256],0);assert.equal(pcm[257],-16383);assert.equal(messages[1].done,true);
console.log('Mocked audio worklet stereo, hold, mute and flush checks passed');
