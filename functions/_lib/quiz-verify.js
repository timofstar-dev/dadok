// 선생님 화면의 'AI 사실 확인'. 시트로 올린 퀴즈와 일괄 승인 직전에, 문제마다 책 내용과 맞는지 Gemini에게 한 번 더 묻습니다.
// 책 본문은 없으므로 AI가 이미 아는 책 내용으로만 확인합니다. AI가 모르는 책은 '확인 못 함'으로 돌려줍니다.
// 아무것도 저장하지 않습니다. 결과를 메모에 남기고 승인하는 일은 화면이 기존 Apps Script로 합니다.
import {TEACHER_API_URL, DEFAULT_MODEL, FALLBACK_MODEL, askWithRetry} from './quiz-generate.js';

export const MAX_QUESTIONS = 30;
const HEADERS = {'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'};
const json = (body, status = 200) => new Response(JSON.stringify(body), {status, headers: HEADERS});
const clip = (value, max) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

const SCHEMA = {
  type: 'OBJECT',
  properties: {
    familiarity: {type: 'STRING', enum: ['high', 'medium', 'low'], description: '이 책의 실제 내용을 얼마나 확실히 아는지'},
    identified: {type: 'STRING', description: '알고 있는 책: 제목, 지은이, 출판 연도'},
    reason: {type: 'STRING', description: 'familiarity가 low일 때 그 이유'},
    results: {type: 'ARRAY', items: {type: 'OBJECT', properties: {
      number: {type: 'INTEGER'},
      verdict: {type: 'STRING', enum: ['ok', 'check', 'wrong']},
      reason: {type: 'STRING', description: 'check나 wrong일 때 무엇이 문제인지 한 문장'},
    }, required: ['number', 'verdict']}},
  },
  required: ['familiarity', 'identified', 'results'],
};

export function buildVerifyPrompt({title, author, level}, questions) {
  const lines = questions.map((q, i) => [
    `${i + 1}. ${q.text}`,
    ...q.choices.map((c, k) => c ? `   ${k + 1}) ${c}${k + 1 === q.answer ? '  ← 정답으로 표시됨' : ''}` : '').filter(Boolean),
  ].join('\n'));
  return [
    '당신은 한국 초·중·고 기독교 대안학교의 독서 지도 교사입니다. 다른 선생님이 만든 독서 퀴즈를 승인하기 전에 사실을 확인합니다.',
    `책: 『${title}』${author ? ` (지은이: ${author})` : ''}${level ? ` / 읽는 학생: ${level}학년` : ''}`,
    '',
    '먼저 이 책의 실제 내용을 얼마나 확실히 아는지 솔직하게 판단하세요.',
    '- high: 등장인물·사건·결말을 확실히 안다. / medium: 큰 줄거리만 안다.',
    '- low: 잘 모르거나 비슷한 제목의 다른 책과 헷갈린다. 이때는 results를 빈 배열로 두고 reason을 쓰세요. 추측으로 판단하지 마세요.',
    '',
    '그다음 문제마다 판단하세요.',
    '- ok: 문제와 정답 표시가 책 내용과 맞고, 다른 보기는 분명히 틀렸다.',
    '- wrong: 정답 표시가 책 내용과 다르거나, 맞는 보기가 둘 이상이거나, 문제에 책과 다른 사실이 들어 있다.',
    '- check: 책의 그 부분을 확실히 기억하지 못해 판단할 수 없다. 확실하지 않으면 ok가 아니라 check로 하세요.',
    '- check나 wrong이면 reason에 무엇이 문제인지 한 문장으로 쓰세요(맞는 답을 안다면 함께).',
    '',
    '문제:',
    ...lines,
  ].join('\n');
}

const VERDICTS = new Set(['ok', 'check', 'wrong']);
export function cleanCheck(raw, count) {
  const familiarity = ['high', 'medium', 'low'].includes(raw?.familiarity) ? raw.familiarity : 'low';
  const base = {familiarity, identified: clip(raw?.identified, 120)};
  if (familiarity === 'low') return {...base, unknown: true, reason: clip(raw?.reason, 160) || 'AI가 이 책 내용을 잘 몰라요.'};
  const byNumber = new Map();
  for (const r of Array.isArray(raw?.results) ? raw.results : []) {
    const n = Number(r?.number);
    if (Number.isInteger(n) && n >= 1 && n <= count && VERDICTS.has(r?.verdict) && !byNumber.has(n)) byNumber.set(n, {verdict: r.verdict, reason: clip(r.reason, 80)});
  }
  const results = Array.from({length: count}, (_, i) => {
    const r = byNumber.get(i + 1);
    if (!r) return {number: i + 1, verdict: 'check', reason: 'AI가 이 문제를 확인하지 않았어요.'};
    return {number: i + 1, verdict: r.verdict, reason: r.verdict === 'ok' ? '' : r.reason || (r.verdict === 'wrong' ? '책 내용과 다를 수 있어요.' : '확실하지 않아요.')};
  });
  return {...base, results};
}

function readQuestions(list) {
  if (!Array.isArray(list) || !list.length || list.length > MAX_QUESTIONS) return null;
  const questions = list.map(q => ({
    text: clip(q?.text, 300),
    choices: [0, 1, 2, 3].map(k => clip(q?.choices?.[k], 120)),
    answer: Number(q?.answer),
  }));
  return questions.every(q => q.text && q.choices.filter(Boolean).length >= 2 && q.answer >= 1 && q.answer <= 4 && q.choices[q.answer - 1]) ? questions : null;
}

export function createQuizVerifyEndpoint({fetchImpl = (...a) => fetch(...a), delays} = {}) {
  return async function onRequest(context) {
    const {request, env = {}} = context;
    if (request.method !== 'POST') return new Response(null, {status: 405, headers: {Allow: 'POST'}});
    if (request.headers.get('sec-fetch-site') === 'cross-site') return json({success: false, error: 'FORBIDDEN'}, 403);
    let body;
    try { body = await request.json(); } catch { return json({success: false, error: 'BAD_REQUEST'}, 400); }
    const password = String(body?.password || '');
    const book = {title: clip(body?.title, 120), author: clip(body?.author, 80), level: /^(?:[1-9]|1[0-2])$/.test(String(body?.level ?? '')) ? Number(body.level) : null};
    if (!password) return json({success: false, error: 'WRONG_PASSWORD'}, 401);
    if (!book.title) return json({success: false, error: 'TITLE_REQUIRED'}, 400);
    const questions = readQuestions(body?.questions);
    if (!questions) return json({success: false, error: 'QUESTIONS_REQUIRED'}, 400);

    // 선생님 비밀번호 확인은 기존 Apps Script가 합니다(틀린 횟수 잠금 포함).
    try {
      const res = await fetchImpl(TEACHER_API_URL, {method: 'POST', body: JSON.stringify({action: 'teacherOverview', password}), redirect: 'follow'});
      const overview = await res.json();
      if (!overview?.success) return json({success: false, error: overview?.error || 'WRONG_PASSWORD'}, 401);
    } catch { return json({success: false, error: 'SERVER_UNREACHABLE'}, 502); }

    if (!env.GEMINI_API_KEY) return json({success: false, error: 'AI_NOT_CONFIGURED'}, 503);
    try {
      const {raw, model} = await askWithRetry({
        book, apiKey: env.GEMINI_API_KEY, model: env.GEMINI_MODEL || DEFAULT_MODEL, fallback: env.GEMINI_FALLBACK_MODEL ?? FALLBACK_MODEL,
        fetchImpl, delays, prompt: buildVerifyPrompt(book, questions), schema: SCHEMA, temperature: 0.1,
      });
      return json({success: true, model, ...cleanCheck(raw, questions.length)});
    } catch (error) {
      const code = error?.code || 'AI_FAILED';
      return json({success: false, error: code, status: error?.status, detail: error?.detail}, code === 'AI_RATE_LIMIT' ? 429 : 502);
    }
  };
}
