/* 세계 일주 완주(3000걸음) 축하: 폭죽·꽃가루 캔버스 + 빵빠레 소리 + 완주 카드.
   외부 라이브러리 없이 동작하고, 움직임 줄이기 설정이면 폭죽 없이 카드만 보여 줍니다. */
(function (root) {
  'use strict';
  const COLORS = ['#E8B931', '#FFD86B', '#1E5FB4', '#5AA9FF', '#FF6B8B', '#36C98E', '#B07CFF', '#FFFFFF'];
  const CONTINENTS = ['⛩️', '🏰', '🗽', '🦜', '🦁', '🐨', '🐧'];
  let active = null;

  const reduceMotion = () => Boolean(root.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  const rand = (a, b) => a + Math.random() * (b - a);
  const pick = list => list[Math.floor(Math.random() * list.length)];

  /* ---------- 소리: 빰빠바밤~ 빵빠레 + 폭죽 팡팡 ---------- */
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
      const len = Math.floor(ctx.sampleRate * 0.35), buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
      const src = ctx.createBufferSource(); src.buffer = buf;
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = rand(900, 2400); f.Q.value = 0.7;
      const g = ctx.createGain(); g.gain.value = vol; src.connect(f); f.connect(g); g.connect(out); src.start(start);
    }
    // 솔-솔-솔-도~ 미-솔-도!!! (C장조 팡파르)
    const N = {G4: 392, C5: 523.25, E5: 659.25, G5: 783.99, C6: 1046.5};
    const score = [
      ['G4', 0, 0.12], ['G4', 0.15, 0.12], ['G4', 0.3, 0.12], ['C5', 0.45, 0.55],
      ['E5', 1.05, 0.16], ['G5', 1.25, 0.16], ['C6', 1.45, 1.1]
    ];
    score.forEach(([n, s, d]) => { brass(N[n], t0 + s, d); brass(N[n] / 2, t0 + s, d, 0.45); });
    brass(N.E5, t0 + 1.45, 1.1, 0.5); brass(N.G5, t0 + 1.45, 1.1, 0.5); // 마지막 화음
    [0, 0.45, 1.45, 1.75, 2.1, 2.6, 3.1, 3.5].forEach(s => pop(t0 + s + rand(0, 0.08), s === 1.45 ? 0.9 : 0.45));
    const timer = setTimeout(() => { try { ctx.close(); } catch { /* 이미 닫힘 */ } }, 6000);
    return () => { clearTimeout(timer); try { ctx.close(); } catch { /* 이미 닫힘 */ } };
  }

  /* ---------- 캔버스: 양쪽 아래 빵빠레 꽃가루 + 하늘 폭죽 ---------- */
  function startFireworks(canvas) {
    const ctx = canvas.getContext('2d');
    if (!ctx) return () => {};
    const dpr = Math.min(root.devicePixelRatio || 1, 2);
    let W = 0, H = 0, raf = 0, stopped = false, last = 0;
    const parts = [], rockets = [];
    function resize() {
      W = canvas.clientWidth; H = canvas.clientHeight;
      canvas.width = W * dpr; canvas.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    resize(); root.addEventListener('resize', resize);

    function confettiCannon(fromLeft, count) {
      const x = fromLeft ? -10 : W + 10, y = H + 10;
      for (let i = 0; i < count; i++) {
        const angle = fromLeft ? rand(-1.35, -0.75) : rand(-2.4, -1.8), speed = rand(H * 0.018, H * 0.032);
        parts.push({kind: 'paper', x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
          w: rand(6, 11), h: rand(10, 18), rot: rand(0, 6.28), vr: rand(-0.3, 0.3), tilt: rand(0, 6.28),
          color: pick(COLORS), life: 1, decay: rand(0.0025, 0.005), drag: 0.985, gravity: 0.32});
      }
    }
    function burst(x, y, big) {
      const color = pick(COLORS), alt = pick(COLORS), n = big ? 110 : 70;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + rand(-0.05, 0.05), sp = rand(2, big ? 9 : 6.5);
        parts.push({kind: 'spark', x, y, px: x, py: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
          color: i % 3 ? color : alt, life: 1, decay: rand(0.010, 0.018), drag: 0.965, gravity: 0.07, size: rand(1.6, 2.8)});
      }
      for (let i = 0; i < 14; i++) parts.push({kind: 'star', x, y, vx: rand(-3, 3), vy: rand(-3, 3), color: '#FFF4CC',
        life: 1, decay: rand(0.012, 0.02), drag: 0.95, gravity: 0.03, size: rand(3, 6), rot: rand(0, 6.28)});
    }
    function launch(big) {
      const x = rand(W * 0.15, W * 0.85);
      rockets.push({x, y: H + 5, vx: rand(-1, 1), vy: -rand(H * 0.017, H * 0.022), target: rand(H * 0.12, H * 0.4), big, trail: []});
    }

    const schedule = [];
    const at = (ms, fn) => schedule.push(setTimeout(() => { if (!stopped) fn(); }, ms));
    at(0, () => { confettiCannon(true, 140); confettiCannon(false, 140); });
    at(450, () => burst(W * 0.5, H * 0.3, true));
    [700, 1000, 1300, 1700, 2100, 2500, 2900, 3400, 3900, 4500, 5200].forEach((ms, i) => at(ms, () => launch(i % 3 === 0)));
    at(1450, () => { confettiCannon(true, 90); confettiCannon(false, 90); });
    at(3600, () => { confettiCannon(true, 70); confettiCannon(false, 70); });
    // 위에서 천천히 내리는 꽃가루
    at(1600, () => { for (let i = 0; i < 120; i++) parts.push({kind: 'paper', x: rand(0, W), y: rand(-H * 0.6, -10), vx: rand(-1, 1), vy: rand(1, 3),
      w: rand(6, 10), h: rand(9, 15), rot: rand(0, 6.28), vr: rand(-0.2, 0.2), tilt: rand(0, 6.28), color: pick(COLORS), life: 1, decay: 0.002, drag: 0.99, gravity: 0.05}); });

    function drawStar(p) {
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.beginPath();
      for (let i = 0; i < 8; i++) { const r = i % 2 ? p.size * 0.35 : p.size; ctx.lineTo(Math.cos(i * Math.PI / 4) * r, Math.sin(i * Math.PI / 4) * r); }
      ctx.closePath(); ctx.fill(); ctx.restore();
    }
    // 화면 주사율(60·120Hz)이나 느린 기기와 상관없이 같은 속도로 움직이도록 시간 기준 계산
    function frame(now) {
      const dt = last ? Math.min(4, (now - last) / 16.667) : 1; last = now;
      ctx.clearRect(0, 0, W, H);
      ctx.globalCompositeOperation = 'lighter';
      for (let i = rockets.length - 1; i >= 0; i--) {
        const r = rockets[i];
        r.trail.push([r.x, r.y]); if (r.trail.length > 10) r.trail.shift();
        r.x += r.vx * dt; r.y += r.vy * dt; r.vy *= Math.pow(0.985, dt);
        ctx.strokeStyle = 'rgba(255,228,150,.8)'; ctx.lineWidth = 2; ctx.beginPath();
        r.trail.forEach(([x, y], k) => k ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); ctx.stroke();
        if (r.y <= r.target || r.vy > -2) { burst(r.x, r.y, r.big); rockets.splice(i, 1); }
      }
      for (let i = parts.length - 1; i >= 0; i--) {
        const p = parts[i];
        const drag = Math.pow(p.drag, dt);
        p.vx *= drag; p.vy = p.vy * drag + p.gravity * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.life -= p.decay * dt;
        if (p.life <= 0 || p.y > H + 40) { parts.splice(i, 1); continue; }
        if (p.kind === 'paper') continue;
        ctx.globalAlpha = Math.min(1, p.life * 1.4); ctx.fillStyle = p.color;
        if (p.kind === 'spark') {
          ctx.strokeStyle = p.color; ctx.lineWidth = p.size; ctx.beginPath(); ctx.moveTo(p.px, p.py); ctx.lineTo(p.x, p.y); ctx.stroke();
          p.px = p.x; p.py = p.y;
        } else { p.rot += 0.1 * dt; drawStar(p); }
      }
      ctx.globalCompositeOperation = 'source-over';
      for (const p of parts) {
        if (p.kind !== 'paper') continue;
        p.rot += p.vr * dt; p.tilt += 0.12 * dt; p.vx += Math.sin(p.tilt) * 0.08 * dt;
        ctx.globalAlpha = Math.min(1, p.life * 2); ctx.fillStyle = p.color;
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.scale(1, Math.cos(p.tilt));
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); ctx.restore();
      }
      ctx.globalAlpha = 1;
      if (!stopped) raf = root.requestAnimationFrame(frame);
    }
    raf = root.requestAnimationFrame(frame);
    return () => { stopped = true; root.cancelAnimationFrame(raf); schedule.forEach(clearTimeout); root.removeEventListener('resize', resize); };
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
    setTimeout(() => overlay.remove(), reduceMotion() ? 0 : 280);
    returnFocus?.focus?.({preventScroll: true});
  }

  /* name: 학생 이름, before: 이번 기록 전 걸음, after: 이번 기록 후 걸음 */
  function finish({name, before = 0, after = 3000} = {}) {
    close();
    const overlay = document.createElement('div');
    overlay.className = 'finish-celebration';
    overlay.setAttribute('role', 'dialog'); overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-labelledby', 'finishTitle'); overlay.setAttribute('aria-describedby', 'finishMessage');
    overlay.innerHTML = `
      <div class="finish-rays" aria-hidden="true"></div>
      <canvas class="finish-canvas" aria-hidden="true"></canvas>
      <section class="finish-card">
        <div class="finish-medal" aria-hidden="true">
          <svg viewBox="0 0 120 150"><path d="M38 0h18l14 46H52z" fill="#1E5FB4"/><path d="M82 0H64L50 46h18z" fill="#174C91"/>
            <circle cx="60" cy="92" r="50" fill="#E8B931"/><circle cx="60" cy="92" r="41" fill="#FFD86B" stroke="#C99A1A" stroke-width="3"/>
            <path d="M60 62l9 19 21 3-15 14 4 21-19-10-19 10 4-21-15-14 21-3z" fill="#E8B931" stroke="#B5850F" stroke-width="2.5" stroke-linejoin="round"/></svg>
        </div>
        <p class="finish-eyebrow">7개 대륙 모두 도착!</p>
        <h2 id="finishTitle" class="finish-title">세계 일주 완주!</h2>
        <p id="finishMessage" class="finish-message"></p>
        <p class="finish-steps"><strong class="finish-count">0</strong><span>걸음</span></p>
        <ol class="finish-stamps" aria-label="도착한 대륙 도장">${CONTINENTS.map((e, i) => `<li style="--i:${i}">${e}</li>`).join('')}</ol>
        <button type="button" class="button finish-button">축하해요!</button>
      </section>`;
    overlay.querySelector('.finish-message').textContent = `${name ? name + ' 탐험가가' : '탐험가가'} 책을 읽으며 3,000걸음을 걸어 세계 일주를 마쳤어요. 정말 대단해요!`;
    document.body.append(overlay);

    const stopFx = reduceMotion() ? () => {} : startFireworks(overlay.querySelector('.finish-canvas'));
    const stopSound = playFanfare();
    countUp(overlay.querySelector('.finish-count'), Math.max(0, Number(before) || 0), Math.max(0, Number(after) || 0), 1600);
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
