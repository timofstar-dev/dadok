const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {JSDOM}=require('jsdom');
const root=path.join(__dirname,'..');

const book=(id,status,extra={})=>({id,title:`책 ${id}`,author:'지은이',level:4,status,memo:'',questions:[{text:'질문',choices:['가','나','다',''],answer:2}],...extra});

async function page(t,server) {
  const html=fs.readFileSync(path.join(root,'teacher.html'),'utf8').replace(/<script[\s\S]*?<\/script>/g,'');
  const dom=new JSDOM(html,{runScripts:'dangerously',url:'https://dadok.test/teacher.html'});
  t.after(()=>dom.window.close());
  const w=dom.window, calls=[];
  w.confirm=()=>true;
  w.fetch=async(url,init)=>{const body=init?.body?JSON.parse(init.body):{action:new URL(url).searchParams.get('action'),method:'GET'};calls.push(body);return {ok:true,json:async()=>server(body,calls)};};
  for(const file of ['school-model.js','quiz-model.js','quiz-export.js','quiz-import.js','teacher.js']){const script=w.document.createElement('script');script.textContent=fs.readFileSync(path.join(root,file),'utf8');w.document.body.append(script);}
  const $=id=>w.document.getElementById(id);
  const flush=()=>new Promise(r=>setTimeout(r,0));
  return {w,$,calls,flush,
    login:async pw=>{$('passwordInput').value=pw;await $('loginForm').onsubmit({preventDefault(){}});},
    click:async id=>{await $(id).onclick();await flush();}};
}

test('a wrong password keeps the page locked and forgets the password',async t=>{
  const p=await page(t,()=>({success:false,error:'WRONG_PASSWORD'}));
  await p.login('nope');
  assert.equal(p.$('appView').hidden,true);
  assert.match(p.$('loginStatus').textContent,/비밀번호가 맞지 않아요/);
  assert.equal(p.calls[0].password,'nope');
  assert.equal(p.w.sessionStorage.length+p.w.localStorage.length,0,'password is never stored');
});

test('after login teachers see every quiz with status and the open requests',async t=>{
  const p=await page(t,()=>({success:true,books:[book('Q006','검토중',{memo:'5번 확인'}),book('Q007','승인')],requests:[{title:'만복이네 떡집(김리리)',count:2,latest:'3학년 아시아반 누리',status:'요청'}]}));
  await p.login('teacher-pass');
  assert.equal(p.$('appView').hidden,false);
  assert.equal(p.$('passwordInput').value,'','field is cleared');
  const cards=[...p.w.document.querySelectorAll('.book-card')].map(c=>c.textContent);
  assert.match(cards[0],/책 Q006.*검토중.*4단계 · 1문제.*5번 확인/);
  p.$('statusFilter').value='승인';p.$('statusFilter').onchange();
  assert.equal(p.w.document.querySelectorAll('.book-card').length,1);
  assert.match(p.$('requestList').textContent,/만복이네 떡집\(김리리\).*2명/);
});

test('editing a quiz shows the answer and saves the edited questions',async t=>{
  let saved;
  const p=await page(t,body=>{
    if(body.action==='teacherSaveQuiz'){saved=body;return {success:true,id:'Q006'};}
    if(body.action==='teacherSetStatus') return {success:true};
    return {success:true,books:[book('Q006',saved && body.action==='teacherOverview' && p.calls.some(c=>c.action==='teacherSetStatus')?'승인':'검토중')],requests:[]};
  });
  await p.login('teacher-pass');
  p.w.document.querySelector('.book-card').onclick();
  assert.equal(p.$('editorView').hidden,false);
  assert.equal(p.$('edTitle').value,'책 Q006');
  assert.equal(p.w.document.querySelector('input[name="answer-0"][value="2"]').checked,true);
  p.w.document.querySelector('.question-text').value='고친 질문';
  p.w.document.querySelector('input[name="answer-0"][value="3"]').checked=true;
  await p.click('addQuestionBtn');
  const second=p.w.document.querySelectorAll('.question-item')[1];
  second.querySelector('.question-text').value='새 질문';
  second.querySelectorAll('.choice-text')[0].value='예';second.querySelectorAll('.choice-text')[1].value='아니요';
  second.querySelector('input[value="1"]').checked=true;
  await p.click('approveBtn');
  assert.deepEqual(saved.book,{id:'Q006',title:'책 Q006',author:'지은이',level:'4',memo:''});
  assert.deepEqual(saved.questions,[{text:'고친 질문',choices:['가','나','다',''],answer:3},{text:'새 질문',choices:['예','아니요','',''],answer:1}]);
  assert.deepEqual(p.calls.find(c=>c.action==='teacherSetStatus'),{action:'teacherSetStatus',password:'teacher-pass',bookId:'Q006',status:'승인'});
  assert.match(p.$('editorStatus').textContent,/승인했어요/);
  assert.equal(p.$('editorBadge').textContent,'승인');
});

test('server validation is explained and nothing changes status',async t=>{
  const p=await page(t,body=>body.action==='teacherSaveQuiz'?{success:false,error:'INVALID_QUESTION',number:2}:{success:true,books:[book('Q006','검토중')],requests:[]});
  await p.login('teacher-pass');
  await p.click('newQuizBtn');
  assert.match(p.$('editorHeading').textContent,/새 퀴즈/);
  await p.click('approveBtn');
  assert.match(p.$('editorStatus').textContent,/2번 문제를 확인/);
  assert.equal(p.calls.some(c=>c.action==='teacherSetStatus'),false);
});

test('a request can start a new quiz with the title filled in, or be closed',async t=>{
  const p=await page(t,body=>body.action==='teacherCloseRequest'?{success:true}:{success:true,books:[],requests:body.action==='teacherOverview'&&p.calls.some(c=>c.action==='teacherCloseRequest')?[]:[{title:'만복이네 떡집(김리리)',count:2,latest:'',status:'요청'}]});
  await p.login('teacher-pass');
  const [make,done]=p.$('requestList').querySelectorAll('button');
  make.onclick();
  assert.equal(p.$('edTitle').value,'만복이네 떡집');
  assert.equal(p.$('edAuthor').value,'김리리');
  p.$('backBtn').onclick();
  await done.onclick();
  assert.equal(p.calls.at(-2).action,'teacherCloseRequest');
  assert.match(p.$('globalStatus').textContent,/완료로 바꿨어요/);
  assert.match(p.$('requestList').textContent,/열려 있는 출제 요청이 없어요/);
});

test('teachers upload book photos and get an AI draft to check before saving',async t=>{
  let photos=2;const uploads=[];
  const p=await page(t,body=>{
    if(body.action==='teacherListPhotos') return {success:true,count:photos};
    if(body.action==='teacherUploadPhoto'){uploads.push(body);photos++;return {success:true,count:photos};}
    if(body.action==='teacherDraftQuiz') return {success:true,model:'gemini-3.8-flash',photos:3,totalPhotos:3,notes:'사진 2가 흐려요.',pages:['사진 1','사진 3'],
      questions:[{text:'된장찌개에 넣은 것은?',choices:['두부','사과','우유','빵'],answer:1},{text:'누가 끓였나요?',choices:['할머니','아빠','친구','선생님'],answer:2}]};
    if(body.action==='teacherSaveQuiz') return {success:true,id:'Q009'};
    return {success:true,books:[],requests:[{title:'된장찌개(천미진)',count:1,latest:'',status:'요청'}]};
  });
  await p.login('teacher-pass');
  p.$('requestList').querySelector('button').onclick();
  await p.flush();
  assert.equal(p.calls.find(c=>c.action==='teacherListPhotos').title,'된장찌개');
  assert.match(p.$('photoCount').textContent,/사진 2장/);

  const file=new p.w.File(['jpeg-bytes'],'page3.jpg',{type:'image/jpeg',lastModified:3});
  Object.defineProperty(p.$('photoInput'),'files',{value:[file],configurable:true});
  await p.$('photoInput').onchange();
  assert.equal(uploads.length,1);
  assert.equal(uploads[0].title,'된장찌개');
  assert.equal(uploads[0].mimeType,'image/jpeg');
  assert.equal(uploads[0].index,2,'numbered after the photos already there');
  assert.match(uploads[0].data,/^data:image\/jpeg;base64,/);
  assert.match(p.$('photoCount').textContent,/사진 3장/);

  await p.click('draftBtn');
  const asked=p.calls.find(c=>c.action==='teacherDraftQuiz');
  assert.deepEqual(asked.book,{title:'된장찌개',author:'천미진',level:''});
  const items=p.w.document.querySelectorAll('.question-item');
  assert.equal(items.length,2);
  assert.equal(items[0].querySelector('.question-text').value,'된장찌개에 넣은 것은?');
  assert.equal(items[1].querySelector('input[value="2"]').checked,true);
  assert.match(items[0].textContent,/근거: 사진 1/);
  assert.match(p.$('edMemo').value,/AI 초안 \(사진 3장\) · 확인할 점: 사진 2가 흐려요\./);
  assert.match(p.$('aiStatus').textContent,/2문제 초안.*확인하고 고친 뒤/);
  assert.equal(p.calls.some(c=>c.action==='teacherSaveQuiz'),false,'the draft is not saved by itself');
});

test('AI problems are explained in plain words',async t=>{
  const p=await page(t,body=>body.action==='teacherListPhotos'?{success:true,count:1}:body.action==='teacherDraftQuiz'?{success:false,error:'AI_RATE_LIMIT'}:{success:true,books:[],requests:[]});
  await p.login('teacher-pass');
  await p.click('newQuizBtn');
  await p.click('draftBtn');
  assert.match(p.$('aiStatus').textContent,/책 제목을 먼저/);
  p.$('edTitle').value='된장찌개';p.$('edTitle').dispatchEvent(new p.w.Event('change'));await p.flush();
  await p.click('draftBtn');
  assert.match(p.$('aiStatus').textContent,/무료 AI 사용량/);
});

test('batch AI quiz saves known books as review drafts with flags and skips unknown ones',async t=>{
  const savedBooks=[];
  const aiQs=Array.from({length:10},(_,i)=>({text:`질문${i+1}`,choices:['가','나','다','라'],answer:2,flag:i===2?'결말 확인':''}));
  const p=await page(t,body=>{
    if(!body.action){
      if(body.title==='모르는 책') return {success:true,skipped:true,reason:'AI가 이 책을 잘 몰라요.'};
      return {success:true,familiarity:'high',identified:'샬롯의 거미줄',summary:'우정',questions:aiQs};
    }
    if(body.action==='teacherSaveQuiz'){savedBooks.push(body);return {success:true,id:'Q010'};}
    if(body.action==='teacherSetStatus') return {success:true};
    return {success:true,books:savedBooks.map(s=>book('Q010','검토중',{title:s.book.title,memo:s.book.memo,questions:s.questions})),requests:[{title:'샬롯의 거미줄(E. B. 화이트)',count:3,latest:'4학년 유럽반 하늘',status:'요청'}]};
  });
  await p.login('teacher-pass');
  await p.click('batchOpenBtn');
  assert.equal(p.$('batchPanel').hidden,false);
  assert.equal(p.w.document.querySelector('.batch-level').value,'4','grade comes from the request');
  p.$('batchExtra').value='모르는 책 5';
  await p.$('batchRunBtn').onclick();await p.flush();
  const gen=p.calls.filter(c=>!c.action);
  assert.deepEqual(gen.map(c=>[c.title,c.author,c.level,c.password]),[['샬롯의 거미줄','E. B. 화이트','4','teacher-pass'],['모르는 책','','5','teacher-pass']]);
  assert.equal(savedBooks.length,1,'only the known book is saved');
  assert.equal(savedBooks[0].questions.length,10);
  assert.deepEqual(Object.keys(savedBooks[0].questions[0]),['text','choices','answer'],'flags stay out of the question sheet');
  assert.match(savedBooks[0].book.memo,/확인 필요 3번: 결말 확인/);
  assert.deepEqual(p.calls.find(c=>c.action==='teacherSetStatus'),{action:'teacherSetStatus',password:'teacher-pass',bookId:'Q010',status:'검토중'});
  assert.match(p.$('batchResults').textContent,/Q010 검토중으로 저장.*확인 필요 1문제/);
  assert.match(p.$('batchResults').textContent,/모르는 책 — 건너뜀/);
  assert.match(p.$('batchStatus').textContent,/저장 1권\(확인 필요 1권\) · 건너뜀 1권/);
  // 목록 카드와 편집 화면에 확인 표시가 보이고, '확인했어요'로 지울 수 있다
  p.$('statusFilter').value='확인필요';p.$('statusFilter').onchange();
  assert.match(p.w.document.querySelector('.book-card').textContent,/확인 필요 1문제/);
  p.w.document.querySelector('.book-card').onclick();
  const flagged=p.w.document.querySelectorAll('.question-item')[2];
  assert.match(flagged.textContent,/결말 확인/);
  flagged.querySelector('.flag-box button').onclick();
  assert.doesNotMatch(p.$('edMemo').value,/확인 필요 3번/);
  assert.equal(p.w.document.querySelectorAll('.question-item.is-flagged').length,0);
});

test('books that hit a busy AI server are tried once more at the end',async t=>{
  const tries={};
  const aiQs=Array.from({length:10},(_,i)=>({text:`질문${i+1}`,choices:['가','나','다','라'],answer:1,flag:''}));
  const p=await page(t,body=>{
    if(!body.action){tries[body.title]=(tries[body.title]||0)+1;return body.title==='가'&&tries['가']===1?{success:false,error:'AI_BUSY'}:{success:true,familiarity:'high',identified:body.title,questions:aiQs};}
    if(body.action==='teacherSaveQuiz') return {success:true,id:'Q0'+Object.keys(tries).length};
    if(body.action==='teacherSetStatus') return {success:true};
    return {success:true,books:[],requests:[{title:'가',count:1,latest:'3학년',status:'요청'},{title:'나',count:1,latest:'3학년',status:'요청'}]};
  });
  p.w.eval('BUSY_RETRY_WAIT=0');
  await p.login('teacher-pass');
  await p.click('batchOpenBtn');
  assert.equal(p.$('batchPicked').textContent,'2');
  await p.$('batchRunBtn').onclick();
  assert.deepEqual(tries,{가:2,나:1});
  assert.match(p.$('batchStatus').textContent,/저장 2권/);
  assert.doesNotMatch(p.$('batchResults').textContent,/바빠/);
});

test('batch stops early when the AI key is missing',async t=>{
  const p=await page(t,body=>!body.action?{success:false,error:'AI_NOT_CONFIGURED'}:{success:true,books:[],requests:[{title:'가',count:1,latest:'3학년',status:'요청'},{title:'나',count:1,latest:'3학년',status:'요청'}]});
  await p.login('teacher-pass');
  await p.click('batchOpenBtn');
  await p.$('batchRunBtn').onclick();
  assert.equal(p.calls.filter(c=>!c.action).length,1);
  assert.match(p.$('batchResults').textContent,/GEMINI_API_KEY.*나 — 멈춤/s);
});

test('teachers grade printed paper quizzes by the number of right answers',async t=>{
  let graded=false;
  const paper=[{code:'P-0007',grade:'3학년',className:'아시아반',studentName:'가람',bookTitle:'어린 왕자',readDate:'2026-12-15',pages:120,total:10}];
  const p=await page(t,body=>{
    if(body.action==='teacherGradePaper'){graded=true;return {success:true,passed:true,score:80,steps:36,studentName:'가람',code:'P-0007'};}
    return {success:true,books:[],requests:[],paper:graded?[]:paper};
  });
  await p.login('teacher-pass');
  assert.equal(p.$('paperCount').textContent,'1');
  assert.match(p.$('paperList').textContent,/P-0007.*3학년 아시아반 가람.*어린 왕자.*2026-12-15/);
  const input=p.$('paperList').querySelector('input');
  const [gradeBtn]=p.$('paperList').querySelectorAll('button');
  input.value='11';await gradeBtn.onclick();
  assert.equal(p.calls.some(c=>c.action==='teacherGradePaper'),false,'more than the quiz length is refused before sending');
  assert.match(p.$('globalStatus').textContent,/0~10/);
  input.value='8';await gradeBtn.onclick();
  assert.deepEqual(p.calls.find(c=>c.action==='teacherGradePaper'),{action:'teacherGradePaper',password:'teacher-pass',code:'P-0007',correct:8});
  assert.match(p.$('globalStatus').textContent,/P-0007 가람: 80점 통과! 36걸음/);
  assert.match(p.$('paperList').textContent,/채점할 종이 퀴즈가 없어요/);
  assert.equal(p.$('paperCount').textContent,'');
});

test('a paper quiz can be cancelled and a failing grade says when to retry',async t=>{
  const paper=[{code:'P-0008',grade:'4학년',className:'아시아반',studentName:'누리',bookTitle:'어린 왕자',readDate:'',pages:0,total:10}];
  const p=await page(t,body=>body.action==='teacherGradePaper'?{success:true,passed:false,score:40,retryDate:'2026-12-22'}:body.action==='teacherCancelPaper'?{success:true}:{success:true,books:[],requests:[],paper});
  await p.login('teacher-pass');
  const input=p.$('paperList').querySelector('input');
  input.value='4';await p.$('paperList').querySelector('button').onclick();
  assert.match(p.$('globalStatus').textContent,/40점.*2026-12-22부터/);
  await p.$('paperList').querySelectorAll('button')[1].onclick();
  assert.equal(p.calls.at(-2).action,'teacherCancelPaper');
  assert.match(p.$('globalStatus').textContent,/P-0008 종이 퀴즈를 취소했어요/);
});

test('teachers can download the book list and the quiz questions as sheets',async t=>{
  const downloads=[];
  const p=await page(t,body=>{
    if(body.action==='getFullData') return {logs:[['2026-10-01','3','아시아반','가람','만복이네 떡집(김리리)',80,'',20]],allRequiredBooksByYear:{}};
    return {success:true,books:[book('Q006','승인')],requests:[{title:'만복이네 떡집(김리리)',count:1,latest:'3학년 아시아반 가람',status:'요청'}]};
  });
  p.w.URL.createObjectURL=blob=>{downloads.push(blob);return 'blob:x';};
  p.w.URL.revokeObjectURL=()=>{};
  p.w.HTMLAnchorElement.prototype.click=function(){downloads[downloads.length-1].name=this.download;};
  await p.login('teacher-pass');
  await p.click('exportBooksBtn');
  assert.match(downloads[0].name,/^다독다독_책리스트_\d{8}\.csv$/);
  const books=await downloads[0].text();
  assert.match(books,/^\uFEFF?책 제목,지은이,도서ID,퀴즈 상태/);
  assert.match(books,/만복이네 떡집,김리리,,없음,0,,1,1,3,80,2026-10-01,1,/);
  assert.doesNotMatch(books,/가람/,'student names stay out of the file');
  assert.match(p.$('exportStatus').textContent,/책 2권.*퀴즈가 없는 책은 1권/);
  await p.click('exportQuestionsBtn');
  const questions=await downloads[1].text();
  assert.match(downloads[1].name,/^다독다독_퀴즈문제_\d{8}\.csv$/);
  assert.match(questions,/Q006,책 Q006,지은이,4,승인,1,질문,가,나,다,,2/);
  assert.ok(p.calls.every(c=>!/^teacher(Save|Set|Close)/.test(c.action||'')),'downloads write nothing');
});

test('teachers upload a question sheet as 검토중 and bulk approve only what the AI check passes',async t=>{
  const books=[book('Q001','승인',{title:'어린 왕자'}),book('Q002','검토중',{title:'만복이네 떡집'}),book('Q003','검토중',{title:'샬롯의 거미줄'})];
  let next=10;
  const p=await page(t,body=>{
    if(body.action==='teacherOverview') return {success:true,books:JSON.parse(JSON.stringify(books)),requests:[]};
    if(body.action==='teacherSaveQuiz'){let b=books.find(x=>x.id===body.book.id);if(!b){b={id:`Q0${next++}`,status:'검토중'};books.push(b);}Object.assign(b,body.book,{id:b.id,questions:body.questions});return {success:true,id:b.id};}
    if(body.action==='teacherSetStatus'){books.find(x=>x.id===body.bookId).status=body.status;return {success:true};}
    return {success:true};
  });
  const realFetch=p.w.fetch;
  p.w.fetch=async(url,init)=>{
    if(url!=='/api/quiz/verify') return realFetch(url,init);
    const body=JSON.parse(init.body);p.calls.push({action:'verify',title:body.title});
    const bad=body.title==='샬롯의 거미줄';
    return {ok:true,status:200,json:async()=>({success:true,familiarity:'high',results:body.questions.map((q,i)=>({number:i+1,verdict:bad?'wrong':'ok',reason:bad?'책과 달라요':''}))})};
  };
  await p.login('teacher-pass');
  assert.equal(p.$('importPanel').hidden,true);
  const csv='도서ID,책 제목,지은이,단계,상태,번호,문제,보기1,보기2,보기3,보기4,정답\n,새 책,누군가,3,승인,1,새 질문,가,나,다,라,2\nQ001,어린 왕자,지은이,4,,1,바꾸면 안 됨,가,나,다,라,1\n,틀린 책,,3,,1,문제,가,나,다,라,9\n';
  const file=new p.w.File([csv],'문제.csv',{type:'text/csv'});
  if(!file.arrayBuffer) file.arrayBuffer=async()=>new TextEncoder().encode(csv).buffer;
  Object.defineProperty(p.$('importInput'),'files',{value:[file],configurable:true});
  await p.$('importInput').onchange();
  assert.equal(p.$('importPanel').hidden,false);
  assert.match(p.$('importSummary').textContent,/새로 저장 1 · 검토중으로 바꿈 0 · 건너뜀 1 · 고칠 곳 있음 1/);
  assert.match(p.$('importList').textContent,/4번째 줄: 정답은 1~4/);
  await p.click('importRunBtn');
  const added=books.find(b=>b.title==='새 책');
  assert.equal(added.status,'검토중','the file says 승인 but uploads are always 검토중');
  assert.match(added.memo,/\[AI 사실 확인 .*\] 문제 없음/);
  assert.equal(books[0].questions[0].text,'질문','approved quiz untouched');
  assert.match(p.$('importStatus').textContent,/검토중으로 저장 1권/);
  await p.click('approveOpenBtn');
  assert.equal(p.$('approvePanel').hidden,false);
  p.$('approveAll').checked=true;p.$('approveAll').onchange();
  await p.click('approveRunBtn');
  const status=Object.fromEntries(books.map(b=>[b.title,b.status]));
  assert.deepEqual(status,{'어린 왕자':'승인','만복이네 떡집':'승인','샬롯의 거미줄':'검토중','새 책':'승인'});
  assert.match(books[2].memo,/확인 필요 1번: 틀렸을 수 있음: 책과 달라요/);
  assert.match(p.$('approveStatus').textContent,/승인 2권 · 승인 안 함 1권/);
});
