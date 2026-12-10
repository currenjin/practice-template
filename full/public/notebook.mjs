import {bindLanguage,ui} from './language.mjs';
import {bindTheme} from './core.mjs';
bindTheme();
const el=id=>document.getElementById(id);
const key='knou.notebook.draft.v1', url='/api/notebook';
const text=el('text'),title=el('title');
let currentStatus=()=>ui('불러오는 중…','Loading…');
const status=(ko,en)=>{currentStatus=()=>ui(ko,en);el('status').textContent=currentStatus();};
bindLanguage(()=>ui('학습 노트','Study notes'),()=>{el('status').textContent=currentStatus();if(doc){tabs();for(const item of text.querySelectorAll('.task'))item.setAttribute('aria-label',ui('체크 항목','Checklist item'));}});
let doc,active,remote,timer,busy=false,dirty=false;
const selected=()=>doc.notes.find(n=>n.id===active);
const marker='\u001eKNOU/1:';
const tags=['b','i','u'];
let bookmark,escapeTab=false;
function encode(runs){
  const plain=runs.map(r=>r[1]).join('');
  return runs.some(r=>r[0])||plain.startsWith(marker)?marker+JSON.stringify(runs):plain;
}
function decode(value){
  if(value.startsWith(marker))try{
    const runs=JSON.parse(value.slice(marker.length));
    if(Array.isArray(runs)&&runs.every(r=>Array.isArray(r)&&r.length===2&&Number.isInteger(r[0])&&r[0]>=0&&r[0]<8&&typeof r[1]==='string')&&encode(runs)===value)return runs;
  }catch{}
  return [[0,value]];
}
function show(value){
  bookmark=null;escapeTab=false;text.replaceChildren();
  for(const [mask,s] of decode(value)){
    let node=document.createTextNode(s);
    tags.forEach((tag,i)=>{if(mask&(1<<i)){const parent=document.createElement(tag);parent.append(node);node=parent;}});
    text.append(node);
  }
  decorate();
}
function beforeNode(node){const r=document.createRange();r.selectNodeContents(text);r.setEndBefore(node);return r.toString().length;}
function decorate(){
  const matches=[...text.textContent.matchAll(/^([ \t]*)- \[([ xX])\](?=[ \t]|$)/gm)];
  const boxes=[...text.querySelectorAll('.task')];
  const start=m=>m.index+m[1].length;
  if(matches.length===boxes.length&&matches.every((m,i)=>beforeNode(boxes[i])===start(m)&&boxes[i].textContent===m[0].slice(m[1].length)))return;
  const r=current(),a=r&&rangeStart(r),b=r&&a+r.toString().length;
  for(const box of boxes)box.replaceWith(...box.childNodes);
  for(const m of matches.reverse()){
    const at=start(m),range=offsets(at,at+5),box=document.createElement('span');
    box.className='task';box.contentEditable='false';box.tabIndex=0;box.setAttribute('role','checkbox');
    box.setAttribute('aria-checked',String(m[2]!==' '));box.setAttribute('aria-label',ui('체크 항목','Checklist item'));
    box.append(range.extractContents());range.insertNode(box);
  }
  if(r)select(offsets(a,b));
}
function rangeStart(r){const before=r.cloneRange();before.selectNodeContents(text);before.setEnd(r.startContainer,r.startOffset);return before.toString().length;}
function toggle(box){
  checkpoint();
  const w=document.createTreeWalker(box,NodeFilter.SHOW_TEXT);let at=3;
  while(w.nextNode()){const n=w.currentNode;if(at<n.length){const checked=n.data[at]===' ';n.replaceData(at,1,checked?'x':' ');box.setAttribute('aria-checked',String(checked));commit();return;}at-=n.length;}
}
text.onmousedown=e=>{if(e.target.closest('.task'))e.preventDefault();};
text.onclick=e=>{const box=e.target.closest('.task');if(box&&!composing)toggle(box);};
function capture(){
  const runs=[];
  function append(mask,s){if(!s)return;const last=runs.at(-1);if(last?.[0]===mask)last[1]+=s;else runs.push([mask,s]);}
  function walk(node,mask){
    if(node.nodeType===3){append(mask,node.data);return;}
    const tag=node.localName;
    if(tag==='br'){if(node.nextSibling||node.previousSibling)append(mask,'\n');return;}
    if(node!==text&&(tag==='div'||tag==='p')&&node.previousSibling)append(mask,'\n');
    const i=tags.indexOf(tag);if(i>=0)mask|=1<<i;
    for(const child of node.childNodes)walk(child,mask);
  }
  walk(text,0);return encode(runs);
}
function tabs(){
  const q=el('search').value.trim().toLowerCase();
  const notes=doc.notes.filter(n=>!q||n.title.toLowerCase().includes(q)||decode(n.text).map(r=>r[1]).join('').toLowerCase().includes(q));
  el('empty').hidden=!q||notes.length>0;
  el('tabs').replaceChildren(...notes.map(n=>{
    const b=document.createElement('button');b.textContent=n.title||ui('제목 없음','Untitled');b.setAttribute('aria-current',String(n.id===active));
    b.onclick=()=>{active=n.id;render();};return b;
  }));
}
function render(){tabs();const n=selected();el('editor').hidden=!n;if(n){title.value=n.title;show(n.text);}}
function persist(){try{localStorage.setItem(key,JSON.stringify(doc));return true;}catch{status('기기 초안을 저장하지 못했습니다. 이 창을 닫지 마세요.','Could not save the local draft. Keep this window open.');return false;}}
function conflict(server){remote=server;el('merge').hidden=false;status('다른 기기의 변경이 있습니다. 내 수정본을 확인한 뒤 두 사본을 보관하세요.','Another device made changes. Review your edits, then keep both copies.');}
function changed(){dirty=true;if(persist()&&!remote)status('저장 대기 중…','Waiting to save…');clearTimeout(timer);if(!remote)timer=setTimeout(save,500);}
async function save(){
  if(busy||remote||!dirty)return;busy=true;dirty=false;el('retry').hidden=true;status('저장 중…','Saving…');let ok=false;
  try{const r=await fetch(url,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(doc)});
    if(r.status===409){dirty=true;conflict(await r.json());return;}
    if(!r.ok)throw Error(String(r.status));doc.revision=(await r.json()).revision;
    if(dirty)persist();else{localStorage.removeItem(key);status('저장됨','Saved');}ok=true;
  }catch(e){dirty=true;status(`저장 실패 (${e.message}). 수정본은 이 창에 남아 있습니다.`,`Save failed (${e.message}). Your edits are still in this window.`);el('retry').hidden=false;}
  finally{busy=false;if(ok&&dirty)void save();}
}
el('merge').onclick=()=>{const merged=structuredClone(remote);for(const n of doc.notes){const other=merged.notes.find(x=>x.id===n.id);if(!other)merged.notes.push(n);else if(other.title!==n.title||other.text!==n.text){const copy={...n,id:crypto.randomUUID(),title:n.title.slice(0,154)+ui(' (수정본)',' (edited copy)')};merged.notes.push(copy);if(active===n.id)active=copy.id;}}doc=merged;remote=null;el('merge').hidden=true;render();changed();};
el('add').onclick=()=>{const n={id:crypto.randomUUID(),title:'',text:''};doc.notes.push(n);active=n.id;render();changed();title.focus();};
title.oninput=()=>{selected().title=title.value;tabs();changed();};
el('search').oninput=tabs;
const histories=new WeakMap(),historyLimit=100;
function history(){
  const note=selected();
  if(!histories.has(note))histories.set(note,{undo:[],redo:[],before:null});
  return histories.get(note);
}
function selectionOffsets(){const r=current();if(r){const a=rangeStart(r);return [a,a+r.toString().length];}}
function checkpoint(){history().before=selectionOffsets();}
function updateBody(value){selected().text=value;if(el('search').value)tabs();changed();}
function commit(){
  decorate();const value=capture(),h=history();
  if(value!==selected().text){
    h.undo.push({value:selected().text,range:h.before});
    if(h.undo.length>historyLimit)h.undo.shift();
    h.redo.length=0;updateBody(value);
  }
  h.before=null;
}
function restore(redo){
  const h=history(),next=(redo?h.redo:h.undo).pop();if(!next)return;
  (redo?h.undo:h.redo).push({value:selected().text,range:selectionOffsets()});
  show(next.value);text.focus();select(offsets(...(next.range||[0])));
  h.before=null;updateBody(next.value);
}
let composing=false;
text.addEventListener('compositionstart',()=>{checkpoint();composing=true;});
text.addEventListener('compositionend',()=>{composing=false;commit();});
text.oninput=e=>{if(!composing&&!e.isComposing)commit();};
function current(){const s=getSelection();if(s.rangeCount&&text.contains(s.anchorNode)&&text.contains(s.focusNode))return s.getRangeAt(0);}
function remember(){const r=current();if(r)bookmark=r.cloneRange();}
document.addEventListener('selectionchange',remember);
function select(r){const s=getSelection();s.removeAllRanges();s.addRange(r);remember();}
el('tools').onpointerdown=e=>{remember();e.preventDefault();};
function point(offset){const w=document.createTreeWalker(text,NodeFilter.SHOW_TEXT);while(w.nextNode()){const n=w.currentNode;if(offset<=n.length){const box=n.parentElement.closest('.task');if(box){const index=Array.prototype.indexOf.call(box.parentNode.childNodes,box);return [box.parentNode,index+(offset>0?1:0)];}return [n,offset];}offset-=n.length;}return [text,text.childNodes.length];}
function offsets(a,b=a){const r=document.createRange();r.setStart(...point(a));r.setEnd(...point(b));return r;}
const listPrefix=/^([ \t]*)(- \[[ xX]\]|[-*+•]|\d+\.)(?:[ \t]+|$)/;
function lineEnd(s,start){const i=s.indexOf('\n',start);return i<0?s.length:i;}
function prefix(action,subtree=false){
  const r=current();if(!r)return;
  checkpoint();
  const before=r.cloneRange();before.selectNodeContents(text);before.setEnd(r.startContainer,r.startOffset);
  let a=before.toString().length,b=a+r.toString().length;
  const s=text.textContent,starts=[s.slice(0,a).lastIndexOf('\n')+1];
  for(let i=a;i<b-1;i++)if(s[i]==='\n')starts.push(i+1);
  const backwards=!r.collapsed&&getSelection().focusNode===r.startContainer&&getSelection().focusOffset===r.startOffset;
  if(subtree&&r.collapsed){
    const first=starts[0],end=lineEnd(s,first),parent=listPrefix.exec(s.slice(first,end));
    const depth=m=>m[1].replaceAll('\t','  ').length;
    for(let at=end+1;parent&&at<s.length;){
      const next=lineEnd(s,at),child=listPrefix.exec(s.slice(at,next));
      if(!child||depth(child)<=depth(parent))break;
      starts.push(at);at=next+1;
    }
    if(parent&&action==='outdent'&&!depth(parent))return;
  }
  // Edit text boundaries without snapping into a noneditable marker.
  const width=ws=>ws.replaceAll('\t','  ').length;
  const step=subtree&&action==='outdent'?starts.reduce((n,at)=>Math.min(n,width(s.slice(at).match(/^[ \t]*/)[0])),2):2;
  if(!step)return;
  for(const box of text.querySelectorAll('.task'))box.replaceWith(...box.childNodes);
  for(let at of starts.reverse()){
    const rest=s.slice(at);
    let cut=0,columns=0;
    if(action==='outdent')while(columns<step&&(rest[cut]===' '||rest[cut]==='\t'))columns+=width(rest[cut++]);
    const insert=action==='indent'?'  ':action==='check'?'- [ ] ':' '.repeat(Math.max(0,columns-step));
    if(action==='check')at+=rest.match(/^[ \t]*/)[0].length;
    if(!cut&&!insert)continue;
    const edit=offsets(at,at+cut);edit.deleteContents();if(insert)edit.insertNode(document.createTextNode(insert));
    const move=p=>p<at?p:Math.max(at,p-cut)+insert.length;a=move(a);b=move(b);
  }
  decorate();select(offsets(a,b));
  if(backwards)getSelection().setBaseAndExtent(...point(b),...point(a));
  commit();
}
const formats={b:'bold',i:'italic',u:'underline'};
function format(cmd){
  const r=current();if(!r)return;
  checkpoint();
  if(r.collapsed){document.execCommand('styleWithCSS',false,false);document.execCommand(cmd);remember();return;}
  const before=r.cloneRange();before.selectNodeContents(text);before.setEnd(r.startContainer,r.startOffset);
  const a=before.toString().length,b=a+r.toString().length,bit=1<<Object.values(formats).indexOf(cmd);
  let pos=0;const pieces=[];
  for(const [mask,s] of decode(capture())){
    const left=Math.max(0,a-pos),right=Math.max(0,b-pos);
    pieces.push([mask,s.slice(0,left),false],[mask,s.slice(left,right),true],[mask,s.slice(right),false]);pos+=s.length;
  }
  const clear=pieces.every(([mask,s,inside])=>!inside||!s||(mask&bit));
  show(encode(pieces.filter(p=>p[1]).map(([mask,s,inside])=>[inside?(clear?mask&~bit:mask|bit):mask,s])));
  select(offsets(a,b));commit();
}
el('tools').onclick=e=>{const id=e.target.closest('button')?.id;if(!id)return;const r=bookmark;text.focus();if(r)select(r);if(Object.values(formats).includes(id))format(id);else prefix(id);};
text.onkeydown=e=>{
  if(composing||e.isComposing||e.keyCode===229||['Shift','Control','Alt','Meta'].includes(e.key))return;
  if((e.metaKey||e.ctrlKey)&&!e.altKey){
    const k=e.key.toLowerCase();
    if(k==='z'||(k==='y'&&e.ctrlKey&&!e.shiftKey)){e.preventDefault();restore(k==='y'||e.shiftKey);return;}
  }
  if(e.target.closest('.task')){if(e.key===' '||e.key==='Enter'){e.preventDefault();toggle(e.target.closest('.task'));}return;}
  if(e.key==='Escape'){escapeTab=true;return;}
  if(e.key==='Tab'&&!escapeTab&&!e.ctrlKey&&!e.metaKey&&!e.altKey){e.preventDefault();prefix(e.shiftKey?'outdent':'indent',true);}
  const cmd=formats[e.key.toLowerCase()];if(cmd&&(e.metaKey||e.ctrlKey)&&!e.altKey&&!e.shiftKey){e.preventDefault();format(cmd);}
  escapeTab=false;
};
function insertLiteral(s){const r=current();if(!r)return;r.deleteContents();const n=document.createTextNode(s);r.insertNode(n);r.setStart(n,n.length);r.collapse(true);select(r);commit();}
text.onpaste=e=>{e.preventDefault();checkpoint();insertLiteral(e.clipboardData.getData('text/plain'));};
text.ondrop=e=>e.preventDefault();
text.onbeforeinput=e=>{
  if(!composing&&!e.isComposing)checkpoint();
  if(composing||e.isComposing||!e.cancelable||!['insertParagraph','insertLineBreak'].includes(e.inputType))return;
  const r=current();if(!r)return;
  e.preventDefault();
  if(e.inputType==='insertParagraph'&&r.collapsed){
    const s=text.textContent,at=rangeStart(r),start=s.slice(0,at).lastIndexOf('\n')+1,end=lineEnd(s,start);
    const line=s.slice(start,end),m=listPrefix.exec(line);
    if(m&&line.length===m[0].length){select(offsets(start,end));insertLiteral('');return;}
    if(m&&at>=start+m[0].length){
      const next=m[2].startsWith('- [')?'- [ ]':/^\d/.test(m[2])?`${BigInt(m[2].slice(0,-1))+1n}.`:m[2];
      insertLiteral('\n'+m[1]+next+' ');return;
    }
  }
  insertLiteral('\n');
};
async function load(){try{const r=await fetch(url);if(!r.ok)throw Error(String(r.status));const server=await r.json(),raw=localStorage.getItem(key);doc=raw?JSON.parse(raw):server;active=doc.notes[0]?.id;render();el('book').hidden=false;el('retry').hidden=true;
  if(raw&&JSON.stringify(doc.notes)!==JSON.stringify(server.notes)){dirty=true;if(doc.revision!==server.revision)conflict(server);else changed();}else{doc=server;localStorage.removeItem(key);status('저장됨','Saved');}
}catch(e){status(`노트를 열지 못했습니다 (${e.message}).`,`Could not open notes (${e.message}).`);el('retry').hidden=false;}}
el('retry').onclick=()=>el('book').hidden?load():save();void load();
