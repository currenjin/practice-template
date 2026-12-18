import {lstat, readFile, writeFile, rename, unlink} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {isAbsolute} from 'node:path';
import {baseSetId} from './public/core.mjs';

const limit=1024*1024;
const plain=x=>Boolean(x)&&typeof x==='object'&&!Array.isArray(x);

export function progressHandler({file,origin,owner,bank}) {
 if(!file||!isAbsolute(file)||!origin||!owner)return null;
 const sets=new Map();
 let indexed=0;
 let queue=Promise.resolve();
 async function load(){
  let meta;
  try{meta=await lstat(file);}catch(e){if(e.code==='ENOENT')return {};throw e;}
  if(!meta.isFile()||meta.size>limit||(meta.mode&0o077))throw Error('Invalid progress file');
  const value=JSON.parse(await readFile(file,'utf8'));
  if(!plain(value))throw Error('Invalid progress file');
  return value;
 }
 function validate(body){
  // Imports append to the live bank without replacing the progress write queue.
  while(indexed<bank.length){
   const s=bank[indexed++];
   sets.set(s.id,new Map(s.questions.map(q=>[q.id,q.answer===null?1:q.choices.length])));
  }
  if(!plain(body)||Object.keys(body).some(k=>!['changes','seed'].includes(k))||('seed' in body&&typeof body.seed!=='boolean')||!Array.isArray(body.changes)||body.changes.length>4000)throw Error('Invalid request');
  return body.changes.map(op=>{
   if(!Array.isArray(op)||op.length!==3)throw Error('Invalid operation');
   const [id,key,value]=op,q=typeof id==='string'&&(sets.get(id)??sets.get(baseSetId(id)));
   if(!q||typeof key!=='string')throw Error('Invalid set');
   if(key==='$current'&&q.has(value)||key==='$view'&&['single','scroll'].includes(value))return op;
   if(!q.has(key)||!plain(value)||Object.keys(value).some(k=>!['pick','unknown','flag'].includes(k)))throw Error('Invalid record');
   const {pick,unknown,flag}=value;
   if(pick!=null&&(!Number.isInteger(pick)||pick<1||pick>q.get(key)||unknown)||[unknown,flag].some(v=>v!==undefined&&typeof v!=='boolean'))throw Error('Invalid answer');
   return op;
  });
 }
 return async (req,res,headers)=>{
  const reply=(status,value)=>res.writeHead(status,{...headers,'Content-Type':'application/json; charset=utf-8'}).end(JSON.stringify(value));
  // Trust Serve's identity only behind the loopback listener.
  if(req.headers['tailscale-user-login']!==owner)return reply(403,{});
  if(req.method==='GET'){
   try{await queue;return reply(200,await load());}catch{return reply(500,{});}
  }
  if(req.method!=='POST')return reply(405,{});
  if(req.headers.origin!==origin||req.headers['content-type']!=='application/json')return reply(403,{});
  let size=0,chunks=[];
  try{for await(const chunk of req){size+=chunk.length;if(size>limit){reply(413,{});return;}chunks.push(chunk);}}catch{return;}
  let body,changes;
  try{body=JSON.parse(Buffer.concat(chunks).toString('utf8'));changes=validate(body);}catch{return reply(400,{});}
  const transaction=queue.then(async()=>{
   const data=await load();let changed=false;
   for(const [id,key,value] of changes){
    const current=data[id]??={};
    if(body.seed&&Object.hasOwn(current,key))continue;
    current[key]=value;changed=true;
   }
   if(changed){
    const payload=JSON.stringify(data);
    if(Buffer.byteLength(payload)>limit)throw Error('Progress limit');
    const tmp=`${file}.${randomUUID()}.tmp`;
    try{await writeFile(tmp,payload,{mode:0o600,flag:'wx'});await rename(tmp,file);}finally{await unlink(tmp).catch(()=>{});}
   }
   return data;
  });
  queue=transaction.catch(()=>{});
  try{return reply(200,await transaction);}catch{return reply(500,{});}
 };
}
