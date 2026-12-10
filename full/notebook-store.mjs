import {open,readFile,rename,rm} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
const limit=2*1024*1024;
let queue=Promise.resolve();
function valid(doc){
  if(!Number.isSafeInteger(doc?.revision)||doc.revision<0||!Array.isArray(doc.notes)||doc.notes.length>256)return false;
  const ids=new Set();
  return doc.notes.every(n=>n && typeof n.id==='string' && /^[\w-]{1,80}$/.test(n.id) && !ids.has(n.id) && ids.add(n.id) && typeof n.title==='string' && n.title.length<=160 && typeof n.text==='string' && n.text.length<=200000 && Object.keys(n).length===3);
}
async function load(file){
  try{const d=JSON.parse(await readFile(file,'utf8'));if(!valid(d))throw Error();return d;}
  catch(e){if(e.code==='ENOENT')return {revision:0,notes:[]};throw e;}
}
async function commit(file,doc){
  const current=await load(file);
  if(doc.revision!==current.revision)return [409,current];
  const next={revision:current.revision+1,notes:doc.notes};
  const tmp=file+'.'+randomUUID();
  const handle=await open(tmp,'wx',0o600);
  try{try{await handle.writeFile(JSON.stringify(next));await handle.sync();}finally{await handle.close();}await rename(tmp,file);}finally{await rm(tmp,{force:true});}
  return [200,next];
}
export async function notebook(req,res,headers){
  const {PRACTICE_SYNC_OWNER:owner,PRACTICE_SYNC_ORIGIN:origin,PRACTICE_NOTEBOOK_FILE:file}=process.env;
  const send=(status,doc)=>res.writeHead(status,{...headers,'Content-Type':'application/json'}).end(JSON.stringify(doc));
  try{
    if(!owner||req.headers['tailscale-user-login']!==owner)return send(403);
    if(!file)return send(503);
    if(req.method==='GET')return send(200,await load(file));
    if(req.method!=='PUT')return send(405);
    const site=req.headers['sec-fetch-site'];
    if(!origin||req.headers.origin!==origin||(site!==undefined&&site!=='same-origin'))return send(403);
    if(req.headers['content-type']?.split(';')[0]!=='application/json')return send(415);
    const chunks=[];let size=0;
    for await(const chunk of req){size+=chunk.length;if(size>limit)return send(413);chunks.push(chunk);}
    let doc;try{doc=JSON.parse(Buffer.concat(chunks));}catch{return send(400);}
    if(!valid(doc))return send(400);
    const task=queue.then(()=>commit(file,doc));queue=task.catch(()=>{});
    return send(...await task);
  }catch{return send(503);}
}
