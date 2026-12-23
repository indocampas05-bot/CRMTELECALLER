import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeHistory,readableText,formatActivityTime,followupLabel} from '../src/pages/Pipeline/pipelineHistory.js';

const old = JSON.stringify({School:'Example School','Phone Number':'0000000000',UP1:'Already recorded',UP2:''});
const next = JSON.stringify({School:'Example School','Phone Number':'1111111111',UP1:'Already recorded',UP2:'Call again tomorrow'});
const activity = (field,previousValue,newValue,extra={}) => ({field,previousValue,newValue,action:'Lead field updated',updatedBy:'Agent',createdAt:'2026-12-22T07:30:00Z',...extra});

test('legacy snapshot renders only changed human note',()=>{
  const rows=normalizeHistory([activity('notes',old,next),activity('excelData',old,next)]);
  assert.equal(rows.length,1);assert.equal(rows[0].kind,'remark');assert.equal(rows[0].description,'Call again tomorrow');
  assert(!JSON.stringify(rows).includes('Phone Number'));assert(!JSON.stringify(rows).includes('Example School'));
});
test('malformed JSON or internal collection never displayed',()=>{
  const rows=normalizeHistory([activity('notes','Earlier','{"School":"broken'),activity('updates','[one]','[one,two]'),activity('excelData',old,next)]);
  assert.equal(rows.length,0);assert.equal(readableText({foo:'bar'}),'');assert.equal(readableText('{"a":"b"}'),'');
});
test('status and scheduled date stay visible in correct order',()=>{
  const rows=normalizeHistory([activity('salesStage','Agreement','Payment',{createdAt:'2026-12-21T07:00:00Z'}),activity('tcNextRefollowupDate','','2026-12-23T18:00',{type:'FOLLOWUP',action:'Scheduled',description:'Call after school'})]);
  assert.equal(rows[0].kind,'followup');assert.equal(rows[1].newValue,'Payment');assert.equal(rows[1].previousValue,'Agreement');
});
test('timeline response still defensively strips nested data',()=>{
  const [row]=normalizeHistory([{kind:'remark',title:'Remark added',description:next,previousValue:old,newValue:{bad:1}}]);
  assert.equal(row.description,'');assert.equal(row.previousValue,'');assert.equal(row.newValue,'');
});
test('same-second duplicate entries deduplicated; malformed dates safe',()=>{
  const row=activity('remarks','','Follow up');
  assert.equal(normalizeHistory([row,row]).length,1);
  assert.equal(formatActivityTime('not-a-date'),'Date unavailable');
  assert.match(followupLabel('2026-12-23T18:00'),/23 Dec 2026.*6:00 PM/);
});
