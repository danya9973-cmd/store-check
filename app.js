// 매장 점검 앱 — 서버 없이 휴대폰(브라우저) 안 IndexedDB 에만 저장
const $ = s => document.querySelector(s);
const AREAS = [...new Set(ITEMS.map(i => i.area))];
const RESULTS = ['적합', '부적합', '해당없음'];

/* ---------- 저장소 (IndexedDB) ---------- */
let db;
function openDB() {
  return new Promise((ok, no) => {
    const r = indexedDB.open('storeCheck', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('inspections', { keyPath: 'id' });
    r.onsuccess = () => { db = r.result; ok(); };
    r.onerror = () => no(r.error);
  });
}
function tx(mode, fn) {
  return new Promise((ok, no) => {
    const t = db.transaction('inspections', mode), s = t.objectStore('inspections');
    const req = fn(s);
    t.oncomplete = () => ok(req && req.result);
    t.onerror = () => no(t.error);
  });
}
const putInsp = o => tx('readwrite', s => s.put(o));
const getInsp = id => tx('readonly', s => s.get(id));
const allInsp = () => tx('readonly', s => s.getAll());
const delInsp = id => tx('readwrite', s => s.delete(id));

/* ---------- 공통 ---------- */
const today = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function toast(msg, ms = 2500) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => t.hidden = true, ms); }

function score(insp) {
  let total = 0, got = 0, answered = 0; const crit = [], byArea = {};
  for (const it of ITEMS) {
    const a = insp.answers[it.code]; const r = a && a.result;
    const ar = byArea[it.area] ||= { total: 0, got: 0 };
    if (r) answered++;
    if (!r || r === '해당없음') continue;
    total += it.points; ar.total += it.points;
    if (r === '적합') { got += it.points; ar.got += it.points; }
    if (r === '부적합' && it.critical) crit.push(it);
  }
  return { total, got, pct: total ? Math.round(got / total * 1000) / 10 : null, answered, crit, byArea };
}

let cur = null;    // 현재 점검
let curArea = AREAS[0];
let saveTimer;
function autosave() { clearTimeout(saveTimer); saveTimer = setTimeout(() => { cur.updated = Date.now(); putInsp(cur); }, 300); }

/* ---------- 화면 전환 ---------- */
const TABS = { home: '매장 점검', history: '점검 기록', stats: '점검 현황', export: 'CSV 내보내기' };
let lastTab = 'home';
function show(id, title) {
  for (const s of document.querySelectorAll('.screen')) s.hidden = s.id !== id;
  const isTab = id in TABS;
  if (isTab) lastTab = id;
  $('#title').textContent = title || TABS[id];
  $('#backBtn').hidden = isTab;
  $('#tabs').hidden = !isTab;
  for (const b of document.querySelectorAll('#tabs button')) b.classList.toggle('on', b.dataset.tab === id);
  window.scrollTo(0, 0);
  if (id === 'home') renderHome();
  if (id === 'history') renderHistory();
  if (id === 'stats') renderStats();
  if (id === 'export') renderExport();
}
$('#backBtn').onclick = () => show(lastTab);
$('#tabs').onclick = e => { const b = e.target.closest('button'); if (b) show(b.dataset.tab); };

/* ---------- 1. 시작 화면 ---------- */
$('#inspector').value = localStorage.getItem('inspector') || '';
$('#inspector').oninput = e => localStorage.setItem('inspector', e.target.value.trim());
$('#storeSearch').oninput = renderStores;

function renderStores() {
  const q = $('#storeSearch').value.trim().toLowerCase().replace(/\s/g, '');
  const ul = $('#storeList');
  if (!q) { ul.innerHTML = ''; return; }
  const hits = STORES.filter(s => (s.name + s.code + s.region + s.sv).toLowerCase().replace(/\s/g, '').includes(q)).slice(0, 30);
  ul.innerHTML = hits.length ? hits.map(s => `<li data-code="${s.code}"><div><b>${esc(s.name)}</b><div class="meta">${s.code} · ${esc(s.region)} · ${s.type} · SV ${esc(s.sv)}</div></div><button class="btn primary" style="flex:none">점검 시작</button></li>`).join('')
    : '<li class="empty">검색 결과가 없습니다</li>';
}
$('#storeList').onclick = async e => {
  const li = e.target.closest('li[data-code]'); if (!li) return;
  const name = $('#inspector').value.trim();
  if (!name) { toast('점검자 이름을 먼저 입력하세요'); $('#inspector').focus(); return; }
  const st = STORES.find(s => s.code === li.dataset.code);
  const base = `IN-${today().replace(/-/g, '')}-${st.code.split('-')[1]}`;
  const all = await allInsp();
  let id = base, n = 2;
  while (all.some(x => x.id === id)) id = `${base}-${n++}`;
  cur = { id, date: today(), store: st, inspector: name, status: '작성중', answers: {}, created: Date.now(), updated: Date.now() };
  await putInsp(cur);
  $('#storeSearch').value = ''; renderStores();
  openCheck();
};

async function renderHome() {
  const all = (await allInsp()).filter(x => x.status !== '완료').sort((a, b) => b.updated - a.updated);
  $('#savedCount').textContent = all.length ? `(${all.length})` : '';
  $('#savedList').innerHTML = all.length ? all.map(x => {
    const sc = score(x);
    return `<li data-id="${x.id}"><div><b>${esc(x.store.name)}</b><div class="meta">${x.date} · ${esc(x.inspector)} · ${sc.answered}/${ITEMS.length}항목${sc.pct != null ? ' · ' + sc.pct + '점' : ''}</div></div>
      <div style="display:flex;gap:4px;flex-direction:column;align-items:flex-end">
      <span class="tag ${x.status === '완료' ? 'done' : 'draft'}">${x.status}</span>${sc.crit.length ? `<span class="tag crit">중대 ${sc.crit.length}</span>` : ''}</div></li>`;
  }).join('') : '<li class="empty">작성 중인 점검이 없습니다</li>';
}
$('#savedList').onclick = async e => {
  const li = e.target.closest('li[data-id]'); if (!li) return;
  cur = await getInsp(li.dataset.id);
  cur.status === '완료' ? openResult() : openCheck();
};

/* ---------- 2. 점검 화면 ---------- */
function openCheck() {
  curArea = AREAS[0];
  show('check', cur.store.name);
  renderCheck();
}
function renderCheck() {
  $('#areaTabs').innerHTML = AREAS.map(a => {
    const its = ITEMS.filter(i => i.area === a);
    const done = its.filter(i => cur.answers[i.code]?.result).length;
    return `<button data-a="${esc(a)}" class="${a === curArea ? 'on' : ''}">${esc(a)}<span class="n">${done}/${its.length}</span></button>`;
  }).join('');
  $('#items').innerHTML = ITEMS.filter(i => i.area === curArea).map(itemHTML).join('') +
    `<div class="row">${AREAS.indexOf(curArea) > 0 ? '<button class="btn" data-nav="-1">‹ 이전 영역</button>' : ''}${AREAS.indexOf(curArea) < AREAS.length - 1 ? '<button class="btn" data-nav="1">다음 영역 ›</button>' : ''}</div>`;
  renderPhotos();
  renderScore();
}
function itemHTML(it) {
  const a = cur.answers[it.code] || {};
  const badges = [it.critical && '<span class="tag crit">중대</span>', it.photoRequired && '<span class="tag">📷 사진필수</span>', `<span class="tag">${it.points}점</span>`].filter(Boolean).join('');
  return `<div class="item" id="it-${it.code}">
    <div class="badges">${badges}<span class="tag">${it.code}</span></div>
    <h3>${esc(it.name)}</h3><div class="how">${esc(it.method)}</div>
    <div class="seg">${RESULTS.map(r => `<button data-code="${it.code}" data-v="${r}" class="${a.result === r ? 'on' : ''}">${r}</button>`).join('')}</div>
    ${a.result === '부적합' ? `<div class="ngbox">
      <textarea data-memo="${it.code}" placeholder="부적합 내용 메모">${esc(a.memo)}</textarea>
      <div class="photos" data-ph="${it.code}"></div>
      ${it.photoRequired && !(a.photos || []).length ? '<div class="need">사진필수 항목입니다. 사진을 1장 이상 붙여야 저장할 수 있습니다.</div>' : ''}
    </div>` : ''}
  </div>`;
}
function renderPhotos() {
  for (const box of document.querySelectorAll('[data-ph]')) {
    const code = box.dataset.ph, list = cur.answers[code].photos || [];
    box.innerHTML = '';
    list.forEach((blob, i) => {
      const d = document.createElement('div'); d.className = 'ph';
      const img = document.createElement('img'); img.src = URL.createObjectURL(blob);
      const x = document.createElement('button'); x.className = 'del'; x.textContent = '✕'; x.dataset.delph = code; x.dataset.i = i;
      d.append(img, x); box.append(d);
    });
    const add = document.createElement('label'); add.className = 'addph';
    add.innerHTML = `<b>＋</b>사진<input type="file" accept="image/*" capture="environment" multiple hidden data-addph="${code}">`;
    box.append(add);
  }
}
function renderScore() {
  const sc = score(cur);
  $('#scoreVal').textContent = sc.pct ?? '-';
  $('#progress').textContent = `${sc.answered} / ${ITEMS.length} 항목 · ${sc.got}/${sc.total}`;
  $('#critBadge').hidden = !sc.crit.length;
  $('#critBadge').textContent = `⚠ 중대 부적합 ${sc.crit.length}`;
}

$('#areaTabs').onclick = e => { const b = e.target.closest('button'); if (b) { curArea = b.dataset.a; renderCheck(); window.scrollTo(0, 0); } };
$('#items').onclick = e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.nav) { curArea = AREAS[AREAS.indexOf(curArea) + +b.dataset.nav]; renderCheck(); window.scrollTo(0, 0); return; }
  if (b.dataset.delph) {
    if (!confirm('이 사진을 지울까요?')) return;
    cur.answers[b.dataset.delph].photos.splice(+b.dataset.i, 1); autosave(); refreshItem(b.dataset.delph); return;
  }
  if (b.dataset.v) {
    const a = cur.answers[b.dataset.code] ||= {};
    a.result = a.result === b.dataset.v ? undefined : b.dataset.v;   // 같은 버튼 다시 누르면 선택 해제
    if (!a.result) delete cur.answers[b.dataset.code];
    autosave(); refreshItem(b.dataset.code);
  }
};
$('#items').oninput = e => { const c = e.target.dataset.memo; if (c) { cur.answers[c].memo = e.target.value; autosave(); } };
$('#items').onchange = async e => {
  const c = e.target.dataset.addph; if (!c) return;
  const files = [...e.target.files]; if (!files.length) return;
  toast('사진 처리 중…');
  const a = cur.answers[c]; a.photos ||= [];
  for (const f of files) a.photos.push(await shrink(f));
  await putInsp(cur); refreshItem(c); toast(`사진 ${files.length}장 추가`);
};
function refreshItem(code) {
  const it = ITEMS.find(i => i.code === code);
  const el = document.getElementById('it-' + code);
  el.outerHTML = itemHTML(it);
  renderPhotos(); renderScore();
  const done = ITEMS.filter(i => i.area === curArea && cur.answers[i.code]?.result).length;
  $('#areaTabs .on .n').textContent = `${done}/${ITEMS.filter(i => i.area === curArea).length}`;
}
// 사진은 긴 변 1600px JPEG 로 줄여 저장 (휴대폰 용량 절약)
function shrink(file) {
  return new Promise(ok => {
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => {
      const k = Math.min(1, 1600 / Math.max(img.width, img.height));
      const c = document.createElement('canvas'); c.width = img.width * k; c.height = img.height * k;
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      c.toBlob(b => ok(b || file), 'image/jpeg', 0.8);
    };
    img.onerror = () => ok(file);
    img.src = url;
  });
}

$('#finishBtn').onclick = async () => {
  const missing = ITEMS.filter(i => !cur.answers[i.code]?.result);
  const noPhoto = ITEMS.filter(i => i.photoRequired && cur.answers[i.code]?.result === '부적합' && !(cur.answers[i.code].photos || []).length);
  const bad = noPhoto[0] || missing[0];
  if (bad) {
    toast(noPhoto.length ? `사진필수 부적합 항목에 사진이 없습니다 (${noPhoto.map(i => i.code).join(', ')})` : `미입력 항목 ${missing.length}개가 있습니다 (${missing[0].code}부터)`, 4000);
    curArea = bad.area; renderCheck();
    const el = document.getElementById('it-' + bad.code); el.classList.add('err'); el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    return;
  }
  cur.status = '완료'; cur.finished = Date.now(); cur.updated = Date.now();
  await putInsp(cur); toast('저장했습니다'); openResult();
};

/* ---------- 3. 결과 화면 ---------- */
function openResult() {
  const sc = score(cur);
  show('result', cur.store.name);
  setTimeout(() => showDetailPhotos(cur));
  $('#resultBody').innerHTML = `
    ${sc.crit.length ? `<div class="critBox"><h3>⚠ 중대 항목 부적합 ${sc.crit.length}건</h3>${sc.crit.map(i => `<div>· ${i.code} ${esc(i.name)}${cur.answers[i.code].memo ? ` — <i>${esc(cur.answers[i.code].memo)}</i>` : ''}</div>`).join('')}</div>` : ''}
    <div class="card"><div class="meta">${cur.date} · ${esc(cur.inspector)} · ${cur.id}${cur.sample ? ' <span class="tag sample">예시</span>' : ''}</div>
      <div class="big">${sc.pct ?? '-'}<small style="font-size:18px">점</small></div>
      <div class="meta">획득 ${sc.got} / 적용 배점 ${sc.total} (해당없음 제외)</div></div>
    <div class="card">${AREAS.map(a => { const r = sc.byArea[a]; return `<div class="areaRow"><span>${esc(a)}</span><b>${r.total ? Math.round(r.got / r.total * 100) + '점' : '-'} <small style="font-weight:400;color:#666">${r.got}/${r.total}</small></b></div>`; }).join('')}</div>
    <div class="card"><b>항목별 결과</b>${detailHTML(cur)}</div>`;
}
$('#resEdit').onclick = async () => { cur.status = '작성중'; await putInsp(cur); openCheck(); };
$('#resDelete').onclick = async () => { if (confirm('이 점검 기록과 사진을 모두 지울까요?')) { await delInsp(cur.id); show(lastTab); } };
$('#resExport').onclick = () => exportCSV([cur], `점검_${cur.id}.csv`);
$('#resPhotos').onclick = () => exportPhotos(cur);
$('#exportAll').onclick = () => show('export');

/* ---------- CSV 만들기 ---------- */
// 점검이력_2026Q3.csv 와 같은 형식: UTF-8 BOM(엑셀 한글 깨짐 방지) · CRLF 줄바꿈 · 마지막 줄도 CRLF · 쉼표 등이 있을 때만 따옴표
const DETAIL_HEAD = ['점검ID', '점검일', '매장코드', '매장명', '권역', '점검자', '항목코드', '영역', '점검항목', '배점', '결과', '메모', '사진수'];
const SUMMARY_HEAD = ['점검ID', '점검일', '매장코드', '매장명', '권역', '운영형태', '담당SV', '점검자', '점수', '획득배점', '적용배점', '적합수', '부적합수', '해당없음수', '중대부적합수', '중대부적합항목', '사진수'];
const ITEMS_BY_CODE = [...ITEMS].sort((a, b) => a.code < b.code ? -1 : 1);   // 기존 파일처럼 항목코드 순
function csvCell(v) { v = String(v ?? ''); return /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; }
function csvText(rows, withHead) { return (withHead ? '\ufeff' : '') + rows.map(r => r.map(csvCell).join(',') + '\r\n').join(''); }
const byId = list => [...list].sort((a, b) => a.id < b.id ? -1 : 1);
function detailRows(list) {
  const rows = [];
  for (const x of byId(list)) for (const i of ITEMS_BY_CODE) {
    const a = x.answers[i.code] || {}, ng = a.result === '부적합';
    rows.push([x.id, x.date, x.store.code, x.store.name, x.store.region, x.inspector, i.code, i.area, i.name, i.points, a.result || '', ng ? a.memo || '' : '', ng ? (a.photos || []).length : 0]);
  }
  return rows;
}
function summaryRows(list) {
  return byId(list).map(x => {
    const sc = score(x), cnt = r => ITEMS.filter(i => x.answers[i.code]?.result === r).length;
    const photos = ITEMS.reduce((n, i) => n + (x.answers[i.code]?.result === '부적합' ? (x.answers[i.code].photos || []).length : 0), 0);
    return [x.id, x.date, x.store.code, x.store.name, x.store.region, x.store.type, x.store.sv, x.inspector, sc.pct ?? '', sc.got, sc.total, cnt('적합'), cnt('부적합'), cnt('해당없음'), sc.crit.length, sc.crit.map(i => `${i.code} ${i.name}`).join(' / '), photos];
  });
}
function downloadCSV(head, rows, name, withHead = true) {
  const blob = new Blob([csvText(withHead ? [head, ...rows] : rows, withHead)], { type: 'text/csv;charset=utf-8' });
  shareOrDownload([new File([blob], name, { type: 'text/csv' })]);
}
function exportCSV(list, name) { downloadCSV(DETAIL_HEAD, detailRows(list), name); }

/* ---------- 내보내기 탭 ---------- */
const quarterOf = d => { const y = +d.slice(0, 4), q = Math.floor((+d.slice(5, 7) - 1) / 3); return { y, q }; };
const qRange = (y, q) => [`${y}-${String(q * 3 + 1).padStart(2, '0')}-01`, ymd(new Date(y, q * 3 + 3, 0))];
function setPreset(p) {
  const { y, q } = quarterOf(today());
  let r = ['', ''];
  if (p === 'this') r = qRange(y, q);
  if (p === 'last') r = q ? qRange(y, q - 1) : qRange(y - 1, 3);
  $('#exFrom').value = r[0]; $('#exTo').value = r[1];
  for (const b of document.querySelectorAll('#exPreset button')) b.classList.toggle('on', b.dataset.p === p);
  if (db) renderExport();   // 시작할 때는 저장소가 열리기 전이라 건너뜀 (탭을 열 때 다시 그림)
}
async function exportList() {
  const f = $('#exFrom').value, t = $('#exTo').value, sample = $('#exSample').checked;
  return (await allInsp()).filter(x => x.status === '완료' && (sample || !x.sample) && (!f || x.date >= f) && (!t || x.date <= t));
}
function exportName(kind) {
  const f = $('#exFrom').value, t = $('#exTo').value;
  let span = '전체';
  if (f && t) { const a = quarterOf(f), [qf, qt] = qRange(a.y, a.q); span = f === qf && t === qt ? `${a.y}Q${a.q + 1}` : `${f.replace(/-/g, '')}-${t.replace(/-/g, '')}`; }
  return `${kind}_${span}.csv`;
}
async function renderExport() {
  const list = await exportList(), all = (await allInsp()).filter(x => x.status === '완료');
  const drafts = (await allInsp()).filter(x => x.status !== '완료').length;
  $('#exSampleRow').hidden = !all.some(x => x.sample);
  $('#exCount').innerHTML = `<b>${list.length}</b>건 · 상세 ${list.length * ITEMS.length}행 · 요약 ${list.length}행` + (drafts ? `<div class="meta">작성 중인 점검 ${drafts}건은 들어가지 않습니다.</div>` : '');
  $('#exDetail').disabled = $('#exSummary').disabled = !list.length;
  const rows = detailRows(list).slice(0, 3);
  $('#exPreview').textContent = list.length ? [DETAIL_HEAD, ...rows].map(r => r.map(csvCell).join(',')).join('\n') + '\n…' : '내보낼 점검이 없습니다.';
}
$('#exPreset').onclick = e => { const b = e.target.closest('button'); if (b) setPreset(b.dataset.p); };
$('#exFrom').onchange = $('#exTo').onchange = () => { for (const b of document.querySelectorAll('#exPreset button')) b.classList.remove('on'); renderExport(); };
$('#exSample').onchange = renderExport;
$('#exDetail').onclick = async () => downloadCSV(DETAIL_HEAD, detailRows(await exportList()), exportName('점검이력'), $('#exHead').checked);
$('#exSummary').onclick = async () => downloadCSV(SUMMARY_HEAD, summaryRows(await exportList()), exportName('점검요약'));

function exportPhotos(x) {
  const files = [];
  for (const i of ITEMS) {
    const a = x.answers[i.code];
    if (a?.result === '부적합') (a.photos || []).forEach((b, n) => files.push(new File([b], `${x.id}_${i.code}_${n + 1}.jpg`, { type: 'image/jpeg' })));
  }
  if (!files.length) return toast('사진이 없습니다');
  shareOrDownload(files);
}
// 휴대폰은 공유 시트(카카오톡 · 메일 · 파일 저장 등)로, PC 는 내려받기로
async function shareOrDownload(files) {
  if (navigator.canShare && navigator.canShare({ files })) {
    try { await navigator.share({ files }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  for (const f of files) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name;
    document.body.append(a); a.click(); a.remove();
    await new Promise(r => setTimeout(r, 300));
  }
}

/* ---------- 항목별 결과 (결과 화면) ---------- */
function detailHTML(x) {
  return AREAS.map(area => `<div class="ah">${esc(area)}</div>` + ITEMS.filter(i => i.area === area).map(i => {
    const a = x.answers[i.code] || {};
    return `<div class="detail"><div class="h"><span>${i.critical ? '<span class="tag crit">중대</span> ' : ''}<small style="color:#888">${i.code}</small> ${esc(i.name)}</span><span class="res ${a.result || ''}">${a.result || '미입력'}</span></div>
      ${a.result === '부적합' && a.memo ? `<div class="memo">${esc(a.memo)}</div>` : ''}
      ${a.result === '부적합' && (a.photos || []).length ? `<div class="photos" data-view="${i.code}"></div>` : ''}</div>`;
  }).join('')).join('');
}
function showDetailPhotos(x) {
  for (const box of document.querySelectorAll('[data-view]')) {
    for (const b of x.answers[box.dataset.view].photos) {
      const img = document.createElement('img'); img.src = URL.createObjectURL(b); box.append(img);
    }
  }
}
$('#resultBody').onclick = e => {
  if (e.target.tagName !== 'IMG') return;
  const v = document.createElement('div'); v.id = 'viewer';
  v.innerHTML = `<img src="${e.target.src}">`; v.onclick = () => v.remove();
  document.body.append(v);
};

/* ---------- 기록 탭: 날짜별 ---------- */
const WD = '일월화수목금토';
async function renderHistory() {
  const done = (await allInsp()).filter(x => x.status === '완료').sort((a, b) => b.date.localeCompare(a.date) || b.finished - a.finished);
  $('#exportRow').hidden = !done.length;
  if (!done.length) { $('#histBody').innerHTML = '<div class="card"><p>완료된 점검이 없습니다.</p><p class="meta">점검 탭에서 점검을 마치거나, 현황 탭에서 예시 데이터를 넣어 보세요.</p></div>'; return; }
  const days = {};
  for (const x of done) (days[x.date] ||= []).push(x);
  $('#histBody').innerHTML = Object.entries(days).map(([d, list]) => {
    const wd = WD[new Date(d + 'T00:00:00').getDay()];
    return `<div class="day">${d} (${wd}) <small>${list.length}건</small></div><ul class="list">` + list.map(x => {
      const sc = score(x);
      const ng = ITEMS.filter(i => x.answers[i.code]?.result === '부적합').length;
      return `<li data-id="${x.id}"><div><b>${esc(x.store.name)}</b><div class="meta">${esc(x.inspector)} · 부적합 ${ng}건${x.sample ? ' · <span class="tag sample">예시</span>' : ''}</div></div>
        <div style="display:flex;gap:4px;flex-direction:column;align-items:flex-end"><b style="font-size:18px">${sc.pct ?? '-'}<small style="font-size:12px">점</small></b>${sc.crit.length ? `<span class="tag crit">중대 ${sc.crit.length}</span>` : ''}</div></li>`;
    }).join('') + '</ul>';
  }).join('');
}
$('#histBody').onclick = async e => {
  const li = e.target.closest('li[data-id]'); if (!li) return;
  cur = await getInsp(li.dataset.id); openResult();
};

/* ---------- 현황 탭 ---------- */
let weeks = 8;
const monday = d => { const t = new Date(d + 'T00:00:00'); t.setDate(t.getDate() - (t.getDay() + 6) % 7); return t; };
const ymd = t => new Date(t - t.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);

async function renderStats() {
  const all = (await allInsp()).filter(x => x.status === '완료');
  $('#statsEmpty').hidden = !!all.length;
  $('#statsMain').hidden = !all.length;
  $('#sampleAdd2').hidden = all.some(x => x.sample);
  $('#sampleDel').hidden = !all.some(x => x.sample);
  if (!all.length) return;
  for (const b of document.querySelectorAll('#period button')) b.classList.toggle('on', +b.dataset.w === weeks);

  // 기간: 이번 주 월요일부터 거슬러 N주
  let from = '';
  if (weeks) { const m = monday(today()); m.setDate(m.getDate() - 7 * (weeks - 1)); from = ymd(m); }
  const list = all.filter(x => x.date >= from);

  let checked = 0, ng = 0, sum = 0, n = 0;
  const critStores = new Map(), area = {}, itemNg = {}, week = {};
  for (const x of list) {
    const sc = score(x);
    if (sc.pct != null) { sum += sc.pct; n++; const w = ymd(monday(x.date)); (week[w] ||= []).push(sc.pct); }
    if (sc.crit.length) critStores.set(x.store.code, { x, crit: sc.crit });
    for (const i of ITEMS) {
      const r = x.answers[i.code]?.result;
      if (r !== '적합' && r !== '부적합') continue;
      const a = area[i.area] ||= { c: 0, ng: 0 };
      a.c++; checked++;
      if (r === '부적합') { a.ng++; ng++; itemNg[i.code] = (itemNg[i.code] || 0) + 1; }
    }
  }
  const pct = (a, b) => b ? (a / b * 100).toFixed(1) : '-';
  $('#kpis').innerHTML = [
    ['점검 수', list.length, '건'],
    ['평균 점수', n ? (sum / n).toFixed(1) : '-', '점'],
    ['부적합률', pct(ng, checked), '%'],
    ['중대 부적합 매장', critStores.size, '곳', critStores.size > 0],
  ].map(([l, v, u, alert]) => `<div class="kpi${alert ? ' alert' : ''}"><div class="l">${l}</div><div class="v">${v}<small>${u}</small></div></div>`).join('');
  if (!list.length) { for (const id of ['#chArea', '#chWeek', '#chTop']) $(id).innerHTML = '<p class="meta">이 기간에 점검이 없습니다.</p>'; $('#critStores').innerHTML = ''; return; }

  // 영역별 부적합률 (가로 막대, 높은 순)
  const ar = AREAS.map(a => ({ a, v: area[a] ? area[a].ng / area[a].c * 100 : 0, ng: area[a]?.ng || 0, c: area[a]?.c || 0 })).sort((p, q) => q.v - p.v);
  const amax = Math.max(...ar.map(r => r.v), 1);
  $('#chArea').innerHTML = ar.map(r => `<div class="hbar" title="${r.ng}/${r.c}"><span class="lab">${esc(r.a)}</span><div class="track"><div class="fill" style="width:${r.v / amax * 100}%"></div></div><span class="num">${r.v.toFixed(1)}%</span></div>`).join('')
    + '<p class="meta">부적합 ÷ (적합 + 부적합) 항목 수, 해당없음 제외</p>';

  // 주별 평균 점수 (선 그래프, 기간 안의 모든 주 표시)
  const ws = [];
  const start = weeks ? monday(from) : monday(list.reduce((m, x) => x.date < m ? x.date : m, today()));
  for (let t = new Date(start); t <= monday(today()); t.setDate(t.getDate() + 7)) ws.push(ymd(t));
  $('#chWeek').innerHTML = lineChart(ws.map(w => ({ label: w.slice(5).replace('-', '/'), v: week[w] ? week[w].reduce((a, b) => a + b, 0) / week[w].length : null, n: week[w]?.length || 0 })));

  // 부적합 상위 5 항목
  const top = Object.entries(itemNg).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const tmax = top.length ? top[0][1] : 1;
  $('#chTop').innerHTML = top.length ? '<div class="top">' + top.map(([c, k], idx) => {
    const it = ITEMS.find(i => i.code === c);
    return `<div class="hbar"><b>${idx + 1}</b><span class="lab">${it.critical ? '<span class="tag crit">중대</span> ' : ''}${esc(it.name)}</span><span class="num">${k}건</span>
      <div class="track sub2"><div class="fill" style="width:${k / tmax * 100}%"></div></div></div>`;
  }).join('') + '</div><p class="meta">점검 ' + list.length + '건 중 해당 항목이 부적합으로 나온 횟수</p>' : '<p class="meta">부적합 항목이 없습니다.</p>';

  $('#critStores').innerHTML = critStores.size ? [...critStores.values()].sort((a, b) => b.x.date.localeCompare(a.x.date)).map(({ x, crit }) =>
    `<li data-id="${x.id}"><div><b>${esc(x.store.name)}</b><div class="meta">${x.date} · ${crit.map(i => esc(i.name)).join(', ')}</div></div><span class="tag crit">${crit.length}</span></li>`).join('')
    : '<li class="empty">없음</li>';
}

function lineChart(pts) {
  const W = 340, H = 190, L = 34, R = 10, T = 16, B = 30;
  const vals = pts.filter(p => p.v != null).map(p => p.v);
  if (!vals.length) return '<p class="meta">점수 기록이 없습니다.</p>';
  let lo = Math.floor(Math.min(...vals) / 5) * 5 - 5, hi = Math.min(100, Math.ceil(Math.max(...vals) / 5) * 5 + 5);
  if (hi - lo < 10) lo = hi - 10;
  const x = i => L + (pts.length === 1 ? (W - L - R) / 2 : i * (W - L - R) / (pts.length - 1));
  const y = v => T + (hi - v) / (hi - lo) * (H - T - B);
  const ticks = [lo, (lo + hi) / 2, hi];
  let path = '', seg = false;
  pts.forEach((p, i) => { if (p.v == null) { seg = false; return; } path += (seg ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(p.v).toFixed(1); seg = true; });
  const step = Math.ceil(pts.length / 8);
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="주별 평균 점수">
    ${ticks.map(t => `<line x1="${L}" x2="${W - R}" y1="${y(t)}" y2="${y(t)}" stroke="#e5e7eb"/><text x="${L - 6}" y="${y(t) + 4}" font-size="11" text-anchor="end" fill="#666">${Math.round(t)}</text>`).join('')}
    <path d="${path}" fill="none" stroke="#1f3a5f" stroke-width="2.5" stroke-linejoin="round"/>
    ${pts.map((p, i) => p.v == null ? '' : `<circle cx="${x(i)}" cy="${y(p.v)}" r="4" fill="#1f3a5f"><title>${p.label} 주 · ${p.v.toFixed(1)}점 · ${p.n}건</title></circle>${pts.length <= 8 ? `<text x="${x(i)}" y="${y(p.v) - 8}" font-size="11" text-anchor="middle" fill="#1f3a5f" font-weight="700">${p.v.toFixed(1)}</text>` : ''}`).join('')}
    ${pts.map((p, i) => i % step ? '' : `<text x="${x(i)}" y="${H - 10}" font-size="10.5" text-anchor="middle" fill="#666">${p.label}</text>`).join('')}
  </svg><p class="meta">주(월요일 시작)마다 완료된 점검 점수의 평균, 빈 주는 점검 없음</p>`;
}

$('#period').onclick = e => { const b = e.target.closest('button'); if (b) { weeks = +b.dataset.w; renderStats(); } };
$('#critStores').onclick = async e => { const li = e.target.closest('li[data-id]'); if (li) { cur = await getInsp(li.dataset.id); openResult(); } };
for (const b of document.querySelectorAll('.sampleAdd')) b.onclick = async () => {
  b.disabled = true; toast('예시 데이터를 만드는 중…');
  for (const x of await makeSample()) await putInsp(x);
  b.disabled = false; toast('예시 점검 40건을 넣었습니다'); renderStats();
};
$('#sampleDel').onclick = async () => {
  if (!confirm('예시 점검 기록을 모두 지울까요? (직접 입력한 기록은 그대로 둡니다)')) return;
  for (const x of await allInsp()) if (x.sample) await delInsp(x.id);
  toast('예시 데이터를 지웠습니다'); renderStats();
};

/* ---------- 시작 ---------- */
setPreset('this');
// 오프라인 사용 · 홈 화면 설치 (https 또는 localhost 에서만 동작)
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js');
openDB().then(() => show('home')).catch(() => alert('이 브라우저에서는 저장 기능을 쓸 수 없습니다.'));
if (navigator.storage?.persist) navigator.storage.persist();
