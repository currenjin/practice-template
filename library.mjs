import {readdir,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
const text=v=>typeof v==='string'&&v.trim();
const id=v=>typeof v==='string'&&/^[a-z0-9][a-z0-9/_-]{0,95}$/.test(v)&&!Object.hasOwn(Object.prototype,v);
export async function loadLibrary(root){
 if(root instanceof URL)root=fileURLToPath(root);
 const sets=[], ids=new Set();
 for(const dir of (await readdir(root,{withFileTypes:true})).filter(x=>x.isDirectory()).sort((a,b)=>a.name.localeCompare(b.name))){
  const file=join(root,dir.name,'set.json');
  const fail=what=>{throw new Error(`${dir.name}/set.json: ${what}`)};
  sets.push(normalizeSet(JSON.parse(await readFile(file,'utf8')),ids,fail));
 }
 return sets;
}
export function normalizeSet(s,ids=new Set(),fail=what=>{throw Error(what)}){
  if(!s||!id(s.id)||!text(s.topic)||!text(s.title)||!Array.isArray(s.questions)||!s.questions.length)fail('invalid set');
  if(s.area!==undefined&&!text(s.area))fail('invalid area');
  if(ids.has(s.id))fail('duplicate set ID'); ids.add(s.id);
  const qids=new Set();
  for(const q of s.questions){
   if(!q||!id(q.id)||qids.has(q.id)||!text(q.prompt)||!text(q.explanation))fail('invalid question or duplicate question ID');
   qids.add(q.id);
   if(!Array.isArray(q.choices)||(q.answer!==null&&q.choices.length<2)||q.choices.length>9||!q.choices.every(text)||new Set(q.choices).size!==q.choices.length)fail('invalid choices');
   const validAnswer=n=>Number.isInteger(n)&&n>=1&&n<=q.choices.length;
   if(q.answer!==null&&!validAnswer(q.answer))fail('invalid answer');
   if(q.acceptedAnswers!==undefined&&(q.answer===null||!Array.isArray(q.acceptedAnswers)||!q.acceptedAnswers.includes(q.answer)||!q.acceptedAnswers.every(validAnswer)))fail('invalid accepted answers');
  }
  return {id:s.id,topic:s.topic,title:s.title,...(s.area ? {area:s.area.trim()} : {}),questions:s.questions.map(({id,prompt,choices,answer,explanation,section,acceptedAnswers})=>({id,prompt,choices,answer,explanation,...(text(section)?{section}:{}),...(acceptedAnswers?{acceptedAnswers}:{})})),...(s.kind==='past'?{kind:'past'}:{}),...(text(s.term)?{term:s.term}:{}),...(text(s.source)?{source:s.source}:{})};
}
