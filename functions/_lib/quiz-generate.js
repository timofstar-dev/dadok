// 선생님 화면의 '퀴즈 일괄 만들기'. 책 사진 없이, AI가 이미 잘 아는 유명한 책만 10문제 초안을 만듭니다.
// 저장은 하지 않습니다. 화면이 기존 Apps Script(teacherSaveQuiz)로 '검토중' 상태로 저장합니다.
// 선생님 확인은 기존 Apps Script 비밀번호 검사(teacherOverview)를 그대로 씁니다.
export const TEACHER_API_URL = 'https://script.google.com/macros/s/AKfycby6p6rz82mRayL_v6uUquzeeT31WZSSKKbsKGF07r9eFQe7ocrl-3gtNG7oMeWZA0xU/exec';
export const DEFAULT_MODEL = 'gemini-flash-latest';
export const QUESTION_COUNT = 10;

const HEADERS = {'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'};
const json = (body, status = 200) => new Response(JSON.stringify(body), {status, headers: HEADERS});
const clip = (value, max) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const norm = title => String(title || '').replace(/[(\[].*$/, '').replace(/[\s\p{P}\p{S}]/gu, '').toLowerCase();

const SCHEMA = {
  type: 'OBJECT',
  properties: {
    familiarity: {type: 'STRING', enum: ['high', 'medium', 'low'], description: '이 책의 실제 내용을 얼마나 확실히 아는지'},
    identified: {type: 'STRING', description: '알고 있는 책: 제목, 지은이, 출판 연도'},
    summary: {type: 'STRING', description: '줄거리 한두 문장'},
    reason: {type: 'STRING', description: 'familiarity가 low일 때 그 이유'},
    questions: {type: 'ARRAY', items: {type: 'OBJECT', properties: {
      text: {type: 'STRING'},
      choices: {type: 'ARRAY', items: {type: 'STRING'}},
      answer: {type: 'INTEGER', description: '정답 보기 번호 1~4'},
      check: {type: 'BOOLEAN', description: '세부 내용이 확실하지 않아 선생님 확인이 필요하면 true'},
      checkReason: {type: 'STRING'},
    }, required: ['text', 'choices', 'answer', 'check']}},
  },
  required: ['familiarity', 'identified', 'questions'],
};

export function buildPrompt({title, author, level}) {
  return [
    '당신은 한국 초·중·고 기독교 대안학교의 독서 지도 교사입니다.',
    `책: 『${title}』${author ? ` (지은이: ${author})` : ''}${level ? ` / 읽는 학생: ${level}학년` : ''}`,
    '이 책을 끝까지 읽었는지 확인하는 4지선다 독서 퀴즈를 만듭니다.',
    '',
    '먼저 이 책의 실제 내용을 얼마나 확실히 아는지 솔직하게 판단하세요.',
    '- high: 널리 알려진 책이라 등장인물·사건·결말을 확실히 안다.',
    '- medium: 큰 줄거리는 알지만 세부 장면은 확실하지 않다.',
    '- low: 잘 모르거나 비슷한 제목의 다른 책과 헷갈린다. 이때는 questions를 빈 배열로 두고 reason을 쓰세요. 지어내지 마세요.',
    '',
    `familiarity가 high나 medium이면 정확히 ${QUESTION_COUNT}문제를 만드세요.`,
    '- 책을 읽은 학생은 맞히고, 읽지 않은 학생은 제목·표지만으로 맞히기 어려운 문제',
    '- 주요 인물, 사건 순서, 원인과 결과, 결말, 인물의 마음 변화를 고르게 다루기',
    '- 쪽수, 정확한 숫자, 사소한 소품처럼 기억에 의존하는 문제는 피하기',
    '- 보기는 모두 4개, 서로 겹치지 않게, 오답도 그럴듯하게. "모두 맞다/틀리다" 금지',
    `- 학생 학년${level ? `(${level}학년)` : ''}에 맞는 쉬운 우리말로 쓰기`,
    '- 문제 내용이 책의 실제 내용과 다를 가능성이 조금이라도 있으면 check를 true로 하고 checkReason에 무엇을 확인해야 하는지 짧게 쓰기',
  ].join('\n');
}

function shuffle(list, random) {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [copy[i], copy[j]] = [copy[j], copy[i]]; }
  return copy;
}

// AI 결과를 학생 화면에 맞는 모양으로 고치고, 이상한 점은 '확인 필요'로 표시합니다.
export function cleanDraft(raw, random = Math.random) {
  const familiarity = ['high', 'medium', 'low'].includes(raw?.familiarity) ? raw.familiarity : 'low';
  const base = {familiarity, identified: clip(raw?.identified, 120), summary: clip(raw?.summary, 160)};
  if (familiarity === 'low') return {...base, skipped: true, reason: clip(raw?.reason, 160) || 'AI가 이 책 내용을 잘 몰라요.'};
  const questions = [];
  for (const q of Array.isArray(raw?.questions) ? raw.questions : []) {
    const text = clip(q?.text, 300);
    const choices = (Array.isArray(q?.choices) ? q.choices : []).map(c => clip(c, 120).replace(/^[①②③④1-4][.)]\s*/, ''));
    const answer = Number(q?.answer);
    if (!text || choices.length !== 4 || choices.some(c => !c) || !(answer >= 1 && answer <= 4)) continue;
    const flags = [];
    if (q.check) flags.push(clip(q.checkReason, 80) || 'AI가 확실하지 않다고 표시했어요');
    if (new Set(choices.map(c => c.replace(/\s/g, ''))).size < 4) flags.push('비슷한 보기가 있어요');
    // AI는 정답을 같은 자리에 몰아 두는 버릇이 있어 보기 순서를 섞습니다.
    const order = shuffle([0, 1, 2, 3], random);
    questions.push({text, choices: order.map(i => choices[i]), answer: order.indexOf(answer - 1) + 1, flag: flags.join(' · ')});
    if (questions.length === QUESTION_COUNT) break;
  }
  if (questions.length < 8) return {...base, error: 'AI_BAD_OUTPUT'};
  return {...base, questions};
}

export async function askGemini({book, apiKey, model, fetchImpl, prompt = buildPrompt(book), schema = SCHEMA, temperature = 0.4}) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const response = await fetchImpl(url, {
    method: 'POST',
    headers: {'Content-Type': 'application/json', 'x-goog-api-key': apiKey},
    body: JSON.stringify({
      contents: [{role: 'user', parts: [{text: prompt}]}],
      generationConfig: {temperature, responseMimeType: 'application/json', responseSchema: schema},
    }),
  });
  if (!response.ok) {
    const detail = clip(await response.text().catch(() => ''), 300);
    if (response.status === 429) throw {code: 'AI_RATE_LIMIT'};
    if (response.status === 403 || /API_KEY_INVALID|API key not valid/i.test(detail)) throw {code: 'AI_BAD_KEY'};
    if (response.status >= 500) throw {code: 'AI_BUSY'};
    throw {code: 'AI_FAILED', status: response.status, detail};
  }
  const data = await response.json();
  const text = data?.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('') || '';
  try { return JSON.parse(text); } catch { throw {code: 'AI_BAD_OUTPUT'}; }
}

export const FALLBACK_MODEL = 'gemini-flash-lite-latest';
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

// Gemini는 사람이 몰리면 503(바쁨)을 자주 돌려줍니다. 같은 모델로 잠깐 쉬었다 두 번 더 해 보고,
// 그래도 바쁘면 가벼운 모델로 한 번 더 해 봅니다.
// 무료 한도(429)는 모델마다 따로 세고 기본 모델의 하루 한도가 훨씬 적어서,
// 기본 모델에서 한도에 걸리면 같은 모델을 다시 두드리지 않고 가벼운 모델로 바로 넘어갑니다.
// 가벼운 모델까지 한도에 걸리거나 키가 틀린 경우는 다시 해도 같아서 바로 돌려줍니다.
// ...ask(프롬프트·스키마·온도)는 AI 사실 확인(quiz-verify.js)이 같은 재시도를 쓰려고 넘깁니다.
export async function askWithRetry({book, apiKey, model, fallback = FALLBACK_MODEL, fetchImpl, delays = [2000, 5000], ...ask}) {
  const plan = [model, ...delays.map(() => model), ...(fallback && fallback !== model ? [fallback] : [])];
  let lastError;
  for (const [i, m] of plan.entries()) {
    if (i > 0) await wait(delays[i - 1] ?? 1000);
    try { return {raw: await askGemini({book, apiKey, model: m, fetchImpl, ...ask}), model: m}; }
    catch (error) {
      lastError = error;
      if (error?.code === 'AI_RATE_LIMIT' && fallback && m !== fallback) {
        // 남은 기본 모델 재시도는 건너뛰고 가벼운 모델로 한 번만 해 봅니다.
        return {raw: await askGemini({book, apiKey, model: fallback, fetchImpl, ...ask}), model: fallback};
      }
      if (error?.code !== 'AI_BUSY') throw error;
    }
  }
  throw lastError;
}

export function createQuizGenerateEndpoint({fetchImpl = (...a) => fetch(...a), random = Math.random, delays} = {}) {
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

    // 1) 선생님 비밀번호 확인 (Apps Script가 틀린 횟수 잠금까지 처리) + 이미 있는 퀴즈인지 확인
    let overview;
    try {
      const res = await fetchImpl(TEACHER_API_URL, {method: 'POST', body: JSON.stringify({action: 'teacherOverview', password}), redirect: 'follow'});
      overview = await res.json();
    } catch { return json({success: false, error: 'SERVER_UNREACHABLE'}, 502); }
    if (!overview?.success) return json({success: false, error: overview?.error || 'WRONG_PASSWORD'}, 401);
    const existing = (overview.books || []).find(b => norm(b.title) === norm(book.title));
    if (existing) return json({success: true, skipped: true, duplicate: true, id: existing.id, reason: `이미 퀴즈가 있어요 (${existing.id}, ${existing.status})`});

    // 2) AI 초안
    if (!env.GEMINI_API_KEY) return json({success: false, error: 'AI_NOT_CONFIGURED'}, 503);
    try {
      const {raw, model} = await askWithRetry({book, apiKey: env.GEMINI_API_KEY, model: env.GEMINI_MODEL || DEFAULT_MODEL, fallback: env.GEMINI_FALLBACK_MODEL ?? FALLBACK_MODEL, fetchImpl, delays});
      const draft = cleanDraft(raw, random);
      if (draft.error) return json({success: false, error: draft.error}, 502);
      return json({success: true, book, model, ...draft});
    } catch (error) {
      const code = error?.code || 'AI_FAILED';
      return json({success: false, error: code, status: error?.status, detail: error?.detail}, code === 'AI_RATE_LIMIT' ? 429 : 502);
    }
  };
}
