const test = require('node:test');
const assert = require('node:assert/strict');
const lib = () => import('../functions/_lib/quiz-verify.js');

const q = n => ({text: `${n}번 질문`, choices: [`정답${n}`, `오답${n}a`, `오답${n}b`, `오답${n}c`], answer: 1});
const geminiReply = body => ({ok: true, status: 200, json: async () => ({candidates: [{content: {parts: [{text: JSON.stringify(body)}]}}]})});
const ctx = (body, env = {GEMINI_API_KEY: 'test-key'}) => ({env, request: new Request('https://dadok.example/api/quiz/verify', {method: 'POST', body: JSON.stringify(body)})});
function fakeFetch({overview = {success: true, books: []}, gemini}) {
  const calls = [];
  const impl = async (url, init) => {
    calls.push({url, init});
    if (url.startsWith('https://script.google.com/')) return {ok: true, json: async () => overview};
    return typeof gemini === 'function' ? gemini(url, init) : gemini;
  };
  return {impl, calls};
}

test('cleanCheck gives one verdict per question and never passes what the AI skipped', async () => {
  const {cleanCheck} = await lib();
  const res = cleanCheck({familiarity: 'high', identified: '샬롯의 거미줄', results: [{number: 1, verdict: 'ok'}, {number: 2, verdict: 'wrong', reason: '거미 이름이 달라요'}, {number: 2, verdict: 'ok'}, {number: 9, verdict: 'ok'}]}, 3);
  assert.deepEqual(res.results.map(r => r.verdict), ['ok', 'wrong', 'check']);
  assert.equal(res.results[1].reason, '거미 이름이 달라요');
  assert.match(res.results[2].reason, /확인하지 않았어요/);
  const unknown = cleanCheck({familiarity: 'low', reason: '처음 보는 책'}, 3);
  assert.equal(unknown.unknown, true); assert.equal(unknown.results, undefined);
  assert.equal(cleanCheck({familiarity: 'nonsense'}, 2).unknown, true, 'an unclear answer counts as not knowing the book');
});

test('verify endpoint checks the teacher password first and needs a key', async () => {
  const {createQuizVerifyEndpoint} = await lib();
  const f = fakeFetch({overview: {success: false, error: 'WRONG_PASSWORD'}, gemini: () => assert.fail('no AI call without a teacher')});
  const res = await createQuizVerifyEndpoint({fetchImpl: f.impl})(ctx({password: 'nope', title: '어린 왕자', questions: [q(1)]}));
  assert.equal(res.status, 401);
  assert.equal(JSON.parse(f.calls[0].init.body).action, 'teacherOverview');
  const g = fakeFetch({gemini: () => assert.fail('no key, no call')});
  assert.equal((await (await createQuizVerifyEndpoint({fetchImpl: g.impl})(ctx({password: 'pw', title: '책', questions: [q(1)]}, {}))).json()).error, 'AI_NOT_CONFIGURED');
  const bad = await createQuizVerifyEndpoint({fetchImpl: g.impl})(ctx({password: 'pw', title: '책', questions: [{text: 'x', choices: ['a', '', '', ''], answer: 1}]}));
  assert.equal((await bad.json()).error, 'QUESTIONS_REQUIRED');
});

test('verify endpoint sends every question with its marked answer and returns verdicts', async () => {
  const {createQuizVerifyEndpoint} = await lib();
  const f = fakeFetch({gemini: (url, init) => {
    const body = JSON.parse(init.body);
    const prompt = body.contents[0].parts[0].text;
    assert.match(prompt, /『샬롯의 거미줄』/);
    assert.match(prompt, /정답1 +← 정답으로 표시됨/);
    assert.match(prompt, /2번 질문/);
    assert.equal(body.generationConfig.temperature, 0.1);
    return geminiReply({familiarity: 'high', identified: '샬롯의 거미줄', results: [{number: 1, verdict: 'ok'}, {number: 2, verdict: 'check', reason: '장면이 확실하지 않아요'}]});
  }});
  const res = await (await createQuizVerifyEndpoint({fetchImpl: f.impl})(ctx({password: 'pw', title: '샬롯의 거미줄', author: 'E. B. 화이트', level: '4', questions: [q(1), q(2)]}))).json();
  assert.equal(res.success, true);
  assert.deepEqual(res.results.map(r => r.verdict), ['ok', 'check']);
  assert.equal(JSON.stringify(res).includes('test-key'), false);
});
