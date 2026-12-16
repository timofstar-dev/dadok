const test = require('node:test');
const assert = require('node:assert/strict');
const lib = () => import('../functions/_lib/quiz-generate.js');

const q = (n, extra = {}) => ({text: `${n}번 질문`, choices: [`정답${n}`, `오답${n}a`, `오답${n}b`, `오답${n}c`], answer: 1, check: false, ...extra});
const geminiReply = body => ({ok: true, status: 200, json: async () => ({candidates: [{content: {parts: [{text: JSON.stringify(body)}]}}]})});
function ctx(body, env = {GEMINI_API_KEY: 'test-key'}) {
  return {env, request: new Request('https://dadok.example/api/quiz/generate', {method: 'POST', body: JSON.stringify(body)})};
}
function fakeFetch({overview = {success: true, books: [], requests: []}, gemini}) {
  const calls = [];
  const impl = async (url, init) => {
    calls.push({url, init});
    if (url.startsWith('https://script.google.com/')) return {ok: true, json: async () => overview};
    return typeof gemini === 'function' ? gemini(url, init) : gemini;
  };
  return {impl, calls};
}

test('cleanDraft keeps 10 valid questions, shuffles answers and flags doubtful ones', async () => {
  const {cleanDraft} = await lib();
  let seed = 0.3; const random = () => (seed = (seed * 9301 + 0.49297) % 1);
  const raw = {familiarity: 'high', identified: '샬롯의 거미줄, E. B. 화이트', summary: '돼지 윌버와 거미 샬롯의 우정',
    questions: [q(1, {check: true, checkReason: '결말 장면 확인'}), {text: '보기 3개', choices: ['a', 'b', 'c'], answer: 1, check: false}, ...Array.from({length: 11}, (_, i) => q(i + 2))]};
  const draft = cleanDraft(raw, random);
  assert.equal(draft.questions.length, 10);
  assert.equal(draft.questions[0].flag, '결말 장면 확인');
  for (const item of draft.questions) assert.match(item.choices[item.answer - 1], /^정답/);
  assert.ok(new Set(draft.questions.map(x => x.answer)).size > 1, 'answers are not all in the same spot');
  assert.equal(draft.questions[1].flag, '');
});

test('unknown books are skipped instead of invented, too few questions fail', async () => {
  const {cleanDraft} = await lib();
  assert.deepEqual(cleanDraft({familiarity: 'low', identified: '', reason: '처음 보는 책'}).skipped, true);
  assert.equal(cleanDraft({familiarity: 'high', identified: 'x', questions: [q(1), q(2)]}).error, 'AI_BAD_OUTPUT');
});

test('endpoint checks the teacher password with Apps Script before calling Gemini', async () => {
  const {createQuizGenerateEndpoint} = await lib();
  const f = fakeFetch({overview: {success: false, error: 'WRONG_PASSWORD'}, gemini: () => assert.fail('no AI call without a teacher')});
  const res = await createQuizGenerateEndpoint({fetchImpl: f.impl})(ctx({password: 'nope', title: '어린 왕자'}));
  assert.equal(res.status, 401);
  assert.deepEqual(await res.json(), {success: false, error: 'WRONG_PASSWORD'});
  assert.equal(JSON.parse(f.calls[0].init.body).action, 'teacherOverview');
  assert.equal((await createQuizGenerateEndpoint({fetchImpl: f.impl})(ctx({password: '', title: 'x'}))).status, 401);
});

test('endpoint skips books that already have a quiz and needs a key', async () => {
  const {createQuizGenerateEndpoint} = await lib();
  const f = fakeFetch({overview: {success: true, books: [{id: 'Q003', title: '어린왕자', status: '승인'}]}, gemini: () => assert.fail('duplicates are not generated')});
  const dup = await (await createQuizGenerateEndpoint({fetchImpl: f.impl})(ctx({password: 'pw', title: '어린 왕자(생텍쥐페리)'}))).json();
  assert.equal(dup.duplicate, true); assert.match(dup.reason, /Q003/);
  const g = fakeFetch({gemini: () => assert.fail('no key, no call')});
  const res = await createQuizGenerateEndpoint({fetchImpl: g.impl})(ctx({password: 'pw', title: '새 책'}, {}));
  assert.equal((await res.json()).error, 'AI_NOT_CONFIGURED');
});

test('endpoint returns a cleaned draft and maps Gemini errors', async () => {
  const {createQuizGenerateEndpoint} = await lib();
  const f = fakeFetch({gemini: (url, init) => {
    assert.match(url, /models\/gemini-flash-latest:generateContent$/);
    assert.equal(init.headers['x-goog-api-key'], 'test-key');
    assert.match(JSON.parse(init.body).contents[0].parts[0].text, /『샬롯의 거미줄』.*4학년/s);
    return geminiReply({familiarity: 'medium', identified: '샬롯의 거미줄', summary: '우정 이야기', questions: Array.from({length: 10}, (_, i) => q(i + 1))});
  }});
  const ok = await (await createQuizGenerateEndpoint({fetchImpl: f.impl})(ctx({password: 'pw', title: '샬롯의 거미줄', author: 'E. B. 화이트', level: '4'}))).json();
  assert.equal(ok.success, true); assert.equal(ok.familiarity, 'medium'); assert.equal(ok.questions.length, 10);
  assert.equal(JSON.stringify(ok).includes('test-key'), false);
  for (const [status, text, code] of [[429, '', 'AI_RATE_LIMIT'], [400, 'API key not valid', 'AI_BAD_KEY'], [503, '', 'AI_BUSY']]) {
    const e = fakeFetch({gemini: {ok: false, status, text: async () => text}});
    assert.equal((await (await createQuizGenerateEndpoint({fetchImpl: e.impl, delays: [0, 0]})(ctx({password: 'pw', title: '책'}))).json()).error, code);
    const aiCalls = e.calls.filter(c => !c.url.startsWith('https://script.google.com/')).length;
    // 바쁨(503)은 같은 모델로 2번 더, 그다음 가벼운 모델. 무료 한도(429)는 곧바로 가벼운 모델로 한 번. 키 오류는 다시 하지 않음.
    assert.equal(aiCalls, {AI_BUSY: 4, AI_RATE_LIMIT: 2, AI_BAD_KEY: 1}[code]);
  }
});

test('a busy Gemini is retried and can fall back to the light model', async () => {
  const {createQuizGenerateEndpoint} = await lib();
  const models = [];
  const f = fakeFetch({gemini: url => {
    const model = /models\/([^:]+):/.exec(url)[1]; models.push(model);
    if (model === 'gemini-flash-latest') return {ok: false, status: 503, text: async () => 'overloaded'};
    return geminiReply({familiarity: 'high', identified: 'x', questions: Array.from({length: 10}, (_, i) => q(i + 1))});
  }});
  const res = await (await createQuizGenerateEndpoint({fetchImpl: f.impl, delays: [0, 0]})(ctx({password: 'pw', title: '책'}))).json();
  assert.equal(res.success, true);
  assert.equal(res.model, 'gemini-flash-lite-latest');
  assert.deepEqual(models, ['gemini-flash-latest', 'gemini-flash-latest', 'gemini-flash-latest', 'gemini-flash-lite-latest']);
});

test('a free-tier limit (429) on the main model goes straight to the light model', async () => {
  const {createQuizGenerateEndpoint} = await lib();
  const models = [];
  const f = fakeFetch({gemini: url => {
    const model = /models\/([^:]+):/.exec(url)[1]; models.push(model);
    if (model === 'gemini-flash-latest') return {ok: false, status: 429, text: async () => 'quota'};
    return geminiReply({familiarity: 'high', identified: 'x', questions: Array.from({length: 10}, (_, i) => q(i + 1))});
  }});
  const res = await (await createQuizGenerateEndpoint({fetchImpl: f.impl, delays: [0, 0]})(ctx({password: 'pw', title: '책'}))).json();
  assert.equal(res.success, true);
  assert.deepEqual(models, ['gemini-flash-latest', 'gemini-flash-lite-latest']);
});
