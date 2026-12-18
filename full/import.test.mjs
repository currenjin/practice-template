import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {once} from 'node:events';
import {mkdir,mkdtemp,writeFile,readFile,stat,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createInterface} from 'node:readline';
import {fileURLToPath} from 'node:url';
import {exportProgress} from './public/core.mjs';
import {importHandler} from './import-store.mjs';

const sample=(id,area,topic='Shapes')=>({id,area,topic,title:id,source:'Sample',kind:'past',term:'Spring',questions:[{id:'one',section:'Basics',prompt:'Which is round?',choices:['Circle','Square'],answer:1,acceptedAnswers:[1],explanation:'A circle is round.'}]});
function archive(rows){
 return execFileSync('python3',['-I','-c',`import sys,json,io,zipfile
out=io.BytesIO()
with zipfile.ZipFile(out,'w',zipfile.ZIP_DEFLATED) as z:
 for i,row in enumerate(json.load(sys.stdin)):
  z.writestr(('' if not i else f'folder/{i}/')+'set.json',json.dumps(row))
 z.writestr('notes.txt','Ignored')
sys.stdout.buffer.write(out.getvalue())`],{input:JSON.stringify(rows)});
}
const owner='owner@example.test', origin='https://practice.example.test';
const headers={'tailscale-user-login':owner,origin,'content-type':'application/json'};
test('import storage cannot share the progress path',async()=>{
 const file=join(tmpdir(),'practice-test-progress.json');
 await assert.rejects(importHandler({file,owner,origin,reserved:[file],bank:[],publish(){}}),/separate import file/);
});
async function server(t,configured=false){
 const dir=await mkdtemp(join(tmpdir(),'practice-import-')), sets=join(dir,'sets'),file=join(dir,'imports.json');
 const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>!k.startsWith('PRACTICE_')));
 Object.assign(env,{PORT:'0',PRACTICE_SETS_DIR:sets,PRACTICE_SYNC_FILE:join(dir,'progress.json'),PRACTICE_SYNC_OWNER:owner,PRACTICE_SYNC_ORIGIN:origin,PRACTICE_IMPORT_FILE:file});
 await mkdir(sets);
 if(configured){
  await mkdir(join(sets,'first'));
  await writeFile(join(sets,'first','set.json'),JSON.stringify(sample('first','Math')));
  env.PRACTICE_IMPORT_CONFIG=join(dir,'config.json');
  await writeFile(env.PRACTICE_IMPORT_CONFIG,JSON.stringify({areas:['Science'],aliases:{Physics:'Science'}}));
 }
 let child,url;
 async function stop(){if(child?.exitCode===null){const done=once(child,'exit');child.kill();await done;}}
 t.after(async()=>{await stop();await rm(dir,{recursive:true,force:true});});
 async function restart(){
  await stop();
  child=spawn(process.execPath,[fileURLToPath(new URL('./server.mjs',import.meta.url))],{env,stdio:['ignore','pipe','inherit']});
  [url]=await Promise.race([once(createInterface({input:child.stdout}),'line'),once(child,'exit').then(()=>{throw Error('Server failed');})]);
 }
 await restart();
 const get=(path,auth=headers)=>fetch(url+'/api/'+path,{headers:auth});
 const post=(path,body,auth=headers)=>fetch(url+'/api/'+path,{method:'POST',headers:auth,body:Buffer.isBuffer(body)?body:JSON.stringify(body)});
 async function json(response){const r=await response;assert.equal(r.status,200);return r.json();}
 return {file,restart,get,post,json,preview:value=>json(post('import',value,Buffer.isBuffer(value)?{...headers,'content-type':'application/zip'}:headers)),register:(token,choices=[])=>json(post('import/register',{token,choices}))};
}

test('owner confirms a mixed ZIP, preserving progress and refreshing live catalog and sync',async t=>{
 const {file,restart,get,post,json,preview,register}=await server(t,true);
 const original=await json(post('progress',{changes:[['first','one',{pick:2}]]}));
 const zip=archive([sample('a','Math'),sample('b','Physics','Light'),sample('c','Other'),sample('d','Other','Lines'),sample('e','Unmapped'),sample('first','Math'),sample('a','Science'),{id:'incomplete'}]);
 const result=await preview(zip);
 assert.deepEqual(result.groups,['Other','Unmapped']);
 assert.equal(result.duplicate,2);assert.equal(result.invalid,1);
 assert.equal((await json(get('catalog'))).length,1);
 assert.equal((await post('import/register',{token:result.token,choices:['Math']},{...headers,origin:'https://other.example.test'})).status,403);
 const done=await register(result.token,['Math','Unknown']);
 assert.deepEqual(done,{added:4,unresolved:1,duplicate:2,invalid:1});
 assert.deepEqual(await json(get('progress')),original);
 const catalog=await json(get('catalog'));
 assert.deepEqual(catalog.map(s=>[s.id,s.area,s.course]),[['first','Math','Shapes'],['a','Math','Shapes'],['b','Science','Light'],['c','Math','Shapes'],['d','Math','Lines']]);
 assert.deepEqual((await json(get('set?id=b'))).questions,sample('b').questions);
 assert.equal((await post('progress',{changes:[['e','one',{pick:1}]]})).status,400);
 const saved=await json(post('progress',{changes:[['b','one',{pick:1}]]}));
 assert.deepEqual(saved.b.one,{pick:1});assert.deepEqual(saved.first,original.first);
 assert.equal((await stat(file)).mode&0o777,0o600);
 assert.equal(JSON.parse(await readFile(file,'utf8')).length,4);
 await restart();assert.deepEqual(await json(get('catalog')),catalog);assert.deepEqual(await json(get('progress')),saved);
 assert.equal((await preview(zip)).duplicate,6);
});

test('empty library, access checks, invalid formats, General and concurrent duplicate checks',async t=>{
 const {get,post,json,preview,register}=await server(t);
 const row=sample('basic');
 assert.equal((await get('catalog',{})).headers.get('Practice-Import'),null);
 assert.equal((await get('catalog')).headers.get('Practice-Import'),'enabled');
 assert.equal((await get('import',{})).status,403);
 assert.equal((await post('import',row,{...headers,'tailscale-user-login':'reader@example.test'})).status,403);
 assert.equal((await post('import',row,{...headers,origin:''})).status,403);
 assert.equal((await post('import',Buffer.from(exportProgress({})))).status,400);
 assert.equal((await post('import',Buffer.alloc(2*1024*1024+1,32))).status,413);
 const oversized={...row,title:'Sample '.repeat(310000)};
 assert.equal((await post('import',archive([oversized]),{...headers,'content-type':'application/zip'})).status,400);
 assert.equal((await post('import',Buffer.from('not a zip'),{...headers,'content-type':'application/zip'})).status,400);
 assert.equal((await post('import',archive(Array(129).fill(row)),{...headers,'content-type':'application/zip'})).status,400);
 const first=await preview(row), second=await preview(row);
 assert.deepEqual(first.groups,[]);
 const results=await Promise.all([register(first.token),register(second.token)]);
 assert.deepEqual(results.map(r=>r.added).sort(),[0,1]);
 assert.equal(results.find(r=>!r.added).duplicate,1);
 assert.equal((await post('import/register',{token:first.token,choices:[]})).status,409);
 const other=await preview(sample('next','New'));
 assert.deepEqual(other.groups,['New']);
 assert.equal((await register(other.token,[''])).added,1);
 assert.deepEqual((await json(get('catalog'))).map(s=>s.area),[undefined,undefined]);
});
