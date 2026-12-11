
import assert from 'node:assert/strict';
import {encodeCallWav} from '../src/services/callWav.js';
const b=encodeCallWav([new Int16Array([100,-200,300,-400])],16000);
const a=Buffer.from(await b.arrayBuffer());
assert.equal(a.length,52);assert.equal(a.toString('ascii',0,4),'RIFF');assert.equal(a.toString('ascii',8,12),'WAVE');
assert.equal(a.readUInt16LE(22),2);assert.equal(a.readUInt32LE(24),16000);assert.equal(a.readUInt32LE(40),8);
assert.equal(a.readInt16LE(44),100);assert.equal(a.readInt16LE(46),-200);assert.equal(a.readInt16LE(50),-400);
assert.throws(()=>encodeCallWav([],16000));assert.throws(()=>encodeCallWav([new Int16Array(3)],16000));
console.log('WAV header, stereo samples and invalid input tests passed');
