'use strict';
// 선생님 퀴즈 관리 화면. 학생 화면(app.js)과 같은 Apps Script 배포를 씁니다.
// 비밀번호는 메모리에만 두고 저장하지 않습니다. 모든 권한 확인은 서버가 합니다.
const TEACHER_API_URL = 'https://script.google.com/macros/s/AKfycby6p6rz82mRayL_v6uUquzeeT31WZSSKKbsKGF07r9eFQe7ocrl-3gtNG7oMeWZA0xU/exec';
const $ = id => document.getElementById(id);
const STATUSES = {검토중: 'is-review', 승인: 'is-approved', 보류: 'is-hold'};
const MESSAGES = {
  WRONG_PASSWORD: '비밀번호가 맞지 않아요.',
  TEACHER_NOT_CONFIGURED: '선생님 비밀번호가 아직 설정되지 않았어요. Apps Script 편집기의 프로젝트 설정 > 스크립트 속성에 TEACHER_PASSWORD를 추가해 주세요.',
  TOO_MANY_ATTEMPTS: '비밀번호가 여러 번 틀려서 15분 동안 잠겼어요. 잠시 뒤 다시 시도해 주세요.',
  TITLE_REQUIRED: '책 제목을 입력해 주세요.',
  INVALID_LEVEL: '단계는 1~12 사이 숫자로 입력해 주세요.',
  QUESTIONS_REQUIRED: '문제를 하나 이상 만들어 주세요.',
  TOO_MANY_QUESTIONS: '문제는 30개까지 만들 수 있어요.',
  DUPLICATE_TITLE: '같은 제목의 퀴즈가 이미 있어요. 목록에서 그 퀴즈를 열어 고쳐 주세요.',
  NO_VALID_QUESTIONS: '올바른 문제가 없어서 승인할 수 없어요.',
  QUIZ_NOT_FOUND: '퀴즈를 찾지 못했어요. 목록을 새로 불러왔으니 다시 열어 주세요.',
  REQUEST_NOT_FOUND: '이미 처리된 요청이에요.',
  PAPER_NOT_FOUND: '이 접수번호를 찾지 못했어요. 새로고침해 주세요.',
  PAPER_ALREADY_DONE: '이미 채점했거나 취소한 문제지예요.',
  INVALID_CORRECT: '맞은 개수를 다시 확인해 주세요.',
  ALREADY_CERTIFIED: '이 학생은 이미 화면 퀴즈로 이 책을 인증했어요. 이 문제지는 취소해 주세요.',
  PHOTO_TYPE: '사진(JPG·PNG) 파일만 올릴 수 있어요.',
  PHOTO_TOO_BIG: '사진 한 장이 너무 커요. 다시 찍어서 올려 주세요.',
  TOO_MANY_PHOTOS: '책 한 권에는 사진을 60장까지 올릴 수 있어요.',
  NO_PHOTOS: '먼저 책 사진을 올려 주세요.',
  AI_NOT_CONFIGURED: 'AI 키가 아직 설정되지 않았어요. Apps Script 편집기의 프로젝트 설정 > 스크립트 속성에 GEMINI_API_KEY를 추가해 주세요.',
  AI_BAD_KEY: 'AI 키가 맞지 않거나 만료됐어요. Google AI Studio에서 키를 확인해 주세요.',
  AI_RATE_LIMIT: '오늘 쓸 수 있는 무료 AI 사용량을 다 썼거나 요청이 너무 많아요. 잠시 뒤나 내일 다시 시도해 주세요.',
  AI_BUSY: 'AI 서버가 지금 바빠요. 1~2분 뒤 다시 눌러 주세요.',
  AI_FAILED: 'AI가 초안을 만들지 못했어요. 잠시 뒤 다시 시도해 주세요.',
  AI_BAD_OUTPUT: 'AI가 쓸 수 있는 문제를 만들지 못했어요. 사진이 잘 보이는지 확인하고 다시 시도해 주세요.',
};
const PHOTO_MAX_SIDE = 1600, PHOTO_QUALITY = 0.82;
let password = '', overview = {books: [], requests: [], paper: []}, editing = null, dirty = false, busy = false;

function errorMessage(res) {
  if (res?.error === 'INVALID_QUESTION') return `${res.number}번 문제를 확인해 주세요. 문제, 보기 2개 이상, 정답이 모두 있어야 하고 정답 보기는 비어 있으면 안 돼요.`;
  if (res?.error === 'AI_FAILED' && res.detail) return `${MESSAGES.AI_FAILED} (오류: ${res.status} ${res.detail})`;
  return MESSAGES[res?.error] || '서버 응답을 확인하지 못했어요. 잠시 뒤 다시 시도해 주세요.';
}
async function call(action, payload = {}, timeout = 30000) {
  const response = await fetch(TEACHER_API_URL, {method: 'POST', body: JSON.stringify({action, password, ...payload}), signal: AbortSignal.timeout(timeout)});
  if (!response.ok) throw new Error('NETWORK');
  return response.json();
}
function setBusy(value) {
  busy = value;
  document.querySelectorAll('#appView button, #loginBtn, #photoInput').forEach(b => { b.disabled = value; });
}
function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
function badge(status) { return el('span', `status-badge ${STATUSES[status] || ''}`, status || '검토중'); }

async function loadOverview() {
  const res = await call('teacherOverview');
  if (!res?.success) throw Object.assign(new Error('REJECTED'), {res});
  overview = {books: res.books || [], requests: res.requests || [], paper: res.paper || []};
  renderList();
}

$('loginForm').onsubmit = async e => {
  e.preventDefault(); if (busy) return;
  password = $('passwordInput').value;
  setBusy(true); $('loginStatus').textContent = '확인하고 있어요.';
  try {
    await loadOverview();
    $('passwordInput').value = '';
    $('loginView').hidden = true; $('appView').hidden = false; $('loginStatus').textContent = '';
    $('quizHeading').focus?.();
  } catch (error) {
    password = '';
    $('loginStatus').textContent = errorMessage(error.res);
  } finally { setBusy(false); }
};

// ── AI '확인 필요' 표시 ─────────────────────────────
// 표시는 메모에 "확인 필요 3번: 이유" 줄로 남습니다. 시트 구조를 바꾸지 않고, 선생님이 '확인했어요'를 누르면 그 줄이 지워집니다.
const FLAG_LINE = /^확인 필요 (\d+)번: (.*)$/;
const WHOLE_FLAG = /^전체 확인 필요: /;
function memoFlags(memo) {
  const flags = new Map();
  String(memo || '').split('\n').forEach(line => { const m = FLAG_LINE.exec(line.trim()); if (m) flags.set(Number(m[1]), m[2]); });
  return flags;
}
function flagSummary(memo) {
  const count = memoFlags(memo).size, whole = String(memo || '').split('\n').some(l => WHOLE_FLAG.test(l.trim()));
  if (!count && !whole) return '';
  return `확인 필요${count ? ` ${count}문제` : ''}${whole ? `${count ? ' · ' : ' '}전체 내용` : ''}`;
}
// 문제 하나를 지우면 뒤 번호의 표시도 한 칸씩 당깁니다.
function shiftMemoFlags(memo, removed) {
  return String(memo || '').split('\n').flatMap(line => {
    const m = FLAG_LINE.exec(line.trim());
    if (!m) return [line];
    const n = Number(m[1]);
    if (n === removed) return [];
    return [n > removed ? `확인 필요 ${n - 1}번: ${m[2]}` : line];
  }).join('\n');
}
function dropMemoFlag(memo, number) {
  return String(memo || '').split('\n').filter(line => Number(FLAG_LINE.exec(line.trim())?.[1]) !== number).join('\n');
}

function renderList() {
  const filter = $('statusFilter').value, list = $('bookList');
  list.replaceChildren();
  const visible = book => !filter || (filter === '확인필요' ? book.status !== '승인' && flagSummary(book.memo) : book.status === filter);
  overview.books.filter(visible).forEach(book => {
    const item = el('li'), button = el('button', 'book-card');
    button.type = 'button';
    const head = el('span', 'book-card-head');
    head.append(el('strong', '', book.author ? `${book.title} (${book.author})` : book.title), badge(book.status));
    button.append(head, el('span', 'book-card-meta', `${book.level ? `${book.level}단계 · ` : ''}${book.questions.length}문제 · ${book.id}`));
    const flags = flagSummary(book.memo);
    if (flags) button.append(el('span', 'flag-chip', flags));
    if (book.memo) button.append(el('span', 'book-card-memo', book.memo));
    button.onclick = () => openEditor(book);
    item.append(button); list.append(item);
  });
  if (!list.childElementCount) list.append(el('li', 'empty-note', filter === '확인필요' ? '확인이 필요한 AI 초안이 없어요.' : filter ? `${filter} 상태인 퀴즈가 없어요.` : '아직 퀴즈가 없어요. ‘새 퀴즈’로 만들어 보세요.'));

  const body = $('requestList');
  body.replaceChildren();
  overview.requests.forEach(request => {
    const row = body.insertRow();
    row.insertCell().textContent = request.title;
    row.insertCell().textContent = `${request.count}명`;
    row.insertCell().textContent = request.latest;
    const actions = row.insertCell(); actions.className = 'request-actions';
    const make = el('button', 'button is-small is-info is-light', '퀴즈 만들기'); make.type = 'button';
    make.onclick = () => openEditor({id: '', title: request.title.replace(/\s*[(\[].*$/, ''), author: (/\(([^)]*)\)/.exec(request.title) || [])[1] || '', level: null, status: '검토중', memo: '', questions: []});
    const done = el('button', 'button is-small is-light', '완료'); done.type = 'button';
    done.onclick = () => closeRequest(request.title);
    actions.append(make, done);
  });
  if (!body.rows.length) { const cell = body.insertRow().insertCell(); cell.colSpan = 4; cell.className = 'empty-note'; cell.textContent = '열려 있는 출제 요청이 없어요.'; }
  renderPaper();
}
// 종이 퀴즈: 학생이 출력한 문제지를 채점해 맞은 개수를 넣습니다.
function renderPaper() {
  const body = $('paperList'), list = overview.paper || [];
  body.replaceChildren();
  $('paperCount').textContent = list.length ? String(list.length) : '';
  list.forEach(p => {
    const row = body.insertRow();
    row.insertCell().append(el('strong', '', p.code));
    row.insertCell().textContent = `${p.grade} ${p.className} ${p.studentName}`;
    row.insertCell().textContent = p.bookTitle;
    row.insertCell().textContent = p.readDate;
    const scoreCell = row.insertCell(), wrap = el('label', 'paper-score');
    const input = el('input', 'input is-small'); input.type = 'number'; input.min = '0'; input.max = String(p.total || 10); input.inputMode = 'numeric';
    input.setAttribute('aria-label', `${p.code} ${p.studentName} 맞은 개수`);
    wrap.append(input, el('span', '', `/ ${p.total || '?'}`)); scoreCell.append(wrap);
    const actions = row.insertCell(); actions.className = 'request-actions';
    const gradeBtn = el('button', 'button is-small is-success', '채점'); gradeBtn.type = 'button';
    gradeBtn.onclick = () => gradePaper(p, input.value.trim());
    input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); gradePaper(p, input.value.trim()); } });
    const cancel = el('button', 'button is-small is-light', '취소'); cancel.type = 'button';
    cancel.onclick = () => cancelPaper(p);
    actions.append(gradeBtn, cancel);
  });
  if (!body.rows.length) { const cell = body.insertRow().insertCell(); cell.colSpan = 6; cell.className = 'empty-note'; cell.textContent = '채점할 종이 퀴즈가 없어요.'; }
}
async function gradePaper(p, value) {
  if (busy) return;
  if (!/^\d+$/.test(value) || Number(value) > (p.total || 99)) { $('globalStatus').textContent = `${p.code}: 맞은 개수를 0~${p.total}의 숫자로 넣어 주세요.`; return; }
  setBusy(true);
  try {
    const res = await call('teacherGradePaper', {code: p.code, correct: Number(value)});
    if (!res?.success) { $('globalStatus').textContent = `${p.code}: ${errorMessage(res)}`; return; }
    await loadOverview();
    $('globalStatus').textContent = res.passed
      ? `${p.code} ${p.studentName}: ${res.score}점 통과! ${res.steps}걸음을 기록했어요.`
      : `${p.code} ${p.studentName}: ${res.score}점이라 통과하지 못했어요. ${res.retryDate}부터 다시 도전할 수 있어요.`;
  } catch { $('globalStatus').textContent = '채점 결과를 확인하지 못했어요. 새로고침해서 목록을 확인해 주세요.'; }
  finally { setBusy(false); }
}
async function cancelPaper(p) {
  if (busy || !confirm(`${p.code} ${p.studentName} 학생의 종이 퀴즈를 취소할까요? 걸음은 기록되지 않아요.`)) return;
  setBusy(true);
  try {
    const res = await call('teacherCancelPaper', {code: p.code});
    await loadOverview();
    $('globalStatus').textContent = res?.success ? `${p.code} 종이 퀴즈를 취소했어요.` : `${p.code}: ${errorMessage(res)}`;
  } catch { $('globalStatus').textContent = '취소 결과를 확인하지 못했어요. 새로고침해 주세요.'; }
  finally { setBusy(false); }
}
$('statusFilter').onchange = renderList;

function questionBlock(question, index, flag) {
  const item = el('li', `question-item${flag ? ' is-flagged' : ''}`), set = el('fieldset');
  const legend = el('legend', '', `${index + 1}번 문제`);
  const text = el('textarea', 'textarea question-text'); text.rows = 2; text.value = question.text || ''; text.setAttribute('aria-label', `${index + 1}번 문제 내용`);
  set.append(legend);
  if (flag) {
    const box = el('div', 'flag-box'), ok = el('button', 'button is-small is-warning is-light', '확인했어요');
    ok.type = 'button';
    ok.onclick = () => {
      $('edMemo').value = dropMemoFlag($('edMemo').value, index + 1);
      item.classList.remove('is-flagged'); box.remove(); dirty = true;
      $('editorStatus').textContent = `${index + 1}번 확인 표시를 지웠어요. ‘저장’을 눌러야 반영돼요.`;
    };
    box.append(el('span', 'flag-chip', '확인 필요'), el('span', 'flag-reason', flag), ok);
    set.append(box);
  }
  set.append(text);
  if (question.source) set.append(el('p', 'question-source', `AI 초안 근거: ${question.source}`));
  for (let i = 0; i < 4; i++) {
    const row = el('div', 'choice-row'), radio = el('input'), input = el('input', 'input is-small choice-text');
    radio.type = 'radio'; radio.name = `answer-${index}`; radio.value = String(i + 1); radio.checked = question.answer === i + 1;
    radio.setAttribute('aria-label', `${index + 1}번 문제 정답: 보기 ${i + 1}`);
    input.value = question.choices?.[i] || ''; input.placeholder = `보기 ${i + 1}${i >= 2 ? ' (선택)' : ''}`; input.setAttribute('aria-label', `${index + 1}번 문제 보기 ${i + 1}`);
    row.append(radio, input); set.append(row);
  }
  const remove = el('button', 'button is-small is-white remove-question', '이 문제 지우기'); remove.type = 'button';
  remove.onclick = () => {
    const all = collectQuestions(); all.splice(index, 1);
    $('edMemo').value = shiftMemoFlags($('edMemo').value, index + 1);
    renderQuestions(all); dirty = true;
  };
  set.append(remove); item.append(set);
  return item;
}
function renderQuestions(questions) {
  const flags = memoFlags($('edMemo').value);
  $('questionList').replaceChildren(...questions.map((q, i) => questionBlock(q, i, flags.get(i + 1))));
}
function collectQuestions() {
  return [...$('questionList').children].map(item => ({
    text: item.querySelector('.question-text').value.trim(),
    choices: [...item.querySelectorAll('.choice-text')].map(input => input.value.trim()),
    answer: Number(item.querySelector('input[type=radio]:checked')?.value) || null,
  }));
}
function openEditor(book) {
  editing = {id: book.id, status: book.status || '검토중'};
  $('editorHeading').textContent = book.id ? `퀴즈 편집 · ${book.id}` : '새 퀴즈';
  $('editorBadge').replaceWith(Object.assign(badge(editing.status), {id: 'editorBadge'}));
  $('edTitle').value = book.title || ''; $('edAuthor').value = book.author || ''; $('edLevel').value = book.level || ''; $('edMemo').value = book.memo || '';
  renderQuestions(book.questions.length ? book.questions : [{text: '', choices: ['', '', '', ''], answer: null}]);
  $('editorStatus').textContent = ''; $('globalStatus').textContent = '';
  $('listView').hidden = true; $('editorView').hidden = false; dirty = false;
  $('aiStatus').textContent = ''; $('photoProgress').hidden = true;
  $('editorHeading').focus();
  refreshPhotos();
}
function closeEditor() {
  if (dirty && !confirm('저장하지 않은 내용이 있어요. 목록으로 돌아갈까요?')) return;
  editing = null; dirty = false;
  $('editorView').hidden = true; $('listView').hidden = false;
}
$('editorView').addEventListener('input', () => { dirty = true; });
$('editorView').addEventListener('change', () => { dirty = true; });
$('backBtn').onclick = closeEditor;
$('newQuizBtn').onclick = () => openEditor({id: '', title: '', author: '', level: null, status: '검토중', memo: '', questions: []});
$('addQuestionBtn').onclick = () => {
  const all = collectQuestions();
  all.push({text: '', choices: ['', '', '', ''], answer: null});
  renderQuestions(all); dirty = true;
  $('questionList').lastElementChild.querySelector('textarea').focus();
};

// 저장한 뒤 필요하면 상태를 바꿉니다. 승인된 퀴즈를 고치면 학생 화면에 바로 반영됩니다.
async function save(nextStatus) {
  if (busy || !editing) return;
  setBusy(true); $('editorStatus').textContent = '저장하고 있어요.';
  try {
    const book = {id: editing.id, title: $('edTitle').value.trim(), author: $('edAuthor').value.trim(), level: $('edLevel').value.trim(), memo: $('edMemo').value.trim()};
    const saved = await call('teacherSaveQuiz', {book, questions: collectQuestions()});
    if (!saved?.success) { $('editorStatus').textContent = errorMessage(saved); return; }
    editing.id = saved.id; dirty = false;
    let message = '저장했어요.';
    if (nextStatus && nextStatus !== editing.status) {
      const changed = await call('teacherSetStatus', {bookId: saved.id, status: nextStatus});
      if (!changed?.success) message = `저장은 했지만 상태를 바꾸지 못했어요. ${errorMessage(changed)}`;
      else message = nextStatus === '승인' ? '저장하고 승인했어요. 이제 학생들이 이 퀴즈를 풀 수 있어요.' : `저장하고 ‘${nextStatus}’ 상태로 바꿨어요. 학생에게는 보이지 않아요.`;
    }
    await loadOverview();
    const fresh = overview.books.find(b => b.id === saved.id);
    if (fresh) openEditor(fresh);
    $('editorStatus').textContent = message;
  } catch (error) {
    if (error.res) { $('editorStatus').textContent = errorMessage(error.res); }
    else $('editorStatus').textContent = '저장 결과를 확인하지 못했어요. 목록을 새로 불러와 저장됐는지 확인해 주세요.';
  } finally { setBusy(false); }
}
$('saveBtn').onclick = () => save(null);
$('approveBtn').onclick = () => save('승인');
$('reviewBtn').onclick = () => save('검토중');
$('holdBtn').onclick = () => save('보류');

async function closeRequest(title) {
  if (busy) return;
  setBusy(true);
  try {
    const res = await call('teacherCloseRequest', {title});
    await loadOverview();
    $('globalStatus').textContent = res?.success ? `‘${title}’ 요청을 완료로 바꿨어요.` : errorMessage(res);
  } catch { $('globalStatus').textContent = '요청 처리 결과를 확인하지 못했어요. 새로고침해 주세요.'; }
  finally { setBusy(false); }
}
window.addEventListener('beforeunload', e => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });

// ── 책 사진과 AI 초안 ─────────────────────────────
let photoCount = 0;
function photoTitle() { return $('edTitle').value.trim(); }
function showPhotoCount(count) {
  photoCount = count;
  $('photoCount').textContent = count ? `이 책 사진 ${count}장이 올라와 있어요.` : '아직 올린 사진이 없어요.';
}
async function refreshPhotos() {
  const title = photoTitle();
  if (!title) { $('photoCount').textContent = '책 제목을 먼저 입력하면 사진을 올릴 수 있어요.'; photoCount = 0; return; }
  try {
    const res = await call('teacherListPhotos', {title});
    if (res?.success && title === photoTitle()) showPhotoCount(res.count);
  } catch { $('photoCount').textContent = '올린 사진 수를 확인하지 못했어요.'; }
}
$('edTitle').addEventListener('change', refreshPhotos);

// 휴대폰 사진은 크니까 긴 쪽 1600px JPEG로 줄여서 보냅니다. 줄일 수 없는 환경이면 원본을 보냅니다.
async function shrinkPhoto(file) {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, PHOTO_MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale); canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('NO_CANVAS');
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return {data: canvas.toDataURL('image/jpeg', PHOTO_QUALITY), mimeType: 'image/jpeg'};
  } catch {
    const data = await new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = reject; r.readAsDataURL(file); });
    return {data, mimeType: file.type};
  }
}

$('photoInput').onchange = async () => {
  const files = [...$('photoInput').files].sort((a, b) => a.lastModified - b.lastModified || a.name.localeCompare(b.name, 'ko', {numeric: true}));
  $('photoInput').value = '';
  const title = photoTitle();
  if (busy || !files.length) return;
  if (!title) { $('aiStatus').textContent = '책 제목을 먼저 입력해 주세요.'; return; }
  setBusy(true);
  const bar = $('photoProgress'); bar.hidden = false; bar.max = files.length; bar.value = 0;
  let done = 0;
  try {
    for (const file of files) {
      $('aiStatus').textContent = `사진을 올리고 있어요. (${done + 1}/${files.length})`;
      const photo = await shrinkPhoto(file);
      const res = await call('teacherUploadPhoto', {title, data: photo.data, mimeType: photo.mimeType, index: photoCount}, 60000);
      if (!res?.success) { $('aiStatus').textContent = `${done}장을 올렸어요. ${errorMessage(res)}`; return; }
      showPhotoCount(res.count); done++; bar.value = done;
    }
    $('aiStatus').textContent = `사진 ${done}장을 올렸어요. 다 올렸으면 ‘AI 초안 만들기’를 눌러 주세요.`;
  } catch {
    $('aiStatus').textContent = `${done}장을 올린 뒤 연결이 끊겼어요. 남은 사진을 다시 올려 주세요.`;
  } finally { setBusy(false); bar.hidden = true; }
};

$('draftBtn').onclick = async () => {
  const title = photoTitle();
  if (busy) return;
  if (!title) { $('aiStatus').textContent = '책 제목을 먼저 입력해 주세요.'; return; }
  if (!photoCount) { $('aiStatus').textContent = MESSAGES.NO_PHOTOS; return; }
  const hasQuestions = collectQuestions().some(q => q.text || q.choices.some(Boolean));
  if (hasQuestions && !confirm('지금 적힌 문제를 AI 초안으로 바꿀까요? 저장하기 전까지는 시트에 반영되지 않아요.')) return;
  setBusy(true);
  $('aiStatus').textContent = `AI가 사진 ${photoCount}장을 읽고 문제를 만들고 있어요. 2~3분 걸릴 수 있으니 이 화면을 닫지 말고 기다려 주세요.`;
  try {
    const res = await call('teacherDraftQuiz', {book: {title, author: $('edAuthor').value.trim(), level: $('edLevel').value.trim()}}, 360000);
    if (!res?.success) { $('aiStatus').textContent = errorMessage(res); return; }
    renderQuestions(res.questions.map((q, i) => ({...q, source: res.pages?.[i] || ''})));
    const note = `AI 초안 (사진 ${res.photos}장${res.totalPhotos > res.photos ? ` / 전체 ${res.totalPhotos}장` : ''})${res.notes ? ` · 확인할 점: ${res.notes}` : ''}`;
    $('edMemo').value = [$('edMemo').value.trim(), note].filter(Boolean).join('\n');
    dirty = true;
    $('aiStatus').textContent = `AI가 ${res.questions.length}문제 초안을 만들었어요. 문제와 정답을 하나씩 확인하고 고친 뒤 ‘저장’을 눌러 주세요.${res.notes ? ' 메모의 확인할 점도 봐 주세요.' : ''}`;
  } catch {
    $('aiStatus').textContent = 'AI 응답을 기다리다 연결이 끊겼어요. 잠시 뒤 다시 눌러 주세요.';
  } finally { setBusy(false); }
};

$('clearPhotosBtn').onclick = async () => {
  const title = photoTitle();
  if (busy || !title || !photoCount) return;
  if (!confirm(`‘${title}’ 사진 ${photoCount}장을 모두 지울까요? 드라이브 휴지통에서 30일 동안 되살릴 수 있어요.`)) return;
  setBusy(true);
  try {
    const res = await call('teacherClearPhotos', {title});
    if (res?.success) { showPhotoCount(0); $('aiStatus').textContent = '사진을 모두 지웠어요. 다시 올려 주세요.'; }
    else $('aiStatus').textContent = errorMessage(res);
  } catch { $('aiStatus').textContent = '사진을 지웠는지 확인하지 못했어요. 새로고침해 주세요.'; }
  finally { setBusy(false); }
};

// ── AI로 퀴즈 일괄 만들기 ─────────────────────────────
// Cloudflare 함수(/api/quiz/generate)가 비밀번호를 Apps Script로 확인하고 Gemini로 10문제를 만들면,
// 이 화면이 기존 teacherSaveQuiz로 '검토중' 저장합니다. 학생에게는 승인 전까지 보이지 않습니다.
const GENERATE_URL = '/api/quiz/generate';
const BATCH_MAX = 10;
let BUSY_RETRY_WAIT = 20000;
const BATCH_MESSAGES = {
  AI_NOT_CONFIGURED: 'AI 키가 아직 없어요. Cloudflare Pages(sca-dadok) > 설정 > 변수 및 비밀에 GEMINI_API_KEY를 넣어 주세요.',
  SERVER_UNREACHABLE: '퀴즈 서버(Apps Script)에 연결하지 못했어요.',
  FORBIDDEN: '이 화면에서만 쓸 수 있어요.',
  NOT_DEPLOYED: 'AI 서버(Cloudflare 함수)가 아직 배포되지 않았어요.',
  NETWORK: '연결이 끊겼어요.',
};
const STOP_ERRORS = new Set(['WRONG_PASSWORD', 'TOO_MANY_ATTEMPTS', 'TEACHER_NOT_CONFIGURED', 'AI_NOT_CONFIGURED', 'AI_BAD_KEY', 'AI_RATE_LIMIT', 'FORBIDDEN', 'NOT_DEPLOYED']);
const FAMILIARITY = {high: '잘 앎', medium: '큰 줄거리만 앎'};
function batchError(res) { return BATCH_MESSAGES[res?.error] || errorMessage(res); }
function splitTitle(raw) {
  const title = String(raw || '').replace(/\s*[(\[].*$/, '').trim();
  const author = ((/\(([^)]*)\)/.exec(raw || '') || [])[1] || '').trim();
  return {title, author};
}
function parseExtraLine(line) {
  const m = /^(.*?)(?:\s+(\d{1,2})\s*(?:학년)?)?$/.exec(line.trim());
  const level = Number(m?.[2]);
  return {...splitTitle(m?.[1] || ''), level: level >= 1 && level <= 12 ? String(level) : ''};
}

function renderBatchRequests() {
  const list = $('batchRequestList');
  list.replaceChildren();
  overview.requests.forEach((request, i) => {
    const item = el('li', 'batch-item'), box = el('input'), label = el('label', '', request.title), level = el('input', 'input is-small batch-level');
    box.type = 'checkbox'; box.id = `batchPick${i}`; box.checked = i < BATCH_MAX; box.dataset.title = request.title;
    label.htmlFor = box.id;
    level.type = 'number'; level.min = 1; level.max = 12; level.value = (/(\d{1,2})학년/.exec(request.latest || '') || [])[1] || '';
    level.setAttribute('aria-label', `${request.title} 학년`);
    item.append(box, label, el('span', 'teacher-help', `${request.count}명`), level, el('span', 'teacher-help', '학년'));
    list.append(item);
  });
  if (!list.childElementCount) list.append(el('li', 'empty-note', '열려 있는 출제 요청이 없어요. 아래에 책을 직접 적어 주세요.'));
  updatePicked();
}
function updatePicked() {
  const count = batchBooks().length;
  $('batchPicked').textContent = count;
  $('batchPicked').parentElement.classList.toggle('is-over', count > BATCH_MAX);
}
$('batchRequestList').addEventListener('change', updatePicked);
$('batchExtra').addEventListener('input', updatePicked);
function batchBooks() {
  const picked = [...$('batchRequestList').querySelectorAll('.batch-item')].filter(item => item.querySelector('input[type=checkbox]').checked)
    .map(item => ({...splitTitle(item.querySelector('input[type=checkbox]').dataset.title), level: item.querySelector('.batch-level').value}));
  const extra = $('batchExtra').value.split('\n').filter(l => l.trim()).map(parseExtraLine);
  const seen = new Set();
  return [...picked, ...extra].filter(b => {
    const key = b.title.replace(/\s/g, '');
    if (!key || seen.has(key)) return false;
    seen.add(key); return true;
  });
}

// 메모는 500자까지라서 길면 줄거리 → 이유 길이 순서로 줄입니다.
function draftMemo(res) {
  const date = new Date().toLocaleDateString('ko-KR', {timeZone: 'Asia/Seoul'});
  const head = `[AI 일괄 초안 ${date}] 책 이해도: ${FAMILIARITY[res.familiarity] || res.familiarity}${res.identified ? ` · ${res.identified}` : ''}`;
  const whole = res.familiarity === 'medium' ? ['전체 확인 필요: AI가 세부 장면까지는 확실히 알지 못해요.'] : [];
  const flags = res.questions.map((q, i) => q.flag ? `확인 필요 ${i + 1}번: ${q.flag}` : '').filter(Boolean);
  const tries = [
    [head, res.summary ? `줄거리: ${res.summary}` : '', ...whole, ...flags],
    [head, ...whole, ...flags],
    [head.slice(0, 60), ...whole, ...flags.map(f => f.slice(0, 40))],
  ];
  for (const parts of tries) {
    const memo = parts.filter(Boolean).join('\n');
    if (memo.length <= 500) return memo;
  }
  return tries[2].filter(Boolean).join('\n').slice(0, 500);
}

async function generateOne(book) {
  const response = await fetch(GENERATE_URL, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({password, ...book}), signal: AbortSignal.timeout(150000)});
  try { return await response.json(); } catch { return {success: false, error: response.status === 404 || response.status === 405 ? 'NOT_DEPLOYED' : 'NETWORK'}; }
}

async function runBatch() {
  if (busy) return;
  const books = batchBooks();
  if (!books.length) { $('batchStatus').textContent = '만들 책을 하나 이상 골라 주세요.'; return; }
  if (books.length > BATCH_MAX) { $('batchStatus').textContent = `한 번에 ${BATCH_MAX}권까지 만들 수 있어요. 지금 ${books.length}권을 골랐어요.`; return; }
  setBusy(true);
  const results = $('batchResults'); results.replaceChildren();
  const label = book => `${book.title}${book.author ? ` (${book.author})` : ''}`;
  const rows = books.map(book => { const li = el('li', 'batch-result', `${label(book)} — 기다리는 중`); results.append(li); return li; });
  let made = 0, flagged = 0, skipped = 0, failed = 0, stopped = false;
  // AI 서버가 바빠서 못 만든 책은 끝에 잠깐 쉬었다가 한 번 더 해 봅니다.
  const queue = books.map((book, i) => ({book, row: rows[i], round: 1}));
  let done = 0, rested = false;
  try {
    while (queue.length) {
      const {book, row, round} = queue.shift(), name = label(book);
      if (stopped) { row.textContent = `${name} — 멈춤`; continue; }
      if (round === 2 && !rested) {
        rested = true;
        $('batchStatus').textContent = `AI 서버가 바빴던 책을 ${BUSY_RETRY_WAIT / 1000}초 뒤 다시 해 볼게요.`;
        await new Promise(resolve => setTimeout(resolve, BUSY_RETRY_WAIT));
      }
      $('batchStatus').textContent = round === 1 ? `${done + 1}/${books.length}권째 만들고 있어요. 이 화면을 닫지 말고 기다려 주세요.` : `‘${book.title}’을 다시 만들어 보고 있어요.`;
      row.textContent = `${name} — AI가 문제를 만드는 중…${round === 2 ? ' (다시 시도)' : ''}`; row.className = 'batch-result is-working';
      let res;
      try { res = await generateOne(book); } catch { res = {success: false, error: 'NETWORK'}; }
      if (!res?.success && res?.error === 'AI_BUSY' && round === 1) {
        row.className = 'batch-result is-skipped'; row.textContent = `${name} — AI 서버가 바빠서 조금 뒤 다시 해 볼게요.`;
        queue.push({book, row, round: 2}); done++;
        continue;
      }
      if (round === 1) done++;
      if (!res?.success) {
        failed++; row.className = 'batch-result is-failed';
        row.textContent = `${name} — 만들지 못했어요. ${batchError(res)}`;
        if (STOP_ERRORS.has(res?.error)) stopped = true;
        continue;
      }
      if (res.skipped) {
        skipped++; row.className = 'batch-result is-skipped';
        row.textContent = `${name} — 건너뜀: ${res.reason}${res.duplicate ? '' : ' → 편집 화면에서 책 사진으로 만들어 주세요.'}`;
        continue;
      }
      const memo = draftMemo(res);
      let saved;
      try {
        saved = await call('teacherSaveQuiz', {book: {id: '', title: book.title, author: book.author, level: String(book.level || ''), memo}, questions: res.questions.map(({text, choices, answer}) => ({text, choices, answer}))});
      } catch { saved = null; }
      if (!saved?.success) { failed++; row.className = 'batch-result is-failed'; row.textContent = `${name} — AI 초안은 만들었지만 저장하지 못했어요. ${errorMessage(saved)}`; continue; }
      try { await call('teacherSetStatus', {bookId: saved.id, status: '검토중'}); } catch { /* 새 퀴즈는 원래 검토중이라 실패해도 학생에게 공개되지 않습니다. */ }
      made++;
      const flags = flagSummary(memo); if (flags) flagged++;
      row.className = `batch-result ${flags ? 'is-flagged' : 'is-done'}`;
      row.textContent = `${name} — ${saved.id} 검토중으로 저장 · ${res.questions.length}문제${flags ? ` · ${flags}` : ' · 표시된 문제 없음(그래도 한 번 훑어봐 주세요)'}`;
    }
  } finally {
    try { await loadOverview(); } catch { /* 목록 새로고침 실패는 아래 안내로 충분합니다. */ }
    setBusy(false);
    $('batchStatus').textContent = `끝났어요. 저장 ${made}권(확인 필요 ${flagged}권) · 건너뜀 ${skipped}권 · 실패 ${failed}권.${stopped ? ' 같은 오류가 이어질 것 같아 나머지는 멈췄어요.' : ''}${made ? ' 위 목록에서 ‘AI 확인 필요’로 골라 확인한 뒤 승인해 주세요.' : ''}`;
  }
}

$('batchOpenBtn').onclick = () => {
  if (busy) return;
  renderBatchRequests();
  $('batchPanel').hidden = false; $('batchStatus').textContent = ''; $('batchResults').replaceChildren();
  $('batchHeading').focus();
};
$('batchCloseBtn').onclick = () => { if (!busy) $('batchPanel').hidden = true; };
$('batchRunBtn').onclick = runBatch;

// ── 시트로 내려받기 ─────────────────────────────
// 책 리스트: 퀴즈 도서 + 출제 요청 + 학생 독서 기록(전체 학년도) + 필독서를 책 제목으로 묶습니다.
// 퀴즈 문제: 한 줄이 한 문제(도서ID·책 제목·지은이·단계·상태·번호·문제·보기1~4·정답).
// 서버에는 아무것도 쓰지 않습니다. 독서 기록은 학생 화면과 같은 getFullData를 읽습니다.
function downloadCSV(name, text) {
  const url = URL.createObjectURL(new Blob([text], {type: 'text/csv;charset=utf-8'}));
  const link = Object.assign(document.createElement('a'), {href: url, download: name});
  document.body.append(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
async function readFullData() {
  const response = await fetch(`${TEACHER_API_URL}?action=getFullData`, {signal: AbortSignal.timeout(30000)});
  if (!response.ok) throw new Error('NETWORK');
  const res = await response.json();
  if (!Array.isArray(res?.logs)) throw new Error('INVALID_LOGS');
  return {logs: res.logs, requiredBooksByYear: res.allRequiredBooksByYear || (res.allRequiredBooks ? {[res.requiredBooksYear || '']: res.allRequiredBooks} : {})};
}
$('exportBooksBtn').onclick = async () => {
  if (busy) return;
  setBusy(true); $('exportStatus').textContent = '독서 기록을 모으고 있어요.';
  try {
    await loadOverview();
    let full = {logs: [], requiredBooksByYear: {}}, partial = false;
    try { full = await readFullData(); } catch { partial = true; }
    const rows = QuizExport.bookRows({books: overview.books, requests: overview.requests, ...full});
    downloadCSV(`다독다독_책리스트_${QuizExport.stamp()}.csv`, QuizExport.toCSV(QuizExport.BOOK_COLUMNS, rows));
    const noQuiz = rows.filter(r => r[3] === '없음').length;
    $('exportStatus').textContent = partial
      ? `학생 독서 기록을 읽지 못해서, 퀴즈 도서와 출제 요청 ${rows.length}권만 내려받았어요.`
      : `책 ${rows.length}권을 내려받았어요. 그중 퀴즈가 없는 책은 ${noQuiz}권이에요.`;
  } catch (error) {
    $('exportStatus').textContent = error.res ? errorMessage(error.res) : '목록을 불러오지 못했어요. 잠시 뒤 다시 눌러 주세요.';
  } finally { setBusy(false); }
};
$('exportQuestionsBtn').onclick = async () => {
  if (busy) return;
  setBusy(true); $('exportStatus').textContent = '퀴즈 문제를 모으고 있어요.';
  try {
    await loadOverview();
    const rows = QuizExport.questionRows(overview.books);
    downloadCSV(`다독다독_퀴즈문제_${QuizExport.stamp()}.csv`, QuizExport.toCSV(QuizExport.QUESTION_COLUMNS, rows));
    $('exportStatus').textContent = `퀴즈 ${overview.books.length}권, 문제 ${rows.length}개를 내려받았어요.`;
  } catch (error) {
    $('exportStatus').textContent = error.res ? errorMessage(error.res) : '목록을 불러오지 못했어요. 잠시 뒤 다시 눌러 주세요.';
  } finally { setBusy(false); }
};

// ── AI 사실 확인 (더블 체크) ─────────────────────────────
// Cloudflare 함수(/api/quiz/verify)가 비밀번호를 Apps Script로 확인한 뒤, 문제마다 책 내용과 맞는지 Gemini에게 다시 묻습니다.
// 결과는 메모의 '확인 필요 N번: 이유' 줄로 남기므로, 편집 화면의 '확인했어요'와 'AI 확인 필요' 거르기를 그대로 씁니다.
const VERIFY_URL = '/api/quiz/verify';
const CHECK_HEAD = /^\[AI 사실 확인 /;
const UPLOAD_HEAD = /^\[시트 업로드 /;
const UNKNOWN_LINE = '전체 확인 필요: AI가 이 책 내용을 몰라 사실 확인을 못 했어요.';
const todayText = () => new Date().toLocaleDateString('ko-KR', {timeZone: 'Asia/Seoul'});
const bookPayload = (book, memo) => ({id: book.id || '', title: book.title, author: book.author || '', level: String(book.level ?? ''), memo});
const plainQuestions = list => (list || []).map(({text, choices, answer}) => ({text, choices: [0, 1, 2, 3].map(k => choices?.[k] || ''), answer}));

async function verifyOnce(book, questions) {
  const response = await fetch(VERIFY_URL, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({password, title: book.title, author: book.author || '', level: String(book.level ?? ''), questions: plainQuestions(questions)}), signal: AbortSignal.timeout(150000)});
  try { return await response.json(); } catch { return {success: false, error: response.status === 404 || response.status === 405 ? 'NOT_DEPLOYED' : 'NETWORK'}; }
}
async function verifyQuiz(book, questions) {
  let res;
  try { res = await verifyOnce(book, questions); } catch { res = {success: false, error: 'NETWORK'}; }
  if (!res?.success && res?.error === 'AI_BUSY') {
    await new Promise(resolve => setTimeout(resolve, BUSY_RETRY_WAIT));
    try { res = await verifyOnce(book, questions); } catch { res = {success: false, error: 'NETWORK'}; }
  }
  return res;
}
// 확인 결과를 메모에 씁니다. 선생님이 남긴 다른 메모와 이전 '확인 필요' 표시는 지우지 않고, 새 표시를 더합니다.
function checkMemo(memo, res, {clearFlags = false} = {}) {
  const others = [], flags = clearFlags ? new Map() : memoFlags(memo);
  String(memo || '').split('\n').forEach(line => {
    const t = line.trim();
    if (!t || CHECK_HEAD.test(t) || t === UNKNOWN_LINE || FLAG_LINE.test(t) || (clearFlags && WHOLE_FLAG.test(t))) return;
    others.push(t);
  });
  let head, whole = [];
  if (res.unknown) {
    head = `[AI 사실 확인 ${todayText()}] 확인 못 함: ${res.reason || 'AI가 이 책을 잘 몰라요.'}`;
    whole = [UNKNOWN_LINE];
  } else {
    let bad = 0;
    (res.results || []).forEach(r => {
      if (r.verdict === 'ok') return;
      bad++;
      const reason = `${r.verdict === 'wrong' ? '틀렸을 수 있음: ' : 'AI가 확실하지 않음: '}${r.reason || ''}`.trim();
      flags.set(r.number, flags.has(r.number) && flags.get(r.number) !== reason ? `${flags.get(r.number)} / ${reason}` : reason);
    });
    head = `[AI 사실 확인 ${todayText()}] ${bad ? `확인 필요 ${bad}문제` : '문제 없음'}${res.familiarity === 'medium' ? ' (AI가 큰 줄거리만 앎)' : ''}`;
  }
  const flagLines = max => [...flags].sort((a, b) => a[0] - b[0]).map(([n, why]) => `확인 필요 ${n}번: ${String(why).slice(0, max)}`);
  for (const [max, keep] of [[120, others], [60, others], [40, others], [40, others.map(o => o.slice(0, 40))], [30, []]]) {
    const text = [head, ...keep, ...whole, ...flagLines(max)].join('\n');
    if (text.length <= 500) return text;
  }
  return [head, ...whole, ...flagLines(30)].join('\n').slice(0, 500);
}
const checkPassed = (res, allowUnknown) => res.unknown ? allowUnknown : (res.results || []).every(r => r.verdict === 'ok');
function checkSummary(res) {
  if (res.unknown) return `AI가 이 책을 몰라 확인하지 못했어요 (${res.reason || '책 정보 부족'})`;
  const bad = (res.results || []).filter(r => r.verdict !== 'ok');
  return bad.length ? `확인 필요 ${bad.map(r => `${r.number}번`).join(', ')}` : '모든 문제가 책 내용과 맞아요';
}

$('verifyBtn').onclick = async () => {
  if (busy || !editing) return;
  const questions = collectQuestions();
  if (!$('edTitle').value.trim()) { $('editorStatus').textContent = MESSAGES.TITLE_REQUIRED; return; }
  const bad = questions.findIndex(q => !q.text || !q.answer || !q.choices[q.answer - 1] || q.choices.filter(Boolean).length < 2);
  if (bad >= 0) { $('editorStatus').textContent = errorMessage({error: 'INVALID_QUESTION', number: bad + 1}); return; }
  setBusy(true); $('editorStatus').textContent = 'AI가 문제마다 책 내용과 맞는지 확인하고 있어요. 1분쯤 걸려요.';
  try {
    const book = {title: $('edTitle').value.trim(), author: $('edAuthor').value.trim(), level: $('edLevel').value.trim()};
    const res = await verifyQuiz(book, questions);
    if (!res?.success) { $('editorStatus').textContent = `AI 사실 확인을 하지 못했어요. ${batchError(res)}`; return; }
    $('edMemo').value = checkMemo($('edMemo').value, res);
    renderQuestions(questions); dirty = true;
    $('editorStatus').textContent = `${checkSummary(res)}. 결과를 메모에 적었으니 ‘저장’을 눌러야 남아요.`;
  } finally { setBusy(false); }
};

// ── 검토중 일괄 승인 ─────────────────────────────
function renderApproveList() {
  const list = $('approveList');
  list.replaceChildren();
  overview.books.filter(b => (b.status || '검토중') === '검토중').forEach((book, i) => {
    const item = el('li', 'batch-item'), box = el('input'), flags = flagSummary(book.memo);
    box.type = 'checkbox'; box.id = `approvePick${i}`; box.dataset.id = book.id;
    const label = el('label', '', `${book.author ? `${book.title} (${book.author})` : book.title} · ${book.questions.length}문제`);
    label.htmlFor = box.id;
    item.append(box, label);
    if (flags) item.append(el('span', 'flag-chip', flags));
    list.append(item);
  });
  if (!list.childElementCount) list.append(el('li', 'empty-note', '검토중인 퀴즈가 없어요.'));
  $('approveAll').checked = false;
}
$('approveAll').onchange = () => { $('approveList').querySelectorAll('input[type=checkbox]').forEach(b => { b.checked = $('approveAll').checked; }); };
$('approveOpenBtn').onclick = async () => {
  if (busy) return;
  setBusy(true);
  try { await loadOverview(); } catch (error) { $('globalStatus').textContent = error.res ? errorMessage(error.res) : '목록을 불러오지 못했어요.'; return; }
  finally { setBusy(false); }
  renderApproveList();
  $('approvePanel').hidden = false; $('approveStatus').textContent = ''; $('approveResults').replaceChildren();
  $('approveHeading').focus();
};
$('approveCloseBtn').onclick = () => { if (!busy) $('approvePanel').hidden = true; };
$('approveRunBtn').onclick = async () => {
  if (busy) return;
  const ids = [...$('approveList').querySelectorAll('input[type=checkbox]:checked')].map(b => b.dataset.id);
  if (!ids.length) { $('approveStatus').textContent = '승인할 퀴즈를 골라 주세요.'; return; }
  const allowUnknown = $('approveUnknown').checked;
  setBusy(true);
  const results = $('approveResults'); results.replaceChildren();
  let approved = 0, held = 0, failed = 0, stopped = false;
  try {
    await loadOverview();
    for (const [i, id] of ids.entries()) {
      const book = overview.books.find(b => b.id === id);
      const name = book ? (book.author ? `${book.title} (${book.author})` : book.title) : id;
      const row = el('li', 'batch-result is-working', `${name} — 확인하는 중…`); results.append(row);
      const done = (cls, text) => { row.className = `batch-result ${cls}`; row.textContent = `${name} — ${text}`; };
      if (stopped) { done('is-skipped', '멈춤'); continue; }
      if (!book || (book.status || '검토중') !== '검토중') { held++; done('is-skipped', '이제 검토중이 아니라서 건너뛰었어요.'); continue; }
      const leftFlags = memoFlags(book.memo).size || String(book.memo || '').split('\n').some(l => WHOLE_FLAG.test(l.trim()) && !(allowUnknown && l.trim() === UNKNOWN_LINE));
      if (leftFlags) { held++; done('is-flagged', `‘확인 필요’ 표시가 남아 있어서 승인하지 않았어요. 편집 화면에서 확인해 주세요.`); continue; }
      $('approveStatus').textContent = `${i + 1}/${ids.length}번째 퀴즈를 AI가 확인하고 있어요. 이 화면을 닫지 말고 기다려 주세요.`;
      const res = await verifyQuiz(book, book.questions);
      if (!res?.success) { failed++; done('is-failed', `AI 확인을 하지 못해 승인하지 않았어요. ${batchError(res)}`); if (STOP_ERRORS.has(res?.error)) stopped = true; continue; }
      let memo = checkMemo(book.memo, res);
      // 선생님이 'AI가 모르는 책도 승인'을 고르면, 전체 확인 표시 대신 선생님이 확인했다는 줄을 남깁니다.
      if (res.unknown && allowUnknown) memo = memo.replace(UNKNOWN_LINE, `선생님 확인으로 승인 ${todayText()} (AI는 이 책을 몰라요)`).slice(0, 500);
      const saved = await call('teacherSaveQuiz', {book: bookPayload(book, memo), questions: plainQuestions(book.questions)}).catch(() => null);
      if (!saved?.success) { failed++; done('is-failed', `확인 결과를 저장하지 못해 승인하지 않았어요. ${errorMessage(saved)}`); continue; }
      if (!checkPassed(res, allowUnknown)) { held++; done('is-flagged', `승인하지 않았어요: ${checkSummary(res)}. 메모에 표시해 뒀어요.`); continue; }
      const changed = await call('teacherSetStatus', {bookId: book.id, status: '승인'}).catch(() => null);
      if (!changed?.success) { failed++; done('is-failed', `확인은 끝났지만 승인하지 못했어요. ${errorMessage(changed)}`); continue; }
      approved++; done('is-done', `승인했어요 · ${checkSummary(res)}`);
    }
  } catch (error) {
    $('approveStatus').textContent = error.res ? errorMessage(error.res) : '연결이 끊겼어요. 목록을 새로 불러와 확인해 주세요.';
    return;
  } finally {
    try { await loadOverview(); } catch { /* 아래 안내로 충분합니다. */ }
    setBusy(false);
  }
  $('approveStatus').textContent = `끝났어요. 승인 ${approved}권 · 승인 안 함 ${held}권 · 실패 ${failed}권.${stopped ? ' 같은 오류가 이어질 것 같아 나머지는 멈췄어요.' : ''}${held ? ' 승인하지 않은 퀴즈는 ‘AI 확인 필요’로 골라 고친 뒤 승인해 주세요.' : ''}`;
};

// ── 문제 시트 올리기 ─────────────────────────────
// 내려받은 '퀴즈 문제' CSV와 같은 열로 만든 파일을 읽고, 미리보기에서 확인한 뒤 책마다 '검토중'으로 저장합니다.
// 승인된 퀴즈는 바꾸지 않습니다. 바뀐 내용이 없는 책도 건너뜁니다.
let importPlan = null;
const ACTION_TEXT = {create: '새 퀴즈로 저장', replace: '검토중으로 바꿔 저장', skip: '건너뜀', error: '고칠 곳이 있어 건너뜀'};
const ACTION_CLASS = {create: 'is-done', replace: 'is-flagged', skip: 'is-skipped', error: 'is-error'};
async function readCSVFile(file) {
  const bytes = await file.arrayBuffer();
  // 엑셀이 한국어 윈도우에서 저장한 CSV는 EUC-KR일 수 있습니다.
  try { return new TextDecoder('utf-8', {fatal: true}).decode(bytes); } catch { return new TextDecoder('euc-kr').decode(bytes); }
}
function renderImportPlan() {
  const list = $('importList'); list.replaceChildren();
  const count = {create: 0, replace: 0, skip: 0, error: 0};
  importPlan.books.forEach(b => {
    count[b.action]++;
    const li = el('li', `batch-result ${ACTION_CLASS[b.action]}`, `${b.label || '(제목 없음)'}${b.action === 'error' ? '' : ` · ${b.questions.length}문제`} — ${ACTION_TEXT[b.action]}${b.existing ? ` (${b.existing.id})` : ''}${b.reason ? `: ${b.reason}` : ''}`);
    if (b.errors.length) { const ul = el('ul', 'import-errors'); b.errors.slice(0, 8).forEach(e => ul.append(el('li', '', e))); if (b.errors.length > 8) ul.append(el('li', '', `그 밖에 ${b.errors.length - 8}곳`)); li.append(ul); }
    list.append(li);
  });
  $('importSummary').textContent = `책 ${importPlan.books.length}권: 새로 저장 ${count.create} · 검토중으로 바꿈 ${count.replace} · 건너뜀 ${count.skip} · 고칠 곳 있음 ${count.error}. 저장하면 모두 ‘검토중’이 되어 승인 전까지 학생에게 보이지 않아요.`;
  $('importRunBtn').hidden = !(count.create + count.replace);
}
$('importInput').onchange = async () => {
  const file = $('importInput').files[0];
  $('importInput').value = '';
  if (busy || !file) return;
  if (!/\.csv$/i.test(file.name)) { $('exportStatus').textContent = 'CSV 파일만 올릴 수 있어요. 엑셀이나 구글 시트에서 CSV로 저장해 올려 주세요.'; return; }
  setBusy(true); $('exportStatus').textContent = '파일을 읽고 있어요.';
  try {
    await loadOverview();
    const plan = QuizImport.plan(await readCSVFile(file), overview.books);
    if (plan.error) { $('exportStatus').textContent = plan.error; return; }
    importPlan = plan; renderImportPlan();
    $('importPanel').hidden = false; $('importStatus').textContent = ''; $('exportStatus').textContent = '';
    $('importHeading').focus();
  } catch (error) {
    $('exportStatus').textContent = error.res ? errorMessage(error.res) : '파일을 읽지 못했어요. CSV 파일인지 확인해 주세요.';
  } finally { setBusy(false); }
};
$('importCloseBtn').onclick = () => { if (!busy) { $('importPanel').hidden = true; importPlan = null; } };
$('importRunBtn').onclick = async () => {
  if (busy || !importPlan) return;
  const todo = importPlan.books.filter(b => b.action === 'create' || b.action === 'replace');
  const verify = $('importVerify').checked;
  setBusy(true);
  const list = $('importList'); list.replaceChildren();
  let saved = 0, flagged = 0, failed = 0, unchecked = 0, verifyStopped = '';
  try {
    for (const [i, plan] of todo.entries()) {
      const row = el('li', 'batch-result is-working', `${plan.label} — 저장하는 중…`); list.append(row);
      const done = (cls, text) => { row.className = `batch-result ${cls}`; row.textContent = `${plan.label} — ${text}`; };
      $('importStatus').textContent = `${i + 1}/${todo.length}권째 저장하고 있어요. 이 화면을 닫지 말고 기다려 주세요.`;
      // 문제를 통째로 바꾸므로 이전 문제에 붙은 '확인 필요' 표시는 지우고, 올린 날짜를 남깁니다.
      const base = String(plan.book.memo || '').split('\n').map(l => l.trim()).filter(l => l && !FLAG_LINE.test(l) && !WHOLE_FLAG.test(l) && !CHECK_HEAD.test(l) && !UPLOAD_HEAD.test(l));
      let memo = [`[시트 업로드 ${todayText()}]`, ...base].join('\n').slice(0, 500);
      const res = await call('teacherSaveQuiz', {book: bookPayload(plan.book, memo), questions: plan.questions}).catch(() => null);
      if (!res?.success) { failed++; done('is-failed', `저장하지 못했어요. ${errorMessage(res)}`); continue; }
      await call('teacherSetStatus', {bookId: res.id, status: '검토중'}).catch(() => null);
      saved++;
      if (!verify || verifyStopped) { unchecked += verify ? 1 : 0; done('is-done', `${res.id} 검토중으로 저장 · ${plan.questions.length}문제${verifyStopped ? ` · AI 확인 못 함(${verifyStopped})` : ''}`); continue; }
      row.textContent = `${plan.label} — ${res.id} 저장, AI가 책 내용과 맞는지 확인하는 중…`;
      const check = await verifyQuiz(plan.book, plan.questions);
      if (!check?.success) {
        unchecked++;
        if (STOP_ERRORS.has(check?.error)) verifyStopped = batchError(check);
        done('is-skipped', `${res.id} 검토중으로 저장 · AI 확인은 하지 못했어요. ${batchError(check)}`); continue;
      }
      memo = checkMemo(memo, check);
      const again = await call('teacherSaveQuiz', {book: bookPayload({...plan.book, id: res.id}, memo), questions: plan.questions}).catch(() => null);
      const ok = checkPassed(check, false);
      if (!ok) flagged++;
      done(ok ? 'is-done' : 'is-flagged', `${res.id} 검토중으로 저장 · ${checkSummary(check)}${again?.success ? '' : ' (확인 결과를 메모에 남기지 못했어요)'}`);
    }
  } finally {
    try { await loadOverview(); } catch { /* 아래 안내로 충분합니다. */ }
    setBusy(false);
  }
  importPlan = null; $('importRunBtn').hidden = true;
  $('importStatus').textContent = `끝났어요. 검토중으로 저장 ${saved}권${verify ? ` · AI 확인 필요 ${flagged}권 · AI 확인 못 함 ${unchecked}권` : ''} · 실패 ${failed}권. 목록에서 확인한 뒤 ‘검토중 일괄 승인’이나 편집 화면에서 승인해 주세요.`;
};
