(function (root, factory) {
  const model = factory(
    typeof module === 'object' && module.exports ? require('./quiz-model.js') : root.QuizModel,
    typeof module === 'object' && module.exports ? require('./school-model.js') : root.SchoolModel,
  );
  if (typeof module === 'object' && module.exports) module.exports = model;
  else root.QuizExport = model;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (QuizModel, SchoolModel) {
  'use strict';
  // 선생님 화면의 '시트로 내려받기'. 화면이 이미 받은 자료로 CSV를 만들 뿐, 서버에 아무것도 쓰지 않습니다.
  // 학생 이름은 파일에 넣지 않고, 책마다 몇 명이 읽었는지만 셉니다.

  // 문제 파일의 열. 한 줄이 한 문제이고, 앞의 다섯 열은 같은 책이면 반복합니다.
  // 새 책은 도서ID를 비워 두면 됩니다. 정답은 1~4 숫자(퀴즈문제 시트와 같음).
  const QUESTION_COLUMNS = ['도서ID', '책 제목', '지은이', '단계', '상태', '번호', '문제', '보기1', '보기2', '보기3', '보기4', '정답'];
  const BOOK_COLUMNS = ['책 제목', '지은이', '도서ID', '퀴즈 상태', '문제 수', '단계', '읽은 학생 수', '읽은 기록 수', '읽은 학년', '쪽수', '최근 기록일', '출제 요청 수', '필독서'];

  // 스프레드시트가 수식으로 읽지 않도록, =·+·@로 시작하는 칸은 앞에 '를 붙입니다.
  function cell(value) {
    let text = value === null || value === undefined ? '' : String(value);
    if (/^[=+@]/.test(text)) text = `'${text}`;
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  }
  // 엑셀·구글 시트에서 한글이 깨지지 않도록 UTF-8 BOM을 붙이고 줄바꿈은 CRLF로 씁니다.
  function toCSV(columns, rows) {
    return '﻿' + [columns, ...rows].map(row => row.map(cell).join(',')).join('\r\n') + '\r\n';
  }

  function questionRows(books) {
    const rows = [];
    for (const book of books || []) {
      (book.questions || []).forEach((q, i) => {
        const choices = [0, 1, 2, 3].map(k => q.choices?.[k] ?? '');
        rows.push([book.id || '', book.title || '', book.author || '', book.level ?? '', book.status || '', i + 1, q.text || '', ...choices, q.answer ?? '']);
      });
    }
    return rows;
  }

  function splitTitle(raw) {
    const text = String(raw || '').trim();
    return {title: text.replace(/\s*[(\[].*$/, '').trim() || text, author: ((/\(([^)]*)\)/.exec(text) || [])[1] || '').trim()};
  }
  function dateText(value) {
    const p = SchoolModel.dateParts(value);
    return p ? `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}` : '';
  }
  function mostCommon(values) {
    const counts = new Map();
    values.forEach(v => counts.set(v, (counts.get(v) || 0) + 1));
    let best = '', top = 0;
    counts.forEach((n, v) => { if (n > top) { best = v; top = n; } });
    return best;
  }

  // 퀴즈 도서, 출제 요청, 학생 독서 기록, 필독서를 책 제목(지은이·띄어쓰기·문장부호 제외)으로 묶습니다.
  function bookRows({books = [], requests = [], logs = [], requiredBooksByYear = {}} = {}) {
    const byKey = new Map();
    const entry = raw => {
      const key = QuizModel.normalizeTitle(raw);
      if (!key) return null;
      if (!byKey.has(key)) {
        const {title, author} = splitTitle(raw);
        byKey.set(key, {title, author, quiz: null, readers: new Set(), records: 0, grades: new Set(), pages: [], latest: '', requests: 0, required: []});
      }
      const e = byKey.get(key);
      if (!e.author) e.author = splitTitle(raw).author;
      return e;
    };
    books.forEach(book => {
      const e = entry(book.title);
      if (!e) return;
      e.quiz = book; e.title = book.title;
      if (book.author) e.author = book.author;
    });
    requests.forEach(request => { const e = entry(request.title); if (e) e.requests += Number(request.count) || 0; });
    (Array.isArray(logs) ? logs : []).forEach(r => {
      const e = entry(r?.[4]);
      if (!e) return;
      e.records++;
      e.readers.add(String(r[3] || ""));
      const grade = SchoolModel.gradeNumber(r[1]);
      if (Number.isInteger(grade) && grade > 0) e.grades.add(grade);
      const pages = Number(r[5]);
      if (pages > 0) e.pages.push(pages);
      const date = dateText(r[0]);
      if (date > e.latest) e.latest = date;
    });
    Object.entries(requiredBooksByYear || {}).forEach(([year, months]) => {
      Object.entries(months || {}).forEach(([month, classes]) => {
        Object.entries(classes || {}).forEach(([className, title]) => {
          const e = entry(title);
          if (e) e.required.push(`${year} ${month} ${className}`);
        });
      });
    });
    return [...byKey.values()]
      .sort((a, b) => b.readers.size - a.readers.size || b.requests - a.requests || a.title.localeCompare(b.title, 'ko'))
      .map(e => [
        e.title, e.author, e.quiz?.id || '', e.quiz ? e.quiz.status || '검토중' : '없음', e.quiz ? (e.quiz.questions || []).length : 0,
        e.quiz?.level ?? '', e.readers.size, e.records, [...e.grades].sort((a, b) => a - b).join(', '),
        mostCommon(e.pages), e.latest, e.requests, e.required.join(' / '),
      ]);
  }

  function stamp(date = new Date()) {
    const p = SchoolModel.dateParts(date);
    return p ? `${p.year}${String(p.month).padStart(2, '0')}${String(p.day).padStart(2, '0')}` : '';
  }

  return {
    QUESTION_COLUMNS, BOOK_COLUMNS, toCSV, questionRows, bookRows, stamp,
    questionsCSV: books => toCSV(QUESTION_COLUMNS, questionRows(books)),
    booksCSV: data => toCSV(BOOK_COLUMNS, bookRows(data)),
  };
});
