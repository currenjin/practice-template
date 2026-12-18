import {execFile} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {lstat,readFile,writeFile,rename,unlink} from 'node:fs/promises';
import {isAbsolute,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {normalizeSet} from '../library.mjs';

const MiB=1024*1024, storeLimit=32*MiB;
const decode=bytes=>JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
const helper=fileURLToPath(new URL('./read-sets.py',import.meta.url));
async function members(bytes){
 const output=await new Promise((resolve,reject)=>{
  const child=execFile('python3',['-I',helper],{encoding:'buffer',maxBuffer:8*MiB+512,timeout:10000},
   (error,stdout)=>error?reject(error):resolve(stdout));
  child.stdin.on('error',reject);
  child.stdin.end(bytes);
 });
 const files=[];
 for(let i=0;i<output.length;){
  const size=output.readUInt32BE(i);i+=4;
  if(i+size>output.length)throw Error('Incomplete member');
  files.push(output.subarray(i,i+size));i+=size;
 }
 return files;
}
async function load(file,ids){
 let meta;
 try{meta=await lstat(file);}catch(e){if(e.code==='ENOENT')return [];throw e;}
 if(!meta.isFile()||meta.size>storeLimit||(meta.mode&0o077))throw Error('Invalid import file');
 return decode(await readFile(file)).map(s=>normalizeSet(s,ids));
}
async function save(file,sets){
 const payload=JSON.stringify(sets);
 if(Buffer.byteLength(payload)>storeLimit)throw Error('Import store full');
 const tmp=`${file}.${randomUUID()}.tmp`;
 try{await writeFile(tmp,payload,{mode:0o600,flag:'wx'});await rename(tmp,file);}
 finally{await unlink(tmp).catch(()=>{});}
}

export async function importHandler({file,config,owner,origin,bank,publish,reserved=[]}){
 if(!file||!owner||!origin)return null;
 if(!isAbsolute(file))throw Error('Expected absolute import file');
 if([...reserved,config].some(path=>path&&resolve(path)===resolve(file)))throw Error('Use a separate import file');
 const ids=new Set(bank.map(s=>s.id));
 let stored=await load(file,ids);
 const {areas=[],aliases={}}=config?decode(await readFile(config)):{};
 const name=s=>typeof s==='string'&&s.length>0&&s.trim()===s;
 if(!Array.isArray(areas)||!areas.every(name)||!aliases||typeof aliases!=='object'||Array.isArray(aliases))throw Error('Invalid import configuration');
 const destinations=new Set(['',...areas,...bank.map(s=>s.area??''),...stored.map(s=>s.area??'')]);
 const routes=new Map(Object.entries(aliases));
 for(const [from,to] of routes)if(!name(from)||!destinations.has(to))throw Error('Invalid area alias');
 publish(stored);
 const pending=new Map();
 function review(files){
  const rows=[],groups=[],seen=new Set();
  let duplicate=0,invalid=0;
  for(const bytes of files){
   let set;
   try{
    const raw=decode(bytes);
    if(raw?.progress!==undefined)throw Error('Not a set');
    set=normalizeSet(raw);
    encodeURIComponent(set.topic);encodeURIComponent(set.area??'');
   }catch{invalid++;continue;}
   if(ids.has(set.id)||seen.has(set.id)){duplicate++;continue;}
   seen.add(set.id);
   const source=set.area??null;
   const area=destinations.has(source)?source:routes.get(source)??(source===null&&destinations.size===1?'':undefined);
   if(area===undefined&&!groups.includes(source))groups.push(source);
   rows.push({set,area,group:groups.indexOf(source)});
  }
  if(!rows.length&&!duplicate)throw Error('No valid sets');
  const token=randomUUID();
  if(rows.length){
   if(pending.size>=2)pending.delete(pending.keys().next().value);
   pending.set(token,{rows,duplicate,invalid,expires:Date.now()+600000});
  }
  return {token,groups,areas:[...destinations],duplicate,invalid,ready:rows.filter(r=>r.area!==undefined).length,groupCounts:groups.map((_,i)=>rows.filter(r=>r.group===i).length)};
 }
 async function register({rows,duplicate,invalid},choices){
  const additions=[];
  let unresolved=0;
  for(const row of rows){
   const area=row.area??choices[row.group];
   if(ids.has(row.set.id)){duplicate++;continue;}
   if(!destinations.has(area)){unresolved++;continue;}
   additions.push({...row.set,area:area||undefined});
  }
  if(additions.length){
   const next=stored.concat(additions);
   await save(file,next);
   stored=next;
   for(const s of additions)ids.add(s.id);
   publish(additions);
  }
  return {added:additions.length,duplicate,invalid,unresolved};
 }
 let queue=Promise.resolve();
 return async(req,res,headers)=>{
  const reply=(code,value={})=>res.writeHead(code,{...headers,'Content-Type':'application/json'}).end(JSON.stringify(value));
  if(req.headers['tailscale-user-login']!==owner)return reply(403);
  const confirming=req.url==='/api/import/register';

  if(req.method!=='POST')return reply(405);
  if(req.headers.origin!==origin)return reply(403);
  const zip=!confirming&&req.headers['content-type']==='application/zip';
  if(!zip&&req.headers['content-type']!=='application/json')return reply(415);
  const limit=confirming?65536:zip?4*MiB:2*MiB;
  let size=0;
  const chunks=[];
  try{
   for await(const chunk of req){size+=chunk.length;if(size>limit)return reply(413);chunks.push(chunk);}
   const bytes=Buffer.concat(chunks);
   if(!confirming)return reply(200,review(zip?await members(bytes):[bytes]));
   const {token,choices}=decode(bytes);
   if(!Array.isArray(choices)||choices.length>128)return reply(400);
   const batch=pending.get(token);
   pending.delete(token);
   if(!batch||Date.now()>=batch.expires)return reply(409);
   const transaction=queue.then(()=>register(batch,choices));
   queue=transaction.catch(()=>{});
   try{return reply(200,await transaction);}catch{return reply(500);}
  }catch(error){return reply(error.code==='ENOENT'?503:400);}
 };
}
