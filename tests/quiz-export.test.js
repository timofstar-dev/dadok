const test=require('node:test');
const assert=require('node:assert/strict');
const X=require('../quiz-export.js');

const parse=csv=>{
  // 따옴표 안의 쉼표·줄바꿈을 지키는 작은 CSV 읽기(테스트용).
  const rows=[];let row=[],cell='',q=false;
  const text=csv.replace(/^﻿/,'');
  for(let i=0;i<text.length;i++){const c=text[i];
    if(q){if(c==='"'&&text[i+1]==='"'){cell+='"';i++;}else if(c==='"')q=false;else cell+=c;}
    else if(c==='"')q=true;else if(c===','){row.push(cell);cell='';}
    else if(c==='\r'){}else if(c==='\n'){row.push(cell);rows.push(row);row=[];cell='';}else cell+=c;}
  return rows;
};

test('question CSV has one row per question in the upload layout, with a BOM for Excel',()=>{
  const csv=X.questionsCSV([
    {id:'Q001',title:'어린 왕자',author:'생텍쥐페리',level:4,status:'승인',questions:[
      {text:'여우가 한 말은?\n(하나만)',choices:['길들인다, "책임"','장미','',''],answer:1},
      {text:'=SUM(A1)',choices:['가','나','다','라'],answer:4}]},
    {id:'Q002',title:'빈 책',status:'검토중',questions:[]},
  ]);
  assert.ok(csv.startsWith('﻿'));
  assert.ok(csv.includes('\r\n'));
  const rows=parse(csv);
  assert.deepEqual(rows[0],['도서ID','책 제목','지은이','단계','상태','번호','문제','보기1','보기2','보기3','보기4','정답']);
  assert.deepEqual(rows[1],['Q001','어린 왕자','생텍쥐페리','4','승인','1','여우가 한 말은?\n(하나만)','길들인다, "책임"','장미','','','1']);
  assert.equal(rows[2][6],"'=SUM(A1)",'a formula-like cell is not run by the spreadsheet');
  assert.equal(rows[2][11],'4');
  assert.equal(rows.length,3,'a quiz with no questions adds no rows');
});

test('book list merges quizzes, requests, reading records and required books by title',()=>{
  const rows=X.bookRows({
    books:[{id:'Q001',title:'어린 왕자',author:'생텍쥐페리',level:4,status:'승인',questions:[{},{},{}]}],
    requests:[{title:'만복이네 떡집(김리리)',count:2}],
    logs:[
      ['2026-10-01','3학년','아시아반','가람','만복이네 떡집 (김리리)',80,'',20],
      ['2026-11-02T00:30:00.000Z','4','유럽반','누리','만복이네떡집',80,'',20],
      ['2026-09-01','4','유럽반','누리','만복이네 떡집',82,'',20],
      ['2025-05-01','5','옛반','하늘','어린왕자(생텍쥐페리)',120,'',25],
      ['2026-05-01','','','',' ',0,'',0],
    ],
    requiredBooksByYear:{2026:{'11월':{'아시아반':'샬롯의 거미줄'}}},
  });
  assert.equal(rows.length,3);
  const [manbok,prince,charlotte]=rows;
  assert.deepEqual(manbok,['만복이네 떡집','김리리','','없음',0,'',2,3,'3, 4',80,'2026-11-02',2,'']);
  assert.deepEqual(prince,['어린 왕자','생텍쥐페리','Q001','승인',3,4,1,1,'5',120,'2025-05-01',0,'']);
  assert.deepEqual(charlotte,['샬롯의 거미줄','','','없음',0,'',0,0,'','','',0,'2026 11월 아시아반']);
  assert.equal(X.BOOK_COLUMNS.length,manbok.length);
});

test('file names use the Seoul date',()=>{
  assert.equal(X.stamp(new Date('2026-12-16T16:00:00Z')),'20261217');
});
