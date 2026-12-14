import {bindLanguage,ui} from './language.mjs';
import {tracks} from './narration.mjs';
import {catalog,record,summarize,responded,exportProgress,importProgress,roundIds,newRoundId,isCorrect,bindTheme} from './core.mjs';
bindTheme();
const $=id=>document.getElementById(id), main=$('main'), status=$('header-status');
const key='practice-room-standalone:v1';
const enc=x=>String(x).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let data={}, sets=[], set, progressId, index=0, queue=[], phase='home', retry={}, retryResults=false, mode='single';
try {const saved=JSON.parse(localStorage.getItem(key));if(saved&&typeof saved==='object'&&!Array.isArray(saved))data=saved;} catch {}
const journal=key+':sync-op:', seededKey=key+':seeded-v2', migrationKey=key+':migration-v2';
let syncing=false,syncTimer,syncEnabled=true,volatile=new Map(),sequence=0;
const syncKeyForLock=key+':sync-lock';
const actor=crypto.randomUUID?.()??Math.random().toString(36).slice(2);
function readJournal(){
 const rows=new Map(volatile);
 for(let i=0;i<localStorage.length;i++){
  const id=localStorage.key(i);
  if(id?.startsWith(journal)){
   const raw=localStorage.getItem(id);
   if(raw!==null)rows.set(id,JSON.parse(raw));
  }
 }
 return [...rows].sort(([a],[b])=>a.localeCompare(b));
}
function overlay(state,rows){
 for(const [,entry] of rows)for(const [id,k,v] of entry.changes)(state[id]??={})[k]=v;
 return state;
}
try{overlay(data,readJournal());}catch{}
function enqueue(changes,seed=false){
 if(!changes.length)return;
 const id=journal+Date.now()+':'+actor+':'+String(sequence++).padStart(8,'0');
 const entry={seed:seed||(localStorage.getItem(seededKey)!=='1'&&localStorage.getItem(migrationKey)===null),changes};
 try{localStorage.setItem(id,JSON.stringify(entry));}catch{volatile.set(id,entry);}
 clearTimeout(syncTimer);syncTimer=setTimeout(flushProgress,220);
}
function existingChanges(source=data){
 return sets.flatMap(s=>roundIds(s.id,source).flatMap(id=>Object.entries(source[id]??{})
  .filter(([k,v])=>k==='$current'?s.questions.some(q=>q.id===v):k==='$view'?['single','scroll'].includes(v):s.questions.some(q=>q.id===k)&&(responded(v)||v?.flag))
  .map(([k,v])=>[id,k,v])));
}
async function transferProgress(body){
 const r=await fetch('./api/progress',body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(4500)}:{signal:AbortSignal.timeout(4500)});
 if(r.status===403||r.status===404){syncEnabled=false;throw Error('Sync unavailable');}
 if(!r.ok)throw Error('Sync failed');
 return r.json();
}
async function flushProgress(){
 if(!syncEnabled||syncing||!sets.length)return;
 syncing=true;let success=false;
 try{
  const reconcile=async()=>{
   let remote=await transferProgress();
   if(localStorage.getItem(seededKey)!=='1'){
    let snapshot=JSON.parse(localStorage.getItem(migrationKey));
    if(!snapshot){
     const rows=readJournal().filter(([,op])=>op.seed);
     const local=overlay(JSON.parse(localStorage.getItem(key))??data,rows);
     snapshot={ids:rows.map(([id])=>id),changes:existingChanges(local)};
     if(snapshot.changes.length&&localStorage.getItem(key+':before-sync')===null)localStorage.setItem(key+':before-sync',exportProgress(local));
     localStorage.setItem(migrationKey,JSON.stringify(snapshot));
    }
    if(snapshot.changes.length)remote=await transferProgress({seed:true,changes:snapshot.changes});
    for(const id of snapshot.ids){localStorage.removeItem(id);volatile.delete(id);}
    localStorage.setItem(seededKey,'1');
    localStorage.removeItem(migrationKey);
   }
   const rows=readJournal();
   {
    const groups=[];
    for(const row of rows){
     const seed=row[1].seed;
     if(groups.at(-1)?.seed!==seed)groups.push({seed,rows:[]});
     groups.at(-1).rows.push(row);
    }
    for(const group of groups){
     const changes=[...new Map(group.rows.flatMap(([,op])=>op.changes).map(op=>[JSON.stringify(op.slice(0,2)),op])).values()];
     remote=await transferProgress({seed:group.seed,changes});
     for(const [id] of group.rows){localStorage.removeItem(id);volatile.delete(id);}
    }
   }
   data=overlay(remote,readJournal());save();
  };
  if(navigator.locks)await navigator.locks.request(syncKeyForLock,reconcile);else await reconcile();
  if(phase==='home'&&!openingSet&&!document.getElementById('transfer-note')?.textContent&&![...main.querySelectorAll('audio')].some(a=>a.currentSrc))render();
  if(phase==='solve'){
   for(const el of main.querySelectorAll('[data-question]')){
    const answer=input(queue[Number(el.dataset.question)]);
    el.querySelectorAll('[data-choice]').forEach(c=>c.setAttribute('aria-pressed',String(Number(c.dataset.choice)===answer.pick)));
    (el.querySelector('[data-flag]')??main.querySelector('.quiz-nav [data-flag]')).setAttribute('aria-pressed',String(Boolean(answer.unknown)));
     (el.querySelector('[data-study]')??main.querySelector('.quiz-nav [data-study]')).setAttribute('aria-pressed',String(Boolean(answer.flag)));
   }
   $('progress').value=total();$('progress-text').textContent=progressLabel();
   if($('next'))$('next').textContent=nextLabel();
   if($('finish'))$('finish').hidden=!complete();
  }
  status.textContent=readJournal().length?ui('동기화 대기 중',"Sync pending"):ui('기기 간 동기화됨',"Synced across devices");
  success=true;
 }catch{if(syncEnabled)status.textContent=ui('이 브라우저에 저장 · 동기화 대기 중',"Saved locally; sync pending");}
 finally{syncing=false;if(success&&readJournal().length)syncTimer=setTimeout(flushProgress,220);}
}
window.addEventListener('online',flushProgress);
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&phase==='home')flushProgress();});
function save(){try{localStorage.setItem(key,JSON.stringify(data));status.textContent=ui('이 브라우저에 저장',"Saved in this browser");}catch{status.textContent=ui('이 브라우저에서 저장 불가',"Could not save locally");}}
const progressLabel=()=>ui(`${total()} / ${queue.length}문항 응답`,`${total()} / ${queue.length} answered`);
const topicCounts=items=>{const past=items.filter(s=>s.kind==='past').length, practice=items.filter(s=>s.kind==='exercise').length;return ui(`기출 ${past}세트 / 연습 ${practice}세트`,`${past} past / ${practice} practice`);};
const ongoing=()=>data[progressId]??={}, isRetry=()=>phase==='retry';
const input=q=>(isRetry()?retry[q.id]:data[progressId]?.[q.id])||{};
const total=()=>queue.filter(q=>responded(input(q))).length;
const summary=()=>summarize({...set,id:progressId},data);
function remember(i){index=i;if(!isRetry()){ongoing().$current=queue[i].id;save();enqueue([[progressId,'$current',queue[i].id]]);}}
function place(){if(mode==='scroll'&&index>0)$(`q-${index}`).scrollIntoView({block:'start'});else window.scrollTo(0,0);}
function go(i){remember(i);render();place();}
const loadedSets=new Map();
let openingSet=false,initialSync;
async function openSet(id,roundId){
 if(openingSet)return;
 openingSet=true;
 const note=$('set-load-note');
 try{
  if(note)note.textContent=ui('문제를 불러오는 중…',"Loading questions\u2026");
  if(!loadedSets.has(id)){
   const r=await fetch(`./api/set?id=${encodeURIComponent(id)}`,{signal:AbortSignal.timeout(20000)});
   if(!r.ok)throw Error(r.status);
   const value=await r.json();
   if(value.id!==id||!Array.isArray(value.questions)||!value.questions.length)throw Error('Invalid set');
   loadedSets.set(id,value);
  }
  await initialSync;
  start(loadedSets.get(id),roundId);
 }catch{if($('set-load-note'))$('set-load-note').textContent=ui('문제를 불러오지 못했어요. 다시 눌러 주세요.',"Could not load this set. Try again.");}
 finally{openingSet=false;}
}
function start(s,id){set=s;progressId=id;queue=s.questions;phase='solve';retryResults=false;mode=ongoing().$view==='scroll'?'scroll':'single';go(Math.max(0,queue.findIndex(q=>q.id===ongoing().$current)));}
function setEntry(s){
 const rounds=roundIds(s.id,data);
 const progress=id=>{const {answered}=summarize({...s,id},data);return answered?ui(`${answered}개 풂`,`${answered} answered`):ui('풀기',"Start");};
 return `<div class="round-set"><button class="set-button" data-set="${enc(s.id)}"><strong>${enc(s.title)}</strong><span class="muted">${s.term?`${enc(s.term)} / `:''}${s.kind==='past'?ui('기출',"Past exam"):ui('연습문제',"Practice")} / ${ui(`${s.questions.length}문항 / 1회차`,`${s.questions.length} questions / Round 1`)}</span><b>${progress(s.id)}</b></button><div class="round-actions" role="group" aria-label="${enc(s.title)} ${ui('회차','rounds')}">${rounds.slice(1).map((id,i)=>`<button data-set="${enc(s.id)}" data-round="${enc(id)}">${ui(`${i+2}회차`,`Round ${i+2}`)} · ${progress(id)}</button>`).join('')}<button data-new-round="${enc(s.id)}">${ui("새 회차 시작","Start a new round")}</button></div></div>`;
}
const params=new URLSearchParams(location.search);
const courseParam=params.get('course'), areaParam=params.get('area');
const areaQuery=areaParam===null?'':`?area=${encodeURIComponent(areaParam)}`;
const backToAreas=()=>`<a class="back-link" href="./">${ui('영역 선택','Choose an area')}</a>`;
function problemGroup(items,label){
 return `<section class="library-entry" aria-label="${label}"><h2>${label}</h2>${items.length?items.map(setEntry).join(''):'<p class="muted">${ui("아직 등록된 문제가 없어요.","No question sets yet.")}</p>'}</section>`;
}
function library(){
 if(!sets.length)return `<h1>${ui("주제별 문제","Browse topics")}</h1><p class="muted">${ui("아직 등록된 문제가 없어요.","No question sets yet.")}</p>`;
 const areas=[...new Set(sets.map(s=>s.area??''))];
 const hasAreas=areas.some(Boolean);
 const areaLabel=area=>area || ui('일반','General');
 if(hasAreas && areaParam===null && courseParam===null){
  return `<h1>${ui('영역 선택','Choose an area')}</h1><nav class="course-list" aria-label="${ui('영역 목록','Areas')}">${areas.map(area=>`<a class="course-link" href="?area=${encodeURIComponent(area)}"><strong>${enc(areaLabel(area))}</strong></a>`).join('')}</nav>`;
 }
 const scoped=areaParam===null?sets:sets.filter(s=>(s.area??'')===areaParam);
 if(!scoped.length)return `${backToAreas()}<h1>${ui('등록되지 않은 영역','Area not found')}</h1>`;
 const courses=catalog(scoped), current=courses.find(([course])=>course===courseParam);
 if(current){
  const [course,items]=current;
  const audioTracks=tracks.filter(track=>track.topic===course);
  const audio=audioTracks.length?`<section class="library-entry listening" aria-label="${ui("듣기","Listening")}"><h2>${ui("듣기","Listening")}</h2><ul>${audioTracks.map(({title,file,seconds,loop:defaultLoop})=>{
   const loop=loopingNarrations.has(file)?loopingNarrations.get(file):Boolean(defaultLoop);
   return `<li><strong>${enc(title)}</strong> <span class="muted">(${ui(`${Math.floor(seconds/60)}분 ${seconds%60}초`,`${Math.floor(seconds/60)}m ${seconds%60}s`)})</span><audio controls preload="none"${loop?' loop':''} aria-label="${enc(title)}" src="./media/${enc(file.toLowerCase())}"></audio><button type="button" data-narration-loop="${enc(file)}" aria-label="${enc(title)} ${ui('자동반복','repeat')}" aria-pressed="${loop}">${loop?ui('자동반복 켜짐',"Repeat on"):ui('자동반복 꺼짐',"Repeat off")}</button></li>`;
  }).join('')}</ul><p class="muted" id="audio-note" role="status"></p></section>`:'';
  const isRevised=s=>s.title.endsWith(' (개정판)') || s.title.endsWith(' (개편안 v2)') || s.title.endsWith(' (재개편판)');
  const revised=items.filter(isRevised);
  const other=items.filter(s=>!isRevised(s));
  return `<a class="back-link" href="./${areaQuery}">${ui("전체 주제","All topics")}</a><h1>${enc(course)}</h1><p id="set-load-note" class="muted" role="status"></p>${revised.length?problemGroup(revised,ui('개정판 모의시험',"Revised practice exams")):''}${audio}${problemGroup(other.filter(s=>s.kind==='past'),ui('기출문제',"Past exams"))}${problemGroup(other.filter(s=>s.kind==='exercise'),ui('연습문제',"Practice"))}`;
 }
 return `${hasAreas?backToAreas():''}<h1>${areaParam===null?ui("주제별 문제","Browse topics"):enc(areaLabel(areaParam))}</h1><nav class="course-list" aria-label="${ui("주제 목록","Topics")}">${courses.map(([course,items])=>`<a class="course-link" href="${areaQuery?`${areaQuery}&amp;`: '?'}course=${encodeURIComponent(course)}"><strong>${enc(course)}</strong><span>${topicCounts(items)}</span></a>`).join('')}</nav>`;
}
const choiceName=(q,n)=> n ? (q.answerLabel ? 'ABCD'[n-1] : ui(`${n}번`, `Option ${n}`)) : ui('미응답',"Unanswered");
const unknownButton=(q)=>`<button class="unknown-icon" data-flag aria-label="${ui('모름','Not sure')}" aria-keyshortcuts="Alt+," title="${ui('모름','Not sure')} (⌥ + ,)" aria-pressed="${Boolean(input(q).unknown)}"><svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M9 8a3 3 0 1 1 4.4 2.65C12.4 11.16 12 12 12 13"/><path d="M12 17h.01"/></svg></button>`;
const studyButton=q=>`<button class="study-icon" data-study aria-label="${ui('더 공부해야 함','Study later')}" aria-keyshortcuts="Alt+." title="${ui('더 공부해야 함','Study later')} (⌥ + .)" aria-pressed="${Boolean(input(q).flag)}"><svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 6v14M12 6C9 4 6 4 3 5v14c3-1 6-1 9 1 3-2 6-2 9-1V5c-3-1-6-1-9 1Z"/></svg></button>`;
const studyTools=q=>`<div class="study-tools">${unknownButton(q)}${studyButton(q)}</div>`;
function card(q,i){const a=input(q);return `<article class="sheet" id="q-${i}" data-question="${i}"><div class="question-head"><p class="section">${ui('문항','Question')} ${enc(q.id)}</p>${mode==='scroll'?studyTools(q):''}</div><div class="prompt" id="prompt-${i}">${q.prompt}</div><div class="choices" role="group" aria-labelledby="prompt-${i}">${q.answer===null?`<button class="choice self-check" data-choice="1" aria-pressed="${a.pick===1}">${ui("답을 생각했어요","I have an answer")}</button>`:q.choices.map((c,j)=>`<button class="choice" data-choice="${j+1}" aria-label="${choiceName(q,j+1)} ${enc(new DOMParser().parseFromString(c,'text/html').body.textContent.trim()||ui('그림 보기',"Image option"))}" aria-pressed="${a.pick===j+1}"><span class="num">${q.answerLabel?'ABCD'[j]:j+1}</span><div>${q.answerLabel?ui('선택',"Select"):c}</div></button>`).join('')}</div></article>`;}
const complete=()=>total()===queue.length;
const nextLabel=()=>index<queue.length-1?ui('다음',"Next"):complete()?ui('결과 보기',"View results"):ui('미응답 문제로',"Go to unanswered question");
function mapEntries(){
 return queue.map((q,i)=>{
  const a=input(q), current=i===index;
  const state=current?ui('현재 문항',"Current question"):a.unknown?ui('모름',"Not sure"):responded(a)?ui('응답 완료',"Answered"):ui('미응답',"Unanswered");
  return `<button data-jump="${i}" class="${responded(a)?'answered':''}" ${current?'aria-current="step"':''} aria-label="${ui('문항','Question')} ${i+1}, ${state}${a.flag?ui(', 더 공부해야 함',', study later'):''}">${i+1}</button>`;
 }).join('');
}
function solver(){
 const icon=mode==='single'?'<path d="M4 5h16M4 12h16M4 19h16"/>':'<rect x="5" y="4" width="14" height="16" rx="2"/>';
 const label=mode==='single'?ui('스크롤 보기로 전환',"Switch to scroll view"):ui('한 문제씩 보기로 전환',"Switch to one question at a time");
 return `<div class="solve-tools"><div class="set-heading"><h1>${enc(isRetry()?ui('복습 문제',"Review questions"):set.course)}</h1><strong id="progress-text">${progressLabel()}</strong><button id="view-toggle" aria-pressed="${mode==='scroll'}" aria-label="${label}" title="${label}"><svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">${icon}</svg></button><details id="question-map"><summary>${ui("문항 지도","Question map")}</summary><div class="map-panel"><strong>${ui("문항 번호","Question numbers")}</strong><div class="map-grid">${mapEntries()}</div><small>${ui("파란색: 현재 문항 / 연한 칸: 응답 완료","Blue: current question / shaded: answered")}</small></div></details></div><progress id="progress" aria-label="${ui("응답 진행률","Answer progress")}" class="meter" value="${total()}" max="${queue.length}"></progress></div><div class="question-list">${mode==='scroll'?queue.map(card).join(''):card(queue[index],index)}</div>${mode==='single'?`<div class="actions quiz-nav"><button id="prev" aria-keyshortcuts="Alt+ArrowLeft" title="${ui('이전','Previous')} (⌥ + ←)"${index===0?' disabled':''}>${ui("이전","Previous")}</button>${studyTools(queue[index])}<button id="next" class="primary">${nextLabel()}</button></div>`:`<button id="finish" class="primary finish-button" aria-keyshortcuts="Alt+Enter" title="${ui('결과 보기','View results')} (⌥ + Enter)"${complete()?'':' hidden'}>${ui("결과 보기","View results")}</button>`}`;
}
function reviewChoices(q,r){
 if(q.answer===null)return '';
 const noPick=r?.unknown||!r?.pick;
 const items=q.choices.map((choice,i)=>{
  const n=i+1,mine=!noPick&&r.pick===n,correct=isCorrect(q,n);
  const label=q.answerLabel?choiceName(q,n):n;
  return `<li class="${correct?'choice-correct':mine?'choice-mine':''}"><span class="num">${label}</span><div>${q.answerLabel?'':choice}${mine||correct?`<div class="review-choice-label">${[mine?ui('내 답',"Your answer"):'',correct?(q.answerLabel?ui('작성 답',"Suggested answer"):ui('정답',"Correct")):''].filter(Boolean).join(' / ')}</div>`:''}</div></li>`;
 }).join('');
 return `${noPick?`<p class="muted review-no-pick">${ui('내 답','Your answer')}: ${r?.unknown?ui('모름',"Not sure"):ui('미응답',"Unanswered")}</p>`:''}<ol class="review-choices" role="list" aria-label="${ui("객관식 보기","Answer choices")}">${items}</ol>`;
}
function reviewCard(q,r){
 const result=r?.unknown?ui('모름',"Not sure"):!r?.pick?ui('미응답',"Unanswered"):q.answer===null?ui('자가점검',"Self-check"):isCorrect(q,r.pick)?ui('정답',"Correct"):ui('오답',"Incorrect");
 const explanation=q.explanation?.trim();
 return `<details><summary><span>${enc(q.id)}${r?.flag?` <small class="study-tag">${ui('더 공부해야 함','Study later')}</small>`:''}</span><span class="verdict" data-result="${r?.pick&&!r?.unknown&&q.answer!==null?(isCorrect(q,r.pick)?'correct':'wrong'):'other'}">${result}</span></summary><div class="result-body"><p class="section">${enc(q.section)}</p><div class="prompt">${q.prompt}</div>${reviewChoices(q,r)}<div class="explanation">${explanation?`<h3>${q.answer===null?ui('참고 답안 (자동 채점 제외)',"Reference answer (not scored)"):ui('해설',"Explanation")}</h3>${explanation}`:'<p class="muted">${ui("해설이 제공되지 않았어요.","No explanation provided.")}</p>'}</div></div></details>`;
}
function grade(){const a=retryResults?retry:ongoing(), scope=retryResults?{...set,questions:queue}:set,s=summarize(scope,{[set.id]:a});return `<h1>${retryResults?ui('다시 풀기 결과',"Retry results"):ui('전체 채점 결과',"Results")}</h1><div class="score"><div class="results-meter">${(s.gradable??scope.questions.length) ? `${s.correct} / ${s.gradable??scope.questions.length}` : `${ui('자가점검','Self-check')} ${s.selfChecked} / ${scope.questions.length}`}</div><p>${ui('정답','Correct')} ${s.correct} / ${ui('오답','Incorrect')} ${s.wrong} / ${ui('미응답','Unanswered')} ${s.blank}${s.unknown?` / ${ui('모름','Not sure')} ${s.unknown}`:''}${s.selfChecked===undefined?'':` / ${ui('자가점검','Self-check')} ${s.selfChecked}`}</p><p class="muted">${enc(set.source||'')}</p></div><div class="actions"><button id="continue">${retryResults?ui('첫 풀이 결과',"First attempt results"):ui('이어서 풀기',"Resume")}</button>${!retryResults&&s.review.length?`<button id="retry" class="primary">${Object.values(a).some(r=>r?.flag)?ui('복습 문제 다시 풀기',"Retry review questions"):ui('오답·모름 다시 풀기',"Retry incorrect and unsure answers")}</button><button id="copy">${ui("복습 목록 복사","Copy review list")}</button>`:''}</div><p id="copy-note" role="status"></p><section class="library-entry review-list"><h2>${ui("문항별 정답과 해설","Answers and explanations")}</h2><div class="actions" role="group" aria-label="${ui("해설 펼치기와 접기","Expand or collapse explanations")}"><button type="button" data-review-view="wrong">${ui("오답만 펼치기","Expand incorrect answers")}</button><button type="button" data-review-view="study">${ui("오답 / 공부할 것만 펼치기","Expand incorrect and flagged answers")}</button><button type="button" data-review-view="closed">${ui("모두 접기","Collapse all")}</button></div>${scope.questions.map(q=>reviewCard(q,a[q.id])).join('')}</section>`;}
function showGrade(){retryResults=isRetry();phase='grade';render();window.scrollTo(0,0);}
function finish(){if(complete())showGrade();else go(queue.findIndex(q=>!responded(input(q))));}
function edit(b){
 const i=Number(b.closest('[data-question]')?.dataset.question??index),el=$(`q-${i}`),q=queue[i],a=input(q);
 const pick=Number(b.dataset.choice);
 const value=b.hasAttribute('data-study')?{flag:!a.flag}:b.hasAttribute('data-flag')?{unknown:!a.unknown,pick:null}:{pick:a.pick===pick?null:pick,unknown:false};
 if(isRetry())retry[q.id]={...retry[q.id],...value};else {record(data,progressId,q.id,value);enqueue([[progressId,q.id,input(q)]]);}
 remember(i);
 (el.querySelector('[data-flag]')??main.querySelector('.quiz-nav [data-flag]')).setAttribute('aria-pressed',String(Boolean(input(q).unknown)));
 (el.querySelector('[data-study]')??main.querySelector('.quiz-nav [data-study]')).setAttribute('aria-pressed',String(Boolean(input(q).flag)));
 el.querySelectorAll('[data-choice]').forEach(c=>c.setAttribute('aria-pressed',String(Number(c.dataset.choice)===input(q).pick)));
 $('progress-text').textContent=progressLabel();$('progress').value=total();
 if($('next'))$('next').textContent=nextLabel();
 if($('finish'))$('finish').hidden=!complete();
 const grid=main.querySelector('.map-grid');if(grid)grid.innerHTML=mapEntries();
}
async function copy(){const lines=summary().review.map(id=>{const q=set.questions.find(x=>x.id===id),a=ongoing()[id];return `${id} / ${[q.answer!==null&&a.pick&&!isCorrect(q,a.pick)?'X':'',a.unknown?ui('모름',"Not sure"):'',a.flag?ui('더 공부해야 함',"Study later"):''].filter(Boolean).join(' ')}`;});const value=[`${set.course} ${ui('복습 목록','review list')}`,...lines].join('\n');const el=$('copy-note');try{await navigator.clipboard.writeText(value);el.textContent=ui('복습 목록을 복사했어요.',"Review list copied.");}catch{el.textContent=value;}}
function downloadProgress(){
 const url=URL.createObjectURL(new Blob([exportProgress(data)],{type:'application/json'}));
 const link=document.createElement('a');link.href=url;link.download='knou-practice-progress.json';
 document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
main.addEventListener('change',async e=>{
 const picker=e.target;if(picker.id!=='progress-file')return;
 const file=picker.files[0];picker.value='';if(!file)return;
 let result;
 try{
  if(file.size>2*1024*1024)throw Error('File too large');
  const text=await file.text();
  const stored=JSON.parse(localStorage.getItem(key));
  const previous=overlay(stored ?? data,readJournal());
  result=importProgress(text,previous,sets);
  result.changes=existingChanges(result.state).filter(([id,k,v])=>previous[id]?.[k]!==v);
 }catch{if($('transfer-note'))$('transfer-note').textContent=ui('가져오지 못했어요. 문제풀이실에서 내보낸 JSON 파일인지 확인해 주세요.',"Could not import. Choose a JSON file exported by Practice Room.");return;}
 if(phase!=='home')return;
 try{localStorage.setItem(key,JSON.stringify(result.state));}
 catch{$('transfer-note').textContent=ui('이 브라우저에 기록을 저장하지 못했어요.',"Could not save progress in this browser.");return;}
 data=result.state;
 enqueue(result.changes,true);
 render();$('import-progress').focus();
 $('transfer-note').textContent=result.added?ui(`기록 ${result.added}개를 가져왔어요.`,`Imported ${result.added} answers.`):ui('새로 가져올 답안이 없어요.',"No new answers to import.");
 if(result.conflicts)$('transfer-note').textContent+=ui(` 다른 답안 ${result.conflicts}개는 이 브라우저의 기록을 유지했어요.`,` Kept ${result.conflicts} conflicting local answers.`);
});
const loopingNarrations=new Map();
function render(){main.classList.toggle('solve-single',(phase==='solve'||phase==='retry')&&mode==='single');main.innerHTML=phase==='home'?library():phase==='grade'?grade():solver();}
main.addEventListener('play',e=>{if(e.target.tagName==='AUDIO')for(const audio of main.querySelectorAll('audio'))if(audio!==e.target)audio.pause();},true);
main.addEventListener('error',e=>{if(e.target.tagName==='AUDIO'&&$('audio-note'))$('audio-note').textContent=ui('낭독을 재생하지 못했어요. Tailscale 연결을 확인한 뒤 새로고침해 주세요.',"Could not play the audio. Check your connection and reload.");},true);
main.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;
 if(b.hasAttribute('data-narration-loop')){
  const audio=b.closest('li').querySelector('audio');
  audio.loop=!audio.loop;
  loopingNarrations.set(b.dataset.narrationLoop,audio.loop);
  b.setAttribute('aria-pressed',String(audio.loop));
  b.textContent=audio.loop?ui('자동반복 켜짐',"Repeat on"):ui('자동반복 꺼짐',"Repeat off");
 }
 else if(b.dataset.set)void openSet(b.dataset.set,b.dataset.round??b.dataset.set);
 else if(b.dataset.newRound)void openSet(b.dataset.newRound,newRoundId(b.dataset.newRound));
 else if(b.id==='view-toggle'){mode=mode==='single'?'scroll':'single';if(!isRetry()){ongoing().$view=mode;save();enqueue([[progressId,'$view',mode]]);}render();place();$('view-toggle').focus({preventScroll:true});}
 else if(b.hasAttribute('data-choice')||b.hasAttribute('data-flag')||b.hasAttribute('data-study'))edit(b);
 else if(b.hasAttribute('data-jump')){go(Number(b.dataset.jump));$('question-map').querySelector('summary').focus({preventScroll:true});}
 else if(b.id==='prev')go(index-1);
 else if(b.id==='next'){if(index===queue.length-1)finish();else go(index+1);}
 else if(b.id==='finish')finish();
 else if(b.id==='continue'){if(retryResults){retryResults=false;queue=set.questions;render();window.scrollTo(0,0);}else start(set,progressId);}
 else if(b.id==='retry'){queue=set.questions.filter(q=>summary().review.includes(q.id));retry={};phase='retry';mode='single';go(0);}
 else if(phase==='grade'&&b.closest('.review-list > .actions')&&b.hasAttribute('data-review-view')){
  const view=b.dataset.reviewView;
  for(const card of main.querySelectorAll('.review-list > details')){
   const wrong=Boolean(card.querySelector(':scope > summary > [data-result="wrong"]'));
   const study=Boolean(card.querySelector(':scope > summary .study-tag'));
   card.open=(view==='wrong'&&wrong)||(view==='study'&&(wrong||study));
  }
 }
 else if(b.id==='copy')copy();
 else if(b.id==='export-progress')downloadProgress();
 else if(b.id==='import-progress')$('progress-file').click();
});
document.addEventListener('keydown',e=>{
 if(phase!=='solve'&&phase!=='retry')return;
 if(!e.altKey||e.defaultPrevented||e.isComposing||e.repeat||e.ctrlKey||e.metaKey||e.shiftKey)return;
 const target=e.target;
 if(target instanceof Element&&(target.isContentEditable||target.closest('input,textarea,select,[role="textbox"],audio,video')))return;
 const map=$('question-map');
 if(map?.open){
  if(e.code==='Escape'){e.preventDefault();map.open=false;map.querySelector('summary').focus({preventScroll:true});}
  return;
 }
 if(e.code==='Enter'||e.code==='NumpadEnter'){
  e.preventDefault();
  if(complete())finish();
  return;
 }
 if(e.code==='ArrowLeft'||e.code==='ArrowRight'){
  e.preventDefault();
  const next=index+(e.code==='ArrowLeft'?-1:1);
  if(next>=0&&next<queue.length)go(next);
  return;
 }
 const card=$(`q-${index}`);
 if(!card)return;
 let button;
 if(e.code==='Comma'||e.code==='Period'){
  const selector=e.code==='Comma'?'[data-flag]':'[data-study]';
  button=card.querySelector(selector)??main.querySelector(`.quiz-nav ${selector}`);
 }else{
  const digit=/^(?:Digit|Numpad)([1-9])$/.exec(e.code)?.[1];
  if(digit)button=card.querySelector(`[data-choice="${digit}"]:not(.self-check)`);
 }
 if(button&&!button.disabled){e.preventDefault();button.click();}
});
document.addEventListener('click',e=>{
 const map=$('question-map');if(map?.open&&!map.contains(e.target))map.open=false;
});
$('home').onclick=()=>{if(phase!=='home'||sets.length){phase='home';render();window.scrollTo(0,0);void flushProgress();}};
let libraryReady=false;
bindLanguage(()=>ui('문제 풀이실','Practice Room'),()=>{if(!libraryReady)return;const y=window.scrollY;const expanded=[...main.querySelectorAll('details')].map(d=>d.open);render();main.querySelectorAll('details').forEach((d,i)=>{d.open=Boolean(expanded[i]);});window.scrollTo(0,y);});
try{const r=await fetch('./api/catalog');if(!r.ok)throw Error(r.status);sets=await r.json();if(!Array.isArray(sets))throw Error('invalid catalog');libraryReady=true;save();render();initialSync=flushProgress();}catch{main.innerHTML=`<h1>${ui("문제를 불러오지 못했어요","Could not load questions")}</h1><p>${ui("연결을 확인한 뒤 새로고침해 주세요.","Check your connection and reload.")}</p>`;}
