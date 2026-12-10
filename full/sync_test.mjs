import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp,rm,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createServer} from 'node:net';

import {loadLibrary} from '../library.mjs';
const fixtures=new URL('../examples/',import.meta.url);
const bank=await loadLibrary(fixtures);
const {id:set,questions:[a,b,c]}=bank.find(s=>s.id==='example-basics');
const owner='owner@example.test', origin='https://practice.example.test:10010';
const auth={'Tailscale-User-Login':owner};
const choice=(item,pick)=>[set,item.id,{pick}];
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));

test('private sync migrates, merges concurrent edits and survives restart',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'knou-sync-test-'));
 const probe=createServer(); probe.listen(0,'127.0.0.1'); await once(probe,'listening');
 const port=probe.address().port; await new Promise(resolve=>probe.close(resolve));
 const url=`http://127.0.0.1:${port}`, file=join(dir,'progress.json');
 let child;
 async function start(){
  child=spawn(process.execPath,[fileURLToPath(new URL('./server.mjs',import.meta.url))],{env:{...process.env,PORT:String(port),PRACTICE_SETS_DIR:fileURLToPath(fixtures),PRACTICE_SYNC_FILE:file,PRACTICE_SYNC_ORIGIN:origin,PRACTICE_SYNC_OWNER:owner},stdio:'inherit'});
  for(let i=0;i<50;i++){try{if((await fetch(url)).ok)return;}catch{} await delay(25);}
  assert.fail('Server did not start');
 }
 async function stop(){if(child?.exitCode===null&&child.signalCode===null){const exit=once(child,'exit');child.kill();await exit;}}
 const api=(ops,headers={})=>fetch(`${url}/api/progress`,{method:'POST',headers:{...auth,Origin:origin,'Content-Type':'application/json',...headers},body:JSON.stringify(ops)});
 try{
  await start();
  assert.equal((await fetch(`${url}/api/progress`)).status,403);
  assert.equal((await fetch(`${url}/api/progress`,{headers:{'Tailscale-User-Login':'other@example.test'}})).status,403);
  assert.equal((await api({changes:[]},{Origin:'https://other.example.test'})).status,403);
  assert.deepEqual(await (await fetch(`${url}/api/progress`,{headers:auth})).json(),{});
  assert.equal((await api({changes:[choice(a,2)]})).status,200);
  assert.equal((await api({seed:true,changes:[choice(a,1),[set,b.id,{unknown:true}]]})).status,200);
  const invalid=await api({changes:[choice(a,3),choice(c,99)]}); assert.equal(invalid.status,400);
  const results=await Promise.all([api({changes:[choice(c,3)]}),api({changes:[[set,'$current',c.id]]})]);
  assert(results.every(r=>r.status===200));
  await stop(); await start();
  assert.deepEqual(await (await fetch(`${url}/api/progress`,{headers:auth})).json(),{[set]:{[a.id]:{pick:2},[b.id]:{unknown:true},[c.id]:{pick:3},$current:c.id}});
  assert.equal((await stat(file)).mode&0o777,0o600);
  assert.equal((await fetch(`${url}/progress.json`,{headers:auth})).status,404);
 }finally{await stop();await rm(dir,{recursive:true,force:true});}
});
