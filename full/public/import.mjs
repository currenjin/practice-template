import {ui} from './language.mjs';

export function questionImport(refresh){
 const panel=document.createElement('div');
 panel.className='question-import';
 const picker=document.createElement('input');
 picker.type='file';picker.accept='.json,.zip';picker.hidden=true;
 const add=document.createElement('button'),register=document.createElement('button');
 register.className='primary';
 const note=document.createElement('p');
 note.setAttribute('role','status');
 const fields=document.createElement('div');
 panel.append(add,picker,note,fields,register);
 let busy=false,result,choices=[],error;
 function counts(){
  const {duplicate,invalid,unresolved=0}=result;
  const added=result.added;
  const count=added??result.ready+result.groupCounts.reduce((sum,n,i)=>sum+(choices[i]===null?0:n),0);
  const skipped=added===undefined?result.groupCounts.reduce((sum,n,i)=>sum+(choices[i]===null?n:0),0):unresolved;
  register.disabled=busy||!count;
  return [added===undefined?ui(`등록 예정 ${count}세트`,`${count} ready`):ui(`${added}세트 등록 완료`,`${added} registered`),
   duplicate&&ui(`중복 ${duplicate}`,`${duplicate} duplicate`),invalid&&ui(`형식 오류 ${invalid}`,`${invalid} invalid`),
   skipped&&ui(`영역 미선택 ${skipped}`,`${skipped} without a destination`)].filter(Boolean).join(' / ');
 }
 function draw(){
  add.textContent=ui('+ 문제 추가','+ Add questions');add.disabled=busy;
  register.textContent=ui('등록','Register');register.hidden=!result?.groups;
  fields.replaceChildren();
  if(result?.groups)result.groups.forEach((source,i)=>{
   const label=document.createElement('label'),select=document.createElement('select');
   label.append(`${source??ui('영역 없음','No area')} (${result.groupCounts[i]}) `,select);
   select.add(new Option(ui('건너뛰기','Skip'),'-1'));
   result.areas.forEach((area,j)=>select.add(new Option(area||ui('일반','General'),String(j))));
   select.selectedIndex=result.areas.indexOf(choices[i])+1;select.disabled=busy;
   select.onchange=()=>{choices[i]=result.areas[select.selectedIndex-1]??null;note.textContent=counts();};
   fields.append(label);
  });
  note.textContent=[result?counts():'',busy?ui('처리 중…','Working…'):error?ui(...error):''].filter(Boolean).join(' ');
  note.hidden=!note.textContent;
  return panel;
 }
 async function submit(confirming,file){
  busy=true;error=null;
  if(!confirming)result=null;
  draw();
  try{
   const zip=file&&/\.zip$/i.test(file.name);
   if(file&&file.size>(zip?4:2)*1024*1024)throw Error('size');
   const response=await fetch(confirming?'./api/import/register':'./api/import',{
    method:'POST',headers:{'Content-Type':zip?'application/zip':'application/json'},
    body:confirming?JSON.stringify({token:result.token,choices}):file
   });
   if(!response.ok)throw Error(response.status);
   result=await response.json();
   if(!confirming)choices=result.groups.map(()=>null);
   else if(result.added)await refresh();
  }catch(e){
   if(result?.added)error=['목록을 새로고침해 주세요.','Reload to see the updated library.'];
   else{
    result=null;
    error=confirming?['등록 결과를 확인하지 못했어요. 목록을 확인하고 파일을 다시 선택해 주세요.','Check the library and choose the file again.']:
     e.message==='size'||e.message==='413'?['JSON은 2 MiB, ZIP은 4 MiB까지 올릴 수 있어요.','Maximum size: 2 MiB for JSON or 4 MiB for ZIP.']:
     e.message==='503'?['ZIP을 읽으려면 서버에 Python 3가 필요해요.','ZIP requires Python 3 on the server.']:
     ['문제 세트 JSON이나 set.json이 담긴 ZIP을 선택해 주세요.','Choose a valid question set JSON or a ZIP containing set.json.'];
   }
  }finally{busy=false;draw();}
 }
 add.onclick=()=>picker.click();
 picker.onchange=()=>{const file=picker.files[0];picker.value='';if(file)void submit(false,file);};
 register.onclick=()=>void submit(true);
 return draw;
}
