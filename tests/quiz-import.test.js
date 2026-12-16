const test = require('node:test');
const assert = require('node:assert/strict');
const QuizImport = require('../quiz-import.js');
const QuizExport = require('../quiz-export.js');

const HEAD = '도서ID,책 제목,지은이,단계,상태,번호,문제,보기1,보기2,보기3,보기4,정답';
const books = [
  {id: 'Q001', title: '어린 왕자', author: '생텍쥐페리', level: '4', status: '승인', memo: '', questions: [{text: '왕자가 사는 곳은?', choices: ['B612', '지구', '달', '화성'], answer: 1}]},
  {id: 'Q002', title: '만복이네 떡집', author: '김리리', level: '3', status: '검토중', memo: '메모', questions: [{text: '옛 문제', choices: ['a', 'b', 'c', 'd'], answer: 2}]},
];

test('a downloaded question sheet uploads back unchanged as nothing to do', () => {
  const csv = QuizExport.questionsCSV(books);
  const plan = QuizImport.plan(csv, books);
  assert.equal(plan.error, undefined);
  assert.deepEqual(plan.books.map(b => b.action), ['skip', 'skip']);
  assert.match(plan.books[0].reason, /승인된 퀴즈/);
  assert.match(plan.books[1].reason, /바뀐 내용이 없어요/);
});

test('new books are created, review quizzes replaced, approved quizzes never touched', () => {
  const csv = [HEAD,
    ',샬롯의 거미줄,E. B. 화이트,4,승인,1,거미 이름은?,샬롯,윌버,템플턴,펀,1',
    ',샬롯의 거미줄,E. B. 화이트,4,,2,"돼지 이름은, 무엇?",샬롯,윌버,,,2',
    'Q002,만복이네 떡집,김리리,3,,1,새 문제,가,나,다,라,4',
    'Q001,어린 왕자,생텍쥐페리,4,,1,바꾼 문제,가,나,다,라,1'].join('\r\n');
  const plan = QuizImport.plan(csv, books);
  const by = Object.fromEntries(plan.books.map(b => [b.book.title, b]));
  assert.equal(by['샬롯의 거미줄'].action, 'create');
  assert.equal(by['샬롯의 거미줄'].questions.length, 2);
  assert.equal(by['샬롯의 거미줄'].questions[1].text, '돼지 이름은, 무엇?');
  assert.equal(by['만복이네 떡집'].action, 'replace');
  assert.equal(by['만복이네 떡집'].book.id, 'Q002');
  assert.equal(by['만복이네 떡집'].questions[0].answer, 4);
  assert.equal(by['어린 왕자'].action, 'skip');
});

test('a new book row without 도서ID matches an existing quiz by title', () => {
  const plan = QuizImport.plan([HEAD, ',만복이네떡집,김리리,3,,1,새 문제,가,나,다,라,2'].join('\n'), books);
  assert.equal(plan.books[0].action, 'replace');
  assert.equal(plan.books[0].book.id, 'Q002');
});

test('row problems are listed with line numbers and that book is skipped', () => {
  const csv = [HEAD,
    ',책 하나,,3,,1,문제,가,나,다,라,5',
    ',책 하나,,3,,2,,가,나,다,라,1',
    ',책 하나,,3,,3,문제,가,,다,라,1',
    ',책 하나,,3,,4,문제,가,나,,,3',
    'Q999,없는 책,,3,,1,문제,가,나,다,라,1',
    ',좋은 책,,3,,1,문제,가,나,다,라,1'].join('\n');
  const plan = QuizImport.plan(csv, books);
  const by = Object.fromEntries(plan.books.map(b => [b.book.title, b]));
  assert.equal(by['책 하나'].action, 'error');
  assert.equal(by['책 하나'].errors.length, 4);
  assert.match(by['책 하나'].errors[0], /^2번째 줄/);
  assert.equal(by['없는 책'].action, 'error');
  assert.match(by['없는 책'].errors.join(' '), /도서ID/);
  assert.equal(by['좋은 책'].action, 'create');
});

test('formula guards from the download are removed and missing columns are explained', () => {
  const plan = QuizImport.plan([HEAD, ",수 책,,3,,1,'=1+1은?,'+2,3,4,5,1"].join('\n'), books);
  assert.equal(plan.books[0].questions[0].text, '=1+1은?');
  assert.equal(plan.books[0].questions[0].choices[0], '+2');
  assert.match(QuizImport.plan('책 제목,문제\n어린 왕자,질문', books).error, /보기1/);
  assert.match(QuizImport.plan('', books).error, /비어/);
});
