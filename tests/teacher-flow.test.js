// 선생님 화면의 시트 올리기·AI 사실 확인·일괄 승인을 브라우저 없이 작은 가짜 DOM으로 돌려 봅니다.
// (jsdom이 필요한 teacher-ui.test.js와 달리 설치 없이 node만으로 돌아갑니다.)
// Small fake DOM to drive the new teacher.js handlers (upload, AI check, bulk approve) without a browser.
const test=require('node:test');
const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.join(__dirname,'..');
class El{constructor(tag,id){this.tag=tag;this.id=id||'';this.children=[];this.className='';this._text='';this.value='';this.hidden=false;this.checked=false;this.type='';this.dataset={};this.disabled=false;this.files=[];this.htmlFor='';}
  get textContent(){return this._text+this.children.map(c=>c.textContent).join('');} set textContent(v){this._text=String(v);this.children=[];}
  get childElementCount(){return this.children.length;}
  append(...n){this.children.push(...n);} replaceChildren(...n){this._text='';this.children=[...n];} replaceWith(){} focus(){}
  get classList(){const s=this;return{add:c=>{s.className=(s.className+' '+c).trim();},remove:()=>{},toggle:()=>{},contains:c=>s.className.split(' ').includes(c)};}
  all(){return this.children.flatMap(c=>[c,...c.all()]);}
  querySelectorAll(sel){let r=this.all();if(sel.includes('input[type=checkbox]'))r=r.filter(e=>e.tag==='input'&&e.type==='checkbox');if(sel.includes(':checked'))r=r.filter(e=>e.checked);return r;}
  get rows(){return this.children;} insertRow(){const r=new El('tr');this.children.push(r);return r;} insertCell(){const c=new El('td');this.children.push(c);return c;}
  querySelector(sel){return this.querySelectorAll(sel)[0]||null;} addEventListener(){} setAttribute(){} }
const els={};const document={getElementById:id=>els[id]||(els[id]=new El('div',id)),querySelectorAll:()=>[],createElement:t=>new El(t),body:new El('body')};
const saved=[],statuses=[],verifyCalls=[];
let books=[
  {id:'Q001',title:'어린 왕자',author:'생텍쥐페리',level:4,status:'승인',memo:'',questions:[{text:'왕자가 사는 별은?',choices:['B612','지구','달','화성'],answer:1}]},
  {id:'Q002',title:'만복이네 떡집',author:'김리리',level:3,status:'검토중',memo:'선생님 메모',questions:[{text:'옛 문제',choices:['a','b','c','d'],answer:2}]},
  {id:'Q003',title:'샬롯의 거미줄',author:'E. B. 화이트',level:4,status:'검토중',memo:'',questions:[{text:'거미 이름은?',choices:['샬롯','윌버','템플턴','펀'],answer:1},{text:'돼지 이름은?',choices:['샬롯','윌버','템플턴','펀'],answer:1}]},
  {id:'Q004',title:'모르는 책',author:'',level:3,status:'검토중',memo:'',questions:[{text:'질문',choices:['가','나','다','라'],answer:1}]},
  {id:'Q005',title:'표시 남은 책',author:'',level:3,status:'검토중',memo:'확인 필요 1번: 결말 확인',questions:[{text:'질문',choices:['가','나','다','라'],answer:1}]},
];
let nextId=10;
const verdicts=(title,qs)=>title==='모르는 책'?{success:true,familiarity:'low',unknown:true,reason:'처음 보는 책'}
  :title==='샬롯의 거미줄'?{success:true,familiarity:'high',results:qs.map((q,i)=>({number:i+1,verdict:i===1?'wrong':'ok',reason:i===1?'윌버는 2번 보기예요':''}))}
  :{success:true,familiarity:'high',results:qs.map((q,i)=>({number:i+1,verdict:'ok',reason:''}))};
const ctx={document,window:{addEventListener(){}},console,setTimeout:(f)=>setTimeout(f,0),AbortSignal,Blob,TextDecoder,TextEncoder,URL,confirm:()=>true,
  fetch:async(url,init)=>{const body=init?.body?JSON.parse(init.body):{};
    if(url==='/api/quiz/verify'){verifyCalls.push(body.title);return{ok:true,status:200,json:async()=>verdicts(body.title,body.questions)};}
    return{ok:true,json:async()=>{const a=body.action;
      if(a==='teacherOverview')return{success:true,books:JSON.parse(JSON.stringify(books)),requests:[]};
      if(a==='teacherSaveQuiz'){saved.push(body);let b=books.find(x=>x.id===body.book.id);if(!b){b={id:'Q0'+(nextId++),status:'검토중'};books.push(b);}Object.assign(b,{title:body.book.title,author:body.book.author,level:body.book.level,memo:body.book.memo,questions:body.questions});return{success:true,id:b.id};}
      if(a==='teacherSetStatus'){statuses.push([body.bookId,body.status]);books.find(x=>x.id===body.bookId).status=body.status;return{success:true};}
      return{success:true};}};}};
ctx.globalThis=ctx;vm.createContext(ctx);
for(const f of ['school-model.js','quiz-model.js','quiz-export.js','quiz-import.js','teacher.js'])vm.runInContext(fs.readFileSync(path.join(root,f),'utf8'),ctx,{filename:f});
vm.runInContext("password='pw'",ctx);
ctx.BUSY_RETRY_WAIT=0;
test('upload saves as 검토중, AI check flags problems, bulk approve only passes clean quizzes', async()=>{
  // 1) 업로드: 새 책 1, 검토중 바꾸기 1, 승인 건너뛰기 1, 오류 1
  const csv='﻿도서ID,책 제목,지은이,단계,상태,번호,문제,보기1,보기2,보기3,보기4,정답\r\n'+
    ',새 책,누군가,3,,1,새 질문,가,나,다,라,2\r\nQ002,만복이네 떡집,김리리,3,,1,바꾼 문제,가,나,다,라,3\r\nQ001,어린 왕자,생텍쥐페리,4,,1,바꾸면 안 됨,가,나,다,라,1\r\n,틀린 책,,3,,1,문제,가,나,다,라,7\r\n';
  els.importInput.files=[{name:'문제.csv',arrayBuffer:async()=>new TextEncoder().encode(csv).buffer}];
  await els.importInput.onchange();
  assert.equal(els.importPanel.hidden,false);
  document.getElementById('importVerify').checked=true;
  await els.importRunBtn.onclick();
  assert.deepEqual(statuses.map(s=>s[1]),['검토중','검토중']);
  assert.equal(books.find(b=>b.id==='Q001').questions[0].text,'왕자가 사는 별은?','approved quiz untouched');
  assert.match(books.find(b=>b.id==='Q002').memo,/^\[시트 업로드 .*\]\n\[AI 사실 확인 .*\] 문제 없음|\[AI 사실 확인 .*\] 문제 없음/);
  // 2) 일괄 승인: 전부 고르기
  statuses.length=0;
  await els.approveOpenBtn.onclick();
  document.getElementById('approveAll').checked=true; els.approveAll.onchange();
  await els.approveRunBtn.onclick();
  const st=Object.fromEntries(books.map(b=>[b.title,b.status]));
  assert.equal(st['샬롯의 거미줄'],'검토중'); assert.equal(st['모르는 책'],'검토중'); assert.equal(st['표시 남은 책'],'검토중');
  assert.equal(st['만복이네 떡집'],'승인'); assert.equal(st['새 책'],'승인');
  // 3) 모르는 책도 승인 체크하면 승인
  await els.approveOpenBtn.onclick();
  els.approveList.querySelectorAll('input[type=checkbox]').forEach(b=>{b.checked=b.dataset.id==='Q004';});
  document.getElementById('approveUnknown').checked=true;
  await els.approveRunBtn.onclick();
  assert.equal(books.find(b=>b.id==='Q004').status,'승인');
});
