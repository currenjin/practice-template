import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createInterface} from 'node:readline';
import {fileURLToPath} from 'node:url';

test('empty folder serves an empty catalog and the library page', async()=>{
 const dir=await mkdtemp(join(tmpdir(),'practice-empty-'));
 const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>!k.startsWith('PRACTICE_')));
 const child=spawn(process.execPath,[fileURLToPath(new URL('./server.mjs',import.meta.url))],{env:{...env,PORT:'0',PRACTICE_SETS_DIR:dir},stdio:['ignore','pipe','inherit']});
 const exited=once(child,'exit');
 try{
  const [url]=await once(createInterface({input:child.stdout}),'line');
  assert.deepEqual(await (await fetch(url+'/api/catalog')).json(),[]);
  assert.equal((await fetch(url)).status,200);
  assert.equal((await fetch(url+'/api/set?id=example-basics')).status,404);
 }finally{child.kill();await exited;await rm(dir,{recursive:true,force:true});}
});
