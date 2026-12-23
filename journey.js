/* Shared expedition view. No production writes or additional service dependencies. */
const JourneyUI = (() => {
  // 학교 전체 반 순서(학년 순). 반 색이 화면마다 달라지지 않도록 app.js가 알려 줍니다.
  let classOrder = [];
  let classes = [];
  let roster = [], selectedKey = null, currentGroup = '', previousSteps = new Map();
  const $ = id => document.getElementById(id);
  const gradeNumber = value => String(value ?? '').trim().replace(/학년$/, '').trim();
  // 반은 가장 낮은 학년 순서(오세아니아 1·2학년 → 아시아 → 아프리카 → 아메리카 → 유럽 → 아틀랜틱 11·12학년)로,
  // 같은 반 안에서는 학년, 이름 순서로 보여 줍니다. 반 이름이 바뀌어도 명부의 학년으로 정해집니다.
  function byClassGrade(items) {
    const lowest = new Map();
    items.forEach(s => lowest.set(s.c, Math.min(lowest.get(s.c) ?? 99, Number(s.g) || 99)));
    return (a, b) => lowest.get(a.c) - lowest.get(b.c) || a.c.localeCompare(b.c, 'ko') || (Number(a.g) || 99) - (Number(b.g) || 99) || a.n.localeCompare(b.n, 'ko');
  }
  function getStudents(db, logs, group) {
    const result = new Map();
    for (const [grade, groups] of Object.entries(db || {})) {
      if (!groups || typeof groups !== 'object') continue;
      for (const [className, names] of Object.entries(groups)) {
        if ((group !== '전체' && group !== className) || !Array.isArray(names)) continue;
        for (const name of names) {
          const g = gradeNumber(grade), n = String(name), key = JSON.stringify([g, className, n]);
          if (result.has(key)) continue;
          const records = logs.filter(r => gradeNumber(r[1]) === g && r[2] === className && r[3] === n).sort((a, b) => new Date(b[0]) - new Date(a[0]));
          const total = records.reduce((sum, r) => sum + (Number.isFinite(Number(r[7])) ? Number(r[7]) : 0), 0);
          const journey = JourneyModel.getJourney(total);
          const finishes = JourneyModel.finishDates(records.map(r => ({date: r[0], steps: r[7]})));
          result.set(key, { key, g, n, c: className, logs: records, steps: journey.steps, journey, finishes, x: journey.x, y: journey.y, color: ClassTheme.colorFor(className, classOrder.length ? classOrder : classes) });
        }
      }
    }
    const list = [...result.values()];
    return list.sort(byClassGrade(list));
  }
  function svg(tag, attributes, text) {
    const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [key, value] of Object.entries(attributes)) el.setAttribute(key, value);
    if (text !== undefined) el.textContent = text;
    return el;
  }
  function route(points) { return points.map((p, i) => `${i ? 'L' : 'M'}${p.x},${p.y}`).join(' '); }
  function render(students, group) {
    roster = students;
    const changedGroup = group !== currentGroup; currentGroup = group;
    if (changedGroup) previousSteps = new Map();
    classes = [...new Set([...students].sort(byClassGrade(students)).map(s => s.c))];
    const order = classOrder.length ? classOrder : classes;
    students.forEach(s => { s.color = ClassTheme.colorFor(s.c, order); });
    const picker = $('locateTraveler');
    picker.replaceChildren(new Option('탐험가 선택', ''), ...students.map(s => new Option(`${s.n} · ${s.g}학년 ${s.c} · ${s.steps.toLocaleString()}걸음`, s.key)));
    const {MARKER_WIDTH, MARKER_HEIGHT, MAP_PADDING} = JourneyModel;
    const columns = Math.floor((1200 - 2 * MAP_PADDING) / MARKER_WIDTH);
    let height = Math.max(780, 2 * MAP_PADDING + MARKER_HEIGHT * Math.ceil(students.length / columns));
    const reserved = JourneyModel.STOPS.map(stop => {
      const width = Math.max(96, stop.name.length * 19 + 32);
      return {x:stop.x - width / 2, y:stop.y - 70, width, height:44};
    });
    let placed;
    // Grow the canvas instead of omitting children when nameplates need more space.
    while (!placed) {
      try { placed = JourneyModel.layoutTravelers(students, 1200, height, reserved); }
      catch (error) { if (!(error instanceof RangeError)) throw error; height += MARKER_HEIGHT; }
    }
    const map = $('mapZoomWrapper'); map.style.aspectRatio = `1200 / ${height}`;
    $('journeyOverlay').setAttribute('viewBox', `0 0 1200 ${height}`);
    $('expeditionCount').textContent = students.length.toLocaleString();
    $('expeditionFinished').textContent = students.filter(s => s.journey.complete).length.toLocaleString();
    $('journeyRoute').setAttribute('d', route(JourneyModel.STOPS));
    const destinations = $('journeyDestinations'); destinations.replaceChildren();
    JourneyModel.STOPS.forEach((stop, i) => {
      const group = svg('g', {});
      group.append(svg('circle', {cx:stop.x, cy:stop.y, r:8, class:'destination-point'}));
      group.append(svg('text', {x:stop.x, y:stop.y - 48, 'text-anchor':'middle', class:'atlas-place'}, `${i+1}. ${stop.name}`));
      group.append(svg('text', {x:stop.x, y:stop.y - 30, 'text-anchor':'middle', class:'atlas-distance'}, `${stop.min.toLocaleString()}걸음${i === 0 ? ' · 출발!' : ''}`));
      destinations.append(group);
    });
    const legend = $('journeyClassLegend'); legend.replaceChildren();
    classes.filter(c => students.some(s => s.c === c)).forEach(c => {
      const item = document.createElement('span'); item.className = 'class-chip'; item.style.setProperty('--class-color', ClassTheme.colorFor(c, order));
      item.append(ClassTheme.emblem(document, c, order), document.createTextNode(c)); legend.append(item);
    });
    const layer = $('markerLayer'); const old = new Map([...layer.children].map(el => [el.dataset.key, el]));
    const positions = $('journeyPositions'); positions.replaceChildren();
    const retained = new Set(); const arrivals = [];
    placed.forEach(s => {
      retained.add(s.key);
      let marker = old.get(s.key);
      if (!marker) {
        marker = document.createElement('button'); marker.type = 'button'; marker.className = 'traveler'; marker.dataset.key = s.key;
        const avatar = document.createElement('span'); avatar.className = 'traveler-avatar'; avatar.setAttribute('aria-hidden', 'true');
        avatar.innerHTML = '<svg viewBox="0 0 30 30"><rect x="4" y="15" width="8" height="11" rx="3" fill="currentColor"/><path d="M10 28v-9q5-6 10 0v9" fill="currentColor"/><circle cx="15" cy="10" r="7" fill="#ffe1b0"/><path d="M7 9q0-9 8-8t8 8M5 9h20" fill="currentColor" stroke="currentColor" stroke-width="2"/><circle cx="13" cy="11" r=".8" fill="#3c4842"/><circle cx="18" cy="11" r=".8" fill="#3c4842"/><path d="M13 14q2 2 4 0" fill="none" stroke="#aa694e"/></svg>';
        const name = document.createElement('span'); name.className = 'traveler-name'; marker.append(avatar, name);
        marker.onclick = () => select(s.key, true); layer.append(marker);
      }
      const label = marker.querySelector('.traveler-name'); label.textContent = s.n;
      marker.style.setProperty('--class-color', s.color);
      // 세계 일주를 마친 탐험가: 금색 이름표 + 완주 횟수 배지
      const laps = s.journey.laps;
      marker.classList.toggle('has-finished', laps > 0);
      let badge = marker.querySelector('.traveler-badge');
      if (laps > 0) {
        if (!badge) { badge = document.createElement('span'); badge.className = 'traveler-badge'; badge.setAttribute('aria-hidden', 'true'); marker.append(badge); }
        badge.textContent = laps > 1 ? `★${laps}` : '★';
      } else badge?.remove();
      const dot = svg('circle', {cx:s.x,cy:s.y,r:4.5,fill:s.color,class:'route-student-dot'});
      positions.append(dot);
      marker.classList.toggle('no-travel-motion', changedGroup);
      marker.style.left = `${s.displayX / 12}%`; marker.style.top = `${s.displayY / height * 100}%`;
      marker.title = `${s.g}학년 ${s.c} · ${s.n} · ${s.steps.toLocaleString()}걸음${laps ? ` · 세계 일주 ${laps}회 완주` : ''}`;
      marker.onmouseenter = () => preview(s.key);
      marker.onmouseleave = () => updateDetail();
      marker.onfocus = () => preview(s.key);
      marker.onblur = () => updateDetail();
      marker.setAttribute('aria-label', `${marker.title} · ${s.journey.current.name}${s.journey.next ? '에서 ' + s.journey.next.name + '(으)로 여행 중' : ''}`);
      const previous = previousSteps.get(s.key);
      if (previous !== undefined && s.steps > previous) {
        const before = JourneyModel.getJourney(previous), stopCount = JourneyModel.STOPS.length;
        const progressed = before.laps * stopCount + before.visited.length < laps * stopCount + s.journey.visited.length;
        if (progressed) {
          marker.classList.remove('just-arrived'); void marker.offsetWidth; marker.classList.add('just-arrived');
          arrivals.push(laps > before.laps ? `${s.n} 탐험가가 세계 일주를 마치고 다시 아시아에서 출발했어요!` : `${s.n} 탐험가가 ${s.journey.current.name}에 도착했어요!`);
        }
      }
      previousSteps.set(s.key, s.steps);
      s.marker = marker;
      const original = roster.find(r => r.key === s.key); original.displayX = s.displayX; original.displayY = s.displayY;
    });
    for (const [key, el] of old) if (!retained.has(key)) el.remove();
    if (!retained.has(selectedKey)) selectedKey = null;
    $('journeyStatus').textContent = arrivals.length ? arrivals.join(' ') : students.length ? `${students.length}명의 탐험가가 함께 여행하고 있어요. 작은 점은 실제 위치, 이름표는 겹치지 않게 펼친 자리예요. 이름표를 선택하면 연결선을 볼 수 있어요.` : '이 학년도·반에는 아직 등록된 탐험가가 없어요.';
    $('closeJourney').onclick = closeDetail;
    updateDetail();
  }
  function closeDetail() {
    const marker = [...$('markerLayer').children].find(el => el.dataset.key === selectedKey);
    selectedKey = null; updateDetail(); marker?.focus({preventScroll:true});
  }
  function select(key, reveal = false) {
    selectedKey = key; updateDetail();
    if (reveal) {
      $('journeyDetail').scrollIntoView({block:'nearest', behavior:matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'});
      $('closeJourney').focus({preventScroll:true});
    }
  }
  function preview(key) {
    const student = roster.find(s => s.key === key);
    if (student) drawPosition(student);
  }
  function drawPosition(student) {
    const j = student.journey, leaders = $('journeyLeaders'); leaders.replaceChildren();
    leaders.append(svg('path', {d:`M${student.displayX},${student.displayY} L${j.x},${j.y}`, class:'traveler-tether'}));
    leaders.append(svg('circle', {cx:j.x, cy:j.y, r:10, class:'traveler-position'}));
    const left = j.x > 940;
    leaders.append(svg('text', {x:j.x+(left?-16:16),y:j.y+22,'text-anchor':left?'end':'start',class:'actual-location'}, `${student.n} · ${j.steps.toLocaleString()}걸음`));
  }
  function updateDetail() {
    const student = roster.find(s => s.key === selectedKey);
    $('locateTraveler').value = student?.key || '';
    for (const marker of $('markerLayer').children) { const active = marker.dataset.key === selectedKey; marker.classList.toggle('is-selected', active); marker.setAttribute('aria-pressed', String(active)); }
    $('journeyDetail').hidden = !student;
    $('journeyLeaders').replaceChildren(); $('journeyHighlight').setAttribute('d', '');
    if (!student) return;
    const j = student.journey;
    $('detailClass').textContent = `${student.g}학년 · ${student.c}`;
    $('detailName').textContent = `${student.n} 탐험가의 여행`;
    $('detailRoute').textContent = `${j.laps ? `${j.laps + 1}번째 여행 · ` : ''}${j.current.emoji} ${j.current.name} → ${j.next.emoji} ${j.next.name}`;
    $('detailProgress').value = j.segmentProgress * 100;
    $('detailRemaining').textContent = `${j.steps.toLocaleString()}걸음 걸었어요 · ${j.next.name}까지 ${j.remaining.toLocaleString()}걸음 남았어요!`;
    let finish = $('detailFinish');
    if (!finish) { finish = document.createElement('p'); finish.id = 'detailFinish'; finish.className = 'detail-finish'; $('detailRoute').before(finish); }
    finish.hidden = !j.laps;
    finish.textContent = j.laps ? `★ 세계 일주 ${j.laps}회 완주 · ${student.finishes.map(d => {
      const p = new Date(d); return Number.isNaN(p.getTime()) ? '' : `${p.getMonth() + 1}월 ${p.getDate()}일`;
    }).filter(Boolean).join(', ')}` : '';
    if (j.laps && window.Celebration) {
      student.finishes.forEach((date, index) => {
        const lap = index + 1;
        const replay = document.createElement('button');
        replay.type = 'button';
        replay.className = 'button is-small is-info is-light';
        replay.textContent = (j.laps > 1 ? lap + '회차 ' : '') + '축하 화면 다시 보기';
        replay.addEventListener('click', () => Celebration.finish({
          name: student.n, date, lap,
          before: (lap - 1) * JourneyModel.FINISH_STEPS,
          after: lap * JourneyModel.FINISH_STEPS
        }));
        finish.append(' ', replay);
      });
    }
    $('journeyHighlight').setAttribute('d', route([...j.visited, {x:j.x,y:j.y}]));
    drawPosition(student);
    const stamps = $('journeyPassport'); stamps.replaceChildren();
    JourneyModel.STOPS.forEach(stop => {
      const earned = j.lapSteps >= stop.min; const stamp = document.createElement('div'); stamp.className = `journey-stamp${earned ? ' earned' : ''}`;
      const icon = document.createElement('span'); icon.textContent = stop.emoji; icon.setAttribute('aria-hidden','true');
      const name = document.createElement('b'); name.textContent = stop.name;
      const status = document.createElement('small'); status.textContent = earned ? (stop.min === 0 ? '여행 시작' : '도착 완료 ✓') : `${stop.min.toLocaleString()}걸음`;
      stamp.append(icon,name,status); stamps.append(stamp);
    });
    $('journeyBooks').onclick = () => { showStudentProfile(student); $('dashProfile').scrollIntoView({block:'nearest'}); };
  }
  function clearSelection() { selectedKey = null; previousSteps = new Map(); }
  function selectedPosition() { const s = roster.find(s => s.key === selectedKey); return s ? {x:s.x,y:s.y} : null; }
  function setClassOrder(order) { classOrder = Array.isArray(order) ? [...order] : []; }
  return {getStudents, render, select, clearSelection, selectedPosition, setClassOrder};
})();
