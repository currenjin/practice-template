import test from 'node:test';
import assert from 'node:assert/strict';
import {summarize, catalog, record} from './full/public/core.mjs';

test('either official answer receives credit and is not retried', () => {
  const set = {id:'final', questions:[{id:'36',answer:1,acceptedAnswers:[1,3]}]};
  for (const pick of [1,3]) {
    const result = summarize(set,{final:{36:{pick}}});
    assert.equal(result.correct,1);
    assert.deepEqual(result.review,[]);
  }
  assert.deepEqual(summarize(set,{final:{36:{pick:2}}}).review,['36']);
});
const a={id:'cs/exercises',questions:[{id:'01',answer:1},{id:'02',answer:2},{id:'03',answer:3}]};
const b={id:'cs/2025-final',questions:[{id:'01',answer:2}]};
test('new sets do not overwrite identical question IDs in an existing set',()=>{let s={}; record(s,a.id,'01',{pick:1,flag:true}); record(s,b.id,'01',{pick:2,flag:false}); assert.deepEqual(summarize(a,s),{correct:1,wrong:0,blank:2,review:['01'],answered:1}); assert.deepEqual(summarize(b,s),{correct:1,wrong:0,blank:0,review:[],answered:1});});
test('review preserves source order and excludes blank unmarked items',()=>{let s={}; record(s,a.id,'03',{pick:3,flag:true}); record(s,a.id,'01',{pick:2,flag:false}); assert.deepEqual(summarize(a,s),{correct:1,wrong:1,blank:1,review:['01','03'],answered:2});});
test('self-check responses count as answered but not correct or wrong',()=>{const s={}; const mixed={id:'mixed',questions:[{id:'1',answer:1},{id:'2',answer:null},{id:'3',answer:null}]};record(s,'mixed','2',{pick:1,flag:true}); assert.deepEqual(summarize(mixed,s),{correct:0,wrong:0,blank:2,review:['2'],answered:1,selfChecked:1,gradable:1});});
test('catalog groups exercise and past exam sets by course',()=>{const data=[{...a,course:'cs',kind:'exercise'},{...b,course:'cs',kind:'past'},{id:'c/exercises',course:'c',kind:'exercise'}]; assert.deepEqual(catalog(data).map(([key,sets])=>[key,sets.map(x=>x.kind)]),[['cs',['exercise','past']],['c',['exercise']]]);});


test('transfer retains local answers and fills missing records by set ID', async()=>{
 const {exportProgress,importProgress}=await import('./full/public/core.mjs');
 const sets=[{id:'a',questions:[{id:'01',answer:1,choices:['a','b']},{id:'02',answer:1,choices:['a','b']}]},{id:'b',questions:[{id:'01',answer:null,choices:[]}]}];
 const phone={a:{$current:'02',$view:'scroll','01':{pick:2},'02':{pick:null,unknown:true}},b:{'01':{pick:1}}};
 const pc={a:{'01':{pick:1}}};
 const {state,added,conflicts}=importProgress(exportProgress(phone),pc,sets);
 assert.deepEqual(state,{a:{$current:'02',$view:'scroll','01':{pick:1},'02':{pick:null,unknown:true}},b:{'01':{pick:1}}});
 assert.equal(added,2); assert.equal(conflicts,1);
 assert.deepEqual(pc,{a:{'01':{pick:1}}});
 for(const bad of ['{}','not json',exportProgress({a:{'01':{pick:9}}}),exportProgress({a:{'01':{pick:1,unknown:true}}})]) assert.throws(()=>importProgress(bad,pc,sets));
});
