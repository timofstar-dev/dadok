/* 세계 일주 완주(3000걸음) 축하: 빵빠레 소리 + 종이 꽃가루 + 여권에 '완주' 도장 쾅.
   외부 라이브러리 없이 동작하고, 움직임 줄이기 설정이면 꽃가루 없이 도장 찍힌 여권만 보여 줍니다. */
(function (root) {
  'use strict';
  // 학교 색(파랑·남색·금색)에 도장 빨강, 초록, 흰 종이
  const COLORS = ['#1E5FB4', '#172A57', '#E8B931', '#C8372D', '#2E9E6B', '#FFFFFF', '#E8B931', '#1E5FB4'];
  const STAMP_MS = 1450; // 빵빠레 마지막 화음에 맞춰 도장이 쾅
  let active = null;

  const reduceMotion = () => Boolean(root.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  const rand = (a, b) => a + Math.random() * (b - a);
  const pick = list => list[Math.floor(Math.random() * list.length)];

  /* ---------- 소리: 빰빠바밤~ 빵빠레, 꽃가루 팡, 도장 쾅 ---------- */
  function playFanfare() {
    const AC = root.AudioContext || root.webkitAudioContext;
    if (!AC) return () => {};
    let ctx;
    try { ctx = new AC(); ctx.resume?.(); } catch { return () => {}; }
    const out = ctx.createGain(); out.gain.value = 0.32; out.connect(ctx.destination);
    const t0 = ctx.currentTime + 0.05;
    // 금관 느낌: 톱니파 두 개를 살짝 어긋나게 + 저역 통과 필터가 열리는 소리
    function brass(freq, start, dur, vol = 1) {
      const filter = ctx.createBiquadFilter(); filter.type = 'lowpass'; filter.Q.value = 2;
      filter.frequency.setValueAtTime(freq * 1.5, start);
      filter.frequency.linearRampToValueAtTime(freq * 6, start + 0.06);
      filter.frequency.exponentialRampToValueAtTime(freq * 2.5, start + dur);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, start);
      g.gain.exponentialRampToValueAtTime(0.5 * vol, start + 0.04);
      g.gain.setValueAtTime(0.42 * vol, start + Math.max(0.05, dur - 0.08));
      g.gain.exponentialRampToValueAtTime(0.0001, start + dur + 0.25);
      filter.connect(g); g.connect(out);
      [-6, 6].forEach(detune => {
        const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = freq; o.detune.value = detune;
        o.connect(filter); o.start(start); o.stop(start + dur + 0.3);
      });
    }
    function pop(start, vol) {
      const len = Math.floor(ctx.sampleRate * 0.25), buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 4);
      const src = ctx.createBufferSource(); src.buffer = buf;
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1800; f.Q.value = 0.8;
      const g = ctx.createGain(); g.gain.value = vol; src.connect(f); f.connect(g); g.connect(out); src.start(start);
    }
    function thud(start) {
      const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'sine';
      o.frequency.setValueAtTime(140, start); o.frequency.exponentialRampToValueAtTime(45, start + 0.18);
      g.gain.setValueAtTime(0.9, start); g.gain.exponentialRampToValueAtTime(0.0001, start + 0.25);
      o.connect(g); g.connect(out); o.start(start); o.stop(start + 0.3);
    }
    // 솔-솔-솔-도~ 미-솔-도!!! (C장조 팡파르)
    const N = {G4: 392, C5: 523.25, E5: 659.25, G5: 783.99, C6: 1046.5};
    const score = [
      ['G4', 0, 0.12], ['G4', 0.15, 0.12], ['G4', 0.3, 0.12], ['C5', 0.45, 0.55],
      ['E5', 1.05, 0.16], ['G5', 1.25, 0.16], ['C6', 1.45, 1.1]
    ];
    score.forEach(([n, s, d]) => { brass(N[n], t0 + s, d); brass(N[n] / 2, t0 + s, d, 0.45); });
    brass(N.E5, t0 + 1.45, 1.1, 0.5); brass(N.G5, t0 + 1.45, 1.1, 0.5); // 마지막 화음
    pop(t0, 0.55); pop(t0 + STAMP_MS / 1000 + 0.02, 0.5); // 꽃가루 터지는 소리
    thud(t0 + STAMP_MS / 1000);                             // 도장 쾅
    const timer = setTimeout(() => { try { ctx.close(); } catch { /* 이미 닫힘 */ } }, 5000);
    return () => { clearTimeout(timer); try { ctx.close(); } catch { /* 이미 닫힘 */ } };
  }

  /* ---------- 캔버스: 양쪽 아래에서 터지는 종이 꽃가루와 위에서 내려오는 리본 ---------- */
  function startConfetti(canvas) {
    const ctx = canvas.getContext('2d');
    if (!ctx) return () => {};
    const dpr = Math.min(root.devicePixelRatio || 1, 2);
    let W = 0, H = 0, raf = 0, stopped = false, last = 0;
    const papers = [], ribbons = [];
    function resize() {
      W = canvas.clientWidth; H = canvas.clientHeight;
      canvas.width = W * dpr; canvas.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    resize(); root.addEventListener('resize', resize);

    function popper(fromLeft, count) {
      const x = fromLeft ? -10 : W + 10, y = H * 0.92;
      for (let i = 0; i < count; i++) {
        const angle = fromLeft ? rand(-1.3, -0.55) : rand(-2.6, -1.85), speed = rand(H * 0.016, H * 0.03);
        papers.push({x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, w: rand(5, 9), h: rand(8, 14),
          rot: rand(0, 6.28), vr: rand(-0.25, 0.25), flip: rand(0, 6.28), color: pick(COLORS), drag: 0.975, gravity: 0.28});
      }
    }
    function rain(count) {
      for (let i = 0; i < count; i++) papers.push({x: rand(0, W), y: rand(-H * 0.5, -10), vx: rand(-0.6, 0.6), vy: rand(1, 2.5),
        w: rand(5, 9), h: rand(8, 13), rot: rand(0, 6.28), vr: rand(-0.15, 0.15), flip: rand(0, 6.28), color: pick(COLORS), drag: 0.99, gravity: 0.04});
      for (let i = 0; i < 9; i++) ribbons.push({x: rand(W * 0.05, W * 0.95), y: rand(-H * 0.4, -40), vy: rand(1.6, 2.6),
        len: rand(70, 130), phase: rand(0, 6.28), color: pick(COLORS)});
    }

    const timers = [];
    const at = (ms, fn) => timers.push(setTimeout(() => { if (!stopped) fn(); }, ms));
    at(0, () => { popper(true, 110); popper(false, 110); });
    at(STAMP_MS, () => { popper(true, 80); popper(false, 80); rain(90); });

    // 화면 주사율(60·120Hz)이나 느린 기기와 상관없이 같은 속도로 움직이도록 시간 기준 계산
    function frame(now) {
      const dt = last ? Math.min(4, (now - last) / 16.667) : 1; last = now;
      ctx.clearRect(0, 0, W, H);
      for (let i = ribbons.length - 1; i >= 0; i--) {
        const r = ribbons[i];
        r.y += r.vy * dt; r.phase += 0.08 * dt;
        if (r.y - r.len > H) { ribbons.splice(i, 1); continue; }
        ctx.strokeStyle = r.color; ctx.lineWidth = 3; ctx.lineCap = 'round'; ctx.beginPath();
        for (let k = 0; k <= 16; k++) {
          const t = k / 16, px = r.x + Math.sin(r.phase + t * 7) * 9, py = r.y - t * r.len;
          if (k) ctx.lineTo(px, py); else ctx.moveTo(px, py);
        }
        ctx.stroke();
      }
      for (let i = papers.length - 1; i >= 0; i--) {
        const p = papers[i], drag = Math.pow(p.drag, dt);
        p.vx *= drag; p.vy = p.vy * drag + p.gravity * dt;
        if (p.vy > 2.4) p.vy = 2.4; // 종이는 천천히 팔랑이며 떨어짐
        p.x += (p.vx + Math.sin(p.flip) * 0.6) * dt; p.y += p.vy * dt;
        p.rot += p.vr * dt; p.flip += 0.1 * dt;
        if (p.y > H + 20) { papers.splice(i, 1); continue; }
        ctx.fillStyle = p.color;
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.scale(1, Math.cos(p.flip));
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); ctx.restore();
      }
      if (!stopped) raf = root.requestAnimationFrame(frame);
    }
    raf = root.requestAnimationFrame(frame);
    return () => { stopped = true; root.cancelAnimationFrame(raf); timers.forEach(clearTimeout); root.removeEventListener('resize', resize); };
  }

  function countUp(el, from, to, ms) {
    if (reduceMotion()) { el.textContent = to.toLocaleString(); return; }
    const start = performance.now();
    const tick = now => {
      const t = Math.min(1, (now - start) / ms), eased = 1 - Math.pow(1 - t, 3);
      el.textContent = Math.round(from + (to - from) * eased).toLocaleString();
      if (t < 1) root.requestAnimationFrame(tick);
    };
    root.requestAnimationFrame(tick);
  }

  function close() {
    if (!active) return;
    const {overlay, stopFx, stopSound, returnFocus, onKey} = active;
    active = null;
    stopFx(); stopSound(); document.removeEventListener('keydown', onKey, true);
    overlay.classList.add('is-leaving');
    setTimeout(() => overlay.remove(), reduceMotion() ? 0 : 220);
    returnFocus?.focus?.({preventScroll: true});
  }

  const routeStops = () => (root.JourneyModel?.STOPS || []).map(stop => ({name: stop.name, emoji: stop.emoji}));
  function stampDate(date) {
    const d = date ? new Date(date) : new Date();
    const v = Number.isNaN(d.getTime()) ? new Date() : d;
    return `${v.getFullYear()}.${String(v.getMonth() + 1).padStart(2, '0')}.${String(v.getDate()).padStart(2, '0')}`;
  }
  // 고무도장 느낌: 잉크가 군데군데 빠지고 테두리가 살짝 울퉁불퉁
  function stampSvg(date, lap) {
    return `<svg class="passport-stamp" viewBox="0 0 200 200" aria-hidden="true">
      <defs>
        <filter id="finishInk" filterUnits="userSpaceOnUse" x="0" y="0" width="200" height="200" color-interpolation-filters="sRGB">
          <feTurbulence type="fractalNoise" baseFrequency="0.8" numOctaves="2" seed="11" result="grain"/>
          <feColorMatrix in="grain" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -2.2 2" result="speckle"/>
          <feComposite in="SourceGraphic" in2="speckle" operator="in" result="inked"/>
          <feTurbulence type="turbulence" baseFrequency="0.05" numOctaves="2" seed="4" result="wobble"/>
          <feDisplacementMap in="inked" in2="wobble" scale="3"/>
        </filter>
        <path id="finishArcTop" d="M30 100a70 70 0 0 1 140 0"/>
        <path id="finishArcBottom" d="M22 100a78 78 0 0 0 156 0"/>
      </defs>
      <g filter="url(#finishInk)" fill="none" stroke="currentColor">
        <circle cx="100" cy="100" r="92" stroke-width="5"/>
        <circle cx="100" cy="100" r="82" stroke-width="2"/>
        <path d="M34 82h132M34 130h132" stroke-width="2.5"/>
        <g fill="currentColor" stroke="none" font-family="Jua, sans-serif" text-anchor="middle">
          <text font-size="17" letter-spacing="3"><textPath href="#finishArcTop" startOffset="50%">다독다독 세계 일주${lap > 1 ? ` ${lap}회` : ''}</textPath></text>
          <text x="100" y="121" font-size="42" letter-spacing="6">완주</text>
          <text font-size="14" letter-spacing="1"><textPath href="#finishArcBottom" startOffset="50%" side="right">${date} 남극 도착</textPath></text>
        </g>
      </g>
    </svg>`;
  }

  /* name: 학생 이름, before/after: 이번 기록 전·후 누적 걸음, date: 기록 날짜, lap: 몇 번째 완주인지 */
  function finish({name, before = 0, after = 3000, date, lap = 1} = {}) {
    close();
    lap = Math.max(1, Math.floor(Number(lap)) || 1);
    const overlay = document.createElement('div');
    overlay.className = 'finish-celebration';
    overlay.setAttribute('role', 'dialog'); overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-labelledby', 'finishTitle'); overlay.setAttribute('aria-describedby', 'finishMessage');
    overlay.innerHTML = `
      <canvas class="finish-canvas" aria-hidden="true"></canvas>
      <section class="passport">
        <header class="passport-head"><span>다독다독 여권</span><span>세인기독학교</span></header>
        <div class="passport-body">
          <p class="passport-label">탐험가</p>
          <p class="passport-name"></p>
          <h2 id="finishTitle" class="passport-title">${lap > 1 ? `${lap}번째 ` : ''}세계 일주를 마쳤어요!</h2>
          <p id="finishMessage" class="passport-msg">책을 읽으며 7개 대륙을 모두 지나 남극까지 왔어요. 이제 아시아에서 ${lap + 1}번째 여행을 시작해요!</p>
          <ol class="passport-route" aria-label="지나온 대륙">${routeStops().map((stop, i) => `<li style="--i:${i}"><span aria-hidden="true">${stop.emoji}</span><small>${stop.name}</small></li>`).join('')}</ol>
          <p class="passport-steps"><span>누적</span> <strong class="finish-count">0</strong><span>걸음</span></p>
          ${stampSvg(stampDate(date), lap)}
        </div>
        <footer class="passport-foot"><button type="button" class="button is-info finish-button">확인</button></footer>
      </section>`;
    overlay.querySelector('.passport-name').textContent = name || '우리 탐험가';
    document.body.append(overlay);

    const stopFx = reduceMotion() ? () => {} : startConfetti(overlay.querySelector('.finish-canvas'));
    const stopSound = playFanfare();
    countUp(overlay.querySelector('.finish-count'), Math.max(0, Number(before) || 0), Math.max(0, Number(after) || 0), STAMP_MS - 250);
    const button = overlay.querySelector('.finish-button');
    const onKey = e => {
      if (e.key === 'Escape') { e.preventDefault(); close(); }
      else if (e.key === 'Tab') { e.preventDefault(); button.focus(); }
    };
    document.addEventListener('keydown', onKey, true);
    button.addEventListener('click', close);
    active = {overlay, stopFx, stopSound, returnFocus: document.activeElement, onKey};
    root.requestAnimationFrame(() => { overlay.classList.add('is-open'); button.focus({preventScroll: true}); });
  }

  root.Celebration = {finish, close};
})(typeof window !== 'undefined' ? window : globalThis);
