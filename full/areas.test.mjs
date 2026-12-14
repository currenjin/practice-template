import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createInterface} from 'node:readline';
import {fileURLToPath} from 'node:url';

test('catalog carries optional area without changing set identifiers', {timeout:5000}, async()=>{
 const dir=await mkdtemp(join(tmpdir(),'practice-areas-'));
 for(const [id,area] of [['sample-one','Sample area A'],['sample-two',undefined]]){
  await mkdir(join(dir,id));
  await writeFile(join(dir,id,'set.json'),JSON.stringify({id,area,topic:'Sample topic',title:id,questions:[{id:'q1',prompt:'Which tile is round?',choices:['Circle','Square'],answer:1,explanation:'A circle is round.'}]}));
 }
 const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>!k.startsWith('PRACTICE_')));
 const child=spawn(process.execPath,[fileURLToPath(new URL('./server.mjs',import.meta.url))],{env:{...env,PORT:'0',PRACTICE_SETS_DIR:dir},stdio:['ignore','pipe','inherit']});
 const exited=once(child,'exit');
 const lines=createInterface({input:child.stdout});
 try{
  const url=await Promise.race([once(lines,'line').then(([line])=>line),exited.then(()=>{throw Error('Server exited before listening');})]);
  const catalog=await (await fetch(url+'/api/catalog')).json();
  assert.deepEqual(catalog.map(s=>[s.id,s.area]),[['sample-one','Sample area A'],['sample-two',undefined]]);
  const entry=await (await fetch(url+'/api/set?id=sample-one')).json();
  assert.equal(entry.questions[0].id,'q1');
 }finally{lines.close();child.kill();await exited;await rm(dir,{recursive:true,force:true});}
});
