(function (root, factory) {
  const model = factory(typeof module === 'object' && module.exports ? require('./quiz-model.js') : root.QuizModel);
  if (typeof module === 'object' && module.exports) module.exports = model;
  else root.QuizImport = model;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (QuizModel) {
  'use strict';
  // 선생님 화면의 '문제 시트 올리기'. 내려받은 퀴즈 문제 CSV와 같은 열로 만든 파일을 읽어
  // 책마다 무엇을 할지(새로 만들기·검토중 퀴즈 바꾸기·건너뛰기) 계획을 세웁니다. 저장은 teacher.js가 합니다.
  // 승인된 퀴즈는 학생이 풀고 있으므로 올리기로 바꾸지 않습니다. 편집 화면에서 직접 고칩니다.
  const MAX_QUESTIONS = 30;

  function parseCSV(text) {
    const src = String(text || '').replace(/^﻿/, '');
    const rows = [];
    let row = [], cell = '', quoted = false, i = 0;
    while (i < src.length) {
      const c = src[i];
      if (quoted) {
        if (c === '"' && src[i + 1] === '"') { cell += '"'; i += 2; continue; }
        if (c === '"') { quoted = false; i++; continue; }
        cell += c; i++; continue;
      }
      if (c === '"' && cell === '') { quoted = true; i++; continue; }
      if (c === ',') { row.push(cell); cell = ''; i++; continue; }
      if (c === '\r' || c === '\n') {
        row.push(cell); rows.push(row); row = []; cell = '';
        i += c === '\r' && src[i + 1] === '\n' ? 2 : 1; continue;
      }
      cell += c; i++;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    return rows;
  }
  // 내려받기에서 수식 막이로 붙인 '는 떼어 냅니다.
  const clean = value => String(value ?? '').replace(/^'(?=[=+@])/, '').trim();
  const sameQuestions = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const normalizeQuestions = list => (list || []).map(q => ({text: String(q.text || '').trim(), choices: [0, 1, 2, 3].map(k => String(q.choices?.[k] ?? '').trim()), answer: Number(q.answer) || null}));

  function plan(text, books = []) {
    const rows = parseCSV(text).filter(r => r.some(v => clean(v)));
    if (!rows.length) return {error: '파일이 비어 있어요.', books: []};
    const header = rows[0].map(clean);
    const col = name => header.indexOf(name);
    const need = ['책 제목', '문제', '보기1', '보기2', '정답'];
    const missing = need.filter(n => col(n) < 0);
    if (missing.length) return {error: `첫 줄에 ${missing.join(', ')} 열이 없어요. ‘퀴즈 문제 내려받기’로 받은 파일의 첫 줄을 그대로 써 주세요.`, books: []};
    const get = (r, name) => (col(name) < 0 ? '' : clean(r[col(name)]));
    const byId = new Map(books.map(b => [String(b.id), b]));
    const groups = new Map();
    rows.slice(1).forEach((r, k) => {
      const line = k + 2, id = get(r, '도서ID'), title = get(r, '책 제목');
      const key = id ? `id:${id}` : `t:${QuizModel.normalizeTitle(title)}`;
      if (!groups.has(key)) groups.set(key, {id, title, author: get(r, '지은이'), level: get(r, '단계'), lines: [], errors: [], entries: []});
      const g = groups.get(key);
      if (!g.title && title) g.title = title;
      if (!g.author) g.author = get(r, '지은이');
      if (!g.level) g.level = get(r, '단계');
      const choices = [1, 2, 3, 4].map(n => get(r, `보기${n}`));
      const answerText = get(r, '정답'), answer = /^[1-4]$/.test(answerText) ? Number(answerText) : null;
      const problems = [];
      if (!get(r, '문제')) problems.push('문제가 비어 있어요');
      const filled = choices.filter(Boolean).length;
      if (filled < 2) problems.push('보기가 2개 이상 있어야 해요');
      else if (choices.findIndex(v => !v) >= 0 && choices.findIndex(v => !v) < choices.findLastIndex(v => v)) problems.push('빈 보기 뒤에 보기가 있어요. 보기1부터 차례로 채워 주세요');
      if (!answer) problems.push('정답은 1~4 숫자로 써 주세요');
      else if (!choices[answer - 1]) problems.push(`정답 ${answer}번 보기가 비어 있어요`);
      problems.forEach(p => g.errors.push(`${line}번째 줄: ${p}`));
      const number = Number(get(r, '번호'));
      g.entries.push({line, number: Number.isFinite(number) && get(r, '번호') ? number : Infinity, question: {text: get(r, '문제'), choices, answer}});
    });

    const seenIds = new Set();
    const result = [...groups.values()].map(g => {
      const entries = g.entries.sort((a, b) => a.number - b.number || a.line - b.line);
      const questions = entries.map(e => e.question);
      let existing = null;
      if (g.id) {
        existing = byId.get(g.id) || null;
        if (!existing) g.errors.unshift(`도서ID ${g.id}인 퀴즈가 없어요. 새 책이면 도서ID 칸을 비워 주세요.`);
      } else existing = QuizModel.findQuizBook(books, g.title);
      if (!g.title && !existing) g.errors.unshift('책 제목이 비어 있어요.');
      if (questions.length > MAX_QUESTIONS) g.errors.push(`문제는 한 책에 ${MAX_QUESTIONS}개까지예요. 지금 ${questions.length}개예요.`);
      if (g.level && !(/^\d{1,2}$/.test(g.level) && Number(g.level) >= 1 && Number(g.level) <= 12)) g.errors.push('단계는 1~12 숫자로 써 주세요.');
      if (existing && seenIds.has(existing.id)) g.errors.push(`같은 퀴즈(${existing.id})가 파일에 두 번 나와요. 한 곳으로 모아 주세요.`);
      if (existing) seenIds.add(existing.id);
      const book = {
        id: existing?.id || '', title: existing && !g.title ? existing.title : g.title,
        author: g.author || existing?.author || '', level: g.level || (existing?.level ?? ''), memo: existing?.memo || '',
      };
      let action, reason = '';
      if (g.errors.length) { action = 'error'; }
      else if (!existing) { action = 'create'; }
      else if (existing.status === '승인') { action = 'skip'; reason = '승인된 퀴즈라 바꾸지 않았어요. 고치려면 편집 화면에서 직접 고쳐 주세요.'; }
      else if (sameQuestions(normalizeQuestions(existing.questions), normalizeQuestions(questions)) && String(book.level) === String(existing.level ?? '') && book.author === (existing.author || '')) { action = 'skip'; reason = '바뀐 내용이 없어요.'; }
      else { action = 'replace'; reason = `${existing.status || '검토중'} 퀴즈의 ${existing.questions?.length || 0}문제를 새 ${questions.length}문제로 바꿔요.`; }
      return {book, existing, questions, action, reason, errors: g.errors, label: book.author ? `${book.title} (${book.author})` : book.title};
    });
    return {books: result};
  }

  return {parseCSV, plan, MAX_QUESTIONS};
});
