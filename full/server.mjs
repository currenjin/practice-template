import http from 'node:http';
import {notebook} from './notebook-store.mjs';
import {join} from 'node:path';
import {loadLibrary} from '../library.mjs';
import {tracks} from './public/narration.mjs';
import {readFile} from 'node:fs/promises';
import {progressHandler} from './progress-store.mjs';
import {importHandler} from './import-store.mjs';
const encode = value => value.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])).replace(/\r?\n/g,'<br>');
const bankEntry=({topic,...s})=>({kind:'exercise',term:'',...s,course:topic,questions:s.questions.map(q=>({section:'',...q,prompt:encode(q.prompt),choices:q.choices.map(encode),explanation:encode(q.explanation)}))});
export async function loadBank(){
  return (await loadLibrary(process.env.PRACTICE_SETS_DIR || new URL('../sets/',import.meta.url))).map(bankEntry);
}
const bank = await loadBank();
const setsById = new Map(bank.map(set=>[set.id,set]));
const catalogEntry=({questions,...set})=>({...set,questions:questions.map(({id,answer,acceptedAnswers,choices})=>({id,answer,acceptedAnswers,choices:Array(choices?.length??0).fill(null)}))});
let catalog=JSON.stringify(bank.map(catalogEntry));
const imports=await importHandler({
  file:process.env.PRACTICE_IMPORT_FILE,config:process.env.PRACTICE_IMPORT_CONFIG,
  reserved:[process.env.PRACTICE_SYNC_FILE,process.env.PRACTICE_NOTEBOOK_FILE],
  origin:process.env.PRACTICE_SYNC_ORIGIN,owner:process.env.PRACTICE_SYNC_OWNER,bank,
  publish(rows){
    for(const row of rows){const set=bankEntry(row);bank.push(set);setsById.set(set.id,set);}
    catalog=JSON.stringify(bank.map(catalogEntry));
  }
});
const progress = process.env.PRACTICE_SYNC_FILE ? progressHandler({
  file:process.env.PRACTICE_SYNC_FILE,origin:process.env.PRACTICE_SYNC_ORIGIN,owner:process.env.PRACTICE_SYNC_OWNER,
  bank
}) : null;
const assets = new Map([
  ['/import.mjs',['import.mjs','text/javascript']],
  ['/language.mjs',['language.mjs','text/javascript']],
  ['/notebook',['notebook.html','text/html']], ['/notebook.mjs',['notebook.mjs','text/javascript']], ['/notebook.css',['notebook.css','text/css']],
  ['/', ['index.html','text/html']], ['/style.css',['theme.css','text/css']], ['/app.mjs',['app.mjs','text/javascript']], ['/core.mjs',['core.mjs','text/javascript']], ['/narration.mjs',['narration.mjs','text/javascript']]
]);
const media = new Map(tracks.filter(({file})=>/^[a-z0-9][a-z0-9_-]*\.mp3$/i.test(file)).map(({file})=>[`/media/${file.toLowerCase()}`,file]));
const headers = {'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; media-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'", 'Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow','Cache-Control':'no-store'};
async function narration(req,res,file){
  const dir=process.env.PRACTICE_NARRATION_DIR;
  const path=dir?join(dir,file):file===tracks[0]?.file?process.env.PRACTICE_NARRATION_FILE:null;
  if(!path) return res.writeHead(404,headers).end();
  if(!process.env.PRACTICE_SYNC_OWNER||req.headers['tailscale-user-login']!==process.env.PRACTICE_SYNC_OWNER) return res.writeHead(403,headers).end();
  let bytes;
  try { bytes=await readFile(path); }
  catch { return res.writeHead(503,headers).end(); }
  const response={...headers,'Content-Type':'audio/mpeg','Accept-Ranges':'bytes','Cross-Origin-Resource-Policy':'same-origin'};
  const range=req.headers.range;
  if(!range) return res.writeHead(200,{...response,'Content-Length':bytes.length}).end(req.method==='HEAD'?undefined:bytes);
  const match=/^bytes=(\d*)-(\d*)$/.exec(range);
  const start=match?.[1]?Number(match[1]):Math.max(0,bytes.length-Number(match?.[2]));
  const end=match?.[1]&&match[2]?Math.min(Number(match[2]),bytes.length-1):bytes.length-1;
  if(!match||(!match[1]&&!match[2])||!Number.isSafeInteger(start)||start>end) return res.writeHead(416,{...response,'Content-Range':`bytes */${bytes.length}`}).end();
  return res.writeHead(206,{...response,'Content-Length':end-start+1,'Content-Range':`bytes ${start}-${end}/${bytes.length}`}).end(req.method==='HEAD'?undefined:bytes.subarray(start,end+1));
}
function json(req,res,data){
  res.writeHead(200,{...headers,'Content-Type':'application/json; charset=utf-8','Content-Length':Buffer.byteLength(data)}).end(req.method==='HEAD'?undefined:data);
}
http.createServer(async (req,res)=>{
  if(imports&&(req.url==='/api/import'||req.url==='/api/import/register')){await imports(req,res,headers);return;}
  if(req.url==='/api/notebook'){await notebook(req,res,headers);return;}
  if(req.url.split('?')[0]==='/notebook' && (!process.env.PRACTICE_SYNC_OWNER || req.headers['tailscale-user-login']!==process.env.PRACTICE_SYNC_OWNER)){res.writeHead(403,headers).end();return;}
  if(progress&&req.url==='/api/progress'){await progress(req,res,headers);return;}
  const item = assets.get(req.url?.split('?')[0]);
  if (!['GET','HEAD'].includes(req.method)) {res.writeHead(405,{...headers,Allow:'GET, HEAD'}).end();return;}
  const parts=req.url.split('?');
  const path=parts.shift();
  if(path==='/bank.json'){json(req,res,JSON.stringify(bank));return;}
  if(path==='/api/catalog'){
    if(imports&&req.headers['tailscale-user-login']===process.env.PRACTICE_SYNC_OWNER)res.setHeader('Practice-Import','enabled');
    json(req,res,catalog);return;
  }
  if(path==='/api/set'){
    const set=setsById.get(new URLSearchParams(parts.join('?')).get('id'));
    if(!set){res.writeHead(404,headers).end();return;}
    json(req,res,JSON.stringify(set));return;
  }
  const file=media.get(req.url?.split('?')[0]);
  if(file){await narration(req,res,file);return;}
  if (!item) {res.writeHead(404,headers).end();return;}
  try {
    const data = await readFile(new URL(`./public/${item[0]}`,import.meta.url));
    res.writeHead(200,{...headers,'Content-Type':`${item[1]}; charset=utf-8`,'Content-Length':data.length}).end(req.method==='HEAD'?undefined:data);
  } catch {res.writeHead(503,headers).end();}
}).listen(Number(process.env.PORT??18318),'127.0.0.1',function(){console.log(`http://127.0.0.1:${this.address().port}`)});
