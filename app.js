'use strict';

/* ---------- 저장소 (IndexedDB) ---------- */
const DB_NAME = 'observation-log';
const DEFAULT_EMOTIONS = ['불안', '짜증', '답답함', '서운함', '피곤함', '긴장', '지루함', '편안함', '뿌듯함', '설렘'];
let db;
let entries = [];          // 메모리 사본: {id, occurredAt, createdAt, updatedAt, memo, emotions[]}
let emotionWords = [];     // 버튼으로 보일 감정 단어

function openDB() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = () => {
      const d = r.result;
      if (!d.objectStoreNames.contains('entries')) d.createObjectStore('entries', { keyPath: 'id' });
      if (!d.objectStoreNames.contains('meta')) d.createObjectStore('meta', { keyPath: 'key' });
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
function run(store, mode, op) {
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const req = op(t.objectStore(store));
    t.oncomplete = () => resolve(req ? req.result : undefined);
    t.onerror = t.onabort = () => reject(t.error);
  });
}
const putEntry = e => run('entries', 'readwrite', s => s.put(e));
const removeEntry = id => run('entries', 'readwrite', s => s.delete(id));
const saveEmotionWords = () => run('meta', 'readwrite', s => s.put({ key: 'emotions', value: emotionWords }));

async function loadAll() {
  entries = await run('entries', 'readonly', s => s.getAll()) || [];
  const meta = await run('meta', 'readonly', s => s.get('emotions'));
  emotionWords = meta ? meta.value : [...DEFAULT_EMOTIONS];
  if (!meta) await saveEmotionWords();
}

/* ---------- 유틸 ---------- */
const $ = id => document.getElementById(id);
const pad = n => String(n).padStart(2, '0');
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const toLocalInput = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
const dayKey = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const WEEK = ['일', '월', '화', '수', '목', '금', '토'];
const byOccurredDesc = (a, b) => b.occurredAt.localeCompare(a.occurredAt);

function dayLabel(key) {
  const today = dayKey(new Date());
  const y = new Date(); y.setDate(y.getDate() - 1);
  const d = new Date(key + 'T00:00');
  const base = `${d.getMonth() + 1}월 ${d.getDate()}일 (${WEEK[d.getDay()]})`;
  if (key === today) return `오늘 · ${base}`;
  if (key === dayKey(y)) return `어제 · ${base}`;
  return d.getFullYear() === new Date().getFullYear() ? base : `${d.getFullYear()}년 ${base}`;
}
const timeLabel = iso => { const d = new Date(iso); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };

function toast(msg) {
  const t = $('toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (t.hidden = true), 1800);
}

/* ---------- 상단 상태 ---------- */
function renderStatus() {
  const today = dayKey(new Date());
  const count = entries.filter(e => dayKey(new Date(e.occurredAt)) === today).length;
  if (!entries.length) { $('status').textContent = '아직 기록이 없어요'; return; }
  const last = entries.reduce((m, e) => (e.createdAt > m ? e.createdAt : m), '');
  const mins = Math.floor((Date.now() - new Date(last)) / 60000);
  let ago;
  if (mins < 1) ago = '방금';
  else if (mins < 60) ago = `${mins}분 전`;
  else if (mins < 60 * 24) ago = `${Math.floor(mins / 60)}시간 전`;
  else ago = `${Math.floor(mins / 1440)}일 전`;
  $('status').textContent = `오늘 ${count}개 · 마지막 기록 ${ago}`;
}

/* ---------- 기록 폼 ---------- */
let editingId = null;
let timeTouched = false;
let selected = new Set();

function resetForm() {
  editingId = null;
  timeTouched = false;
  selected = new Set();
  $('occurredAt').value = toLocalInput(new Date());
  $('memo').value = localStorage.getItem('draft') || '';
  $('newEmotion').value = '';
  $('editBanner').hidden = true;
  $('cancelEdit').hidden = true;
  $('deleteEntry').hidden = true;
  $('saveBtn').textContent = '기록';
  renderFormChips();
}

function renderFormChips() {
  // 선택된 단어 중 목록에 없는 것(예: 지운 단어로 된 옛 기록)도 보이게
  const words = [...emotionWords, ...[...selected].filter(w => !emotionWords.includes(w))];
  $('emotionChips').innerHTML = words.map(w =>
    `<button type="button" class="chip${selected.has(w) ? ' selected' : ''}" data-word="${esc(w)}">${esc(w)}</button>`
  ).join('');
}

$('emotionChips').addEventListener('click', e => {
  const b = e.target.closest('.chip');
  if (!b) return;
  const w = b.dataset.word;
  selected.has(w) ? selected.delete(w) : selected.add(w);
  b.classList.toggle('selected');
});

async function addEmotionFromInput() {
  const w = $('newEmotion').value.trim();
  if (!w) return;
  if (!emotionWords.includes(w)) { emotionWords.push(w); await saveEmotionWords(); }
  selected.add(w);
  $('newEmotion').value = '';
  renderFormChips();
}
$('addEmotion').addEventListener('click', addEmotionFromInput);
$('newEmotion').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); addEmotionFromInput(); } });

$('occurredAt').addEventListener('input', () => (timeTouched = true));
$('timeNow').addEventListener('click', () => { $('occurredAt').value = toLocalInput(new Date()); timeTouched = false; });
$('memo').addEventListener('input', () => { if (!editingId) localStorage.setItem('draft', $('memo').value); });

// 시간을 건드리지 않았으면 화면의 시각을 계속 지금으로 맞춤
setInterval(() => {
  if (!timeTouched && !editingId) $('occurredAt').value = toLocalInput(new Date());
  renderStatus();
}, 30000);

$('entryForm').addEventListener('submit', async e => {
  e.preventDefault();
  const memo = $('memo').value.trim();
  if (!memo) { toast('메모를 적어 주세요'); $('memo').focus(); return; }
  if ($('newEmotion').value.trim()) await addEmotionFromInput();

  const now = new Date();
  const occurred = (timeTouched || editingId) && $('occurredAt').value ? new Date($('occurredAt').value) : now;
  if (isNaN(occurred)) { toast('시각을 확인해 주세요'); return; }

  if (editingId) {
    const old = entries.find(x => x.id === editingId);
    const updated = { ...old, occurredAt: occurred.toISOString(), memo, emotions: [...selected], updatedAt: now.toISOString() };
    await putEntry(updated);
    entries = entries.map(x => (x.id === editingId ? updated : x));
    toast('수정했어요');
  } else {
    const entry = {
      id: uid(), occurredAt: occurred.toISOString(), createdAt: now.toISOString(),
      updatedAt: now.toISOString(), memo, emotions: [...selected],
    };
    await putEntry(entry);
    entries.push(entry);
    localStorage.removeItem('draft');
    toast('기록했어요');
  }
  const wasEditing = editingId;
  resetForm();
  renderAll();
  if (wasEditing) showView(returnView);
});

let returnView = 'timeline';
function openEditor(id) {
  const en = entries.find(x => x.id === id);
  if (!en) return;
  returnView = currentView;
  editingId = id;
  selected = new Set(en.emotions);
  $('occurredAt').value = toLocalInput(new Date(en.occurredAt));
  $('memo').value = en.memo;
  $('editBanner').hidden = false;
  $('cancelEdit').hidden = false;
  $('deleteEntry').hidden = false;
  $('saveBtn').textContent = '수정 저장';
  renderFormChips();
  showView('write');
}
$('cancelEdit').addEventListener('click', () => { resetForm(); showView(returnView); });
$('deleteEntry').addEventListener('click', async () => {
  if (!editingId || !confirm('이 기록을 지울까요? 되돌릴 수 없어요.')) return;
  await removeEntry(editingId);
  entries = entries.filter(x => x.id !== editingId);
  toast('지웠어요');
  resetForm();
  renderAll();
  showView(returnView);
});

/* ---------- 카드 목록 ---------- */
function highlight(text, q) {
  if (!q) return esc(text);
  const re = new RegExp(`(${q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi');
  return text.split(re).map((part, i) => (i % 2 ? `<mark>${esc(part)}</mark>` : esc(part))).join('');
}
function cardsByDay(list, q = '') {
  if (!list.length) return '';
  let html = '', current = '';
  for (const en of [...list].sort(byOccurredDesc)) {
    const k = dayKey(new Date(en.occurredAt));
    if (k !== current) { html += `<div class="day-head">${dayLabel(k)}</div>`; current = k; }
    html += `<div class="card" data-id="${en.id}">
      <div class="card-time">${timeLabel(en.occurredAt)}</div>
      <p class="card-memo">${highlight(en.memo, q)}</p>
      ${en.emotions.length ? `<div class="chips">${en.emotions.map(w => `<span class="chip-sm">${highlight(w, q)}</span>`).join('')}</div>` : ''}
    </div>`;
  }
  return html;
}
document.querySelector('main').addEventListener('click', e => {
  const c = e.target.closest('.card');
  if (c) openEditor(c.dataset.id);
});

function renderTimeline() {
  $('timelineList').innerHTML = cardsByDay(entries) || '<div class="empty">아직 기록이 없어요.<br>기록 탭에서 첫 관찰을 적어 보세요.</div>';
}

/* ---------- 모아보기 ---------- */
let collectWord = null;
function renderCollect() {
  const counts = new Map();
  for (const en of entries) for (const w of en.emotions) counts.set(w, (counts.get(w) || 0) + 1);
  const rows = [...counts].sort((a, b) => b[1] - a[1]);
  $('collectWords').innerHTML = rows.length
    ? rows.map(([w, n]) => `<button type="button" class="collect-row" data-word="${esc(w)}"><span>${esc(w)}</span><span class="count">${n}개</span></button>`).join('')
    : '<div class="empty">감정 단어를 붙인 기록이 아직 없어요.</div>';
  if (collectWord) {
    const list = entries.filter(en => en.emotions.includes(collectWord));
    if (!list.length) { closeCollect(); return; }
    $('collectTitle').textContent = `${collectWord} · ${list.length}개`;
    $('collectList').innerHTML = cardsByDay(list);
  }
}
function closeCollect() {
  collectWord = null;
  $('collectResult').hidden = true;
  $('collectWords').hidden = false;
}
$('collectWords').addEventListener('click', e => {
  const b = e.target.closest('.collect-row');
  if (!b) return;
  collectWord = b.dataset.word;
  $('collectWords').hidden = true;
  $('collectResult').hidden = false;
  renderCollect();
  window.scrollTo(0, 0);
});
$('collectBack').addEventListener('click', closeCollect);

/* ---------- 검색 ---------- */
function renderSearch() {
  const q = $('searchInput').value.trim();
  if (!q) { $('searchCount').textContent = ''; $('searchList').innerHTML = ''; return; }
  const lq = q.toLowerCase();
  const list = entries.filter(en => en.memo.toLowerCase().includes(lq) || en.emotions.some(w => w.toLowerCase().includes(lq)));
  $('searchCount').textContent = `${list.length}개 찾음`;
  $('searchList').innerHTML = cardsByDay(list, q);
}
$('searchInput').addEventListener('input', renderSearch);

/* ---------- 설정 ---------- */
function renderSettings() {
  $('settingsWords').innerHTML = emotionWords.map(w =>
    `<button type="button" class="chip" data-word="${esc(w)}">${esc(w)}<span class="x">×</span></button>`
  ).join('') || '<span class="hint">단어가 없어요. 기록 화면에서 직접 입력하면 추가됩니다.</span>';
  $('storageInfo').textContent = `기록 ${entries.length}개가 이 폰에 저장되어 있어요.`;
}
$('settingsWords').addEventListener('click', async e => {
  const b = e.target.closest('.chip');
  if (!b || !confirm(`'${b.dataset.word}' 버튼을 목록에서 뺄까요?`)) return;
  emotionWords = emotionWords.filter(w => w !== b.dataset.word);
  await saveEmotionWords();
  renderAll();
});
$('openSettings').addEventListener('click', () => showView('settings'));
$('closeSettings').addEventListener('click', () => showView('write'));

function download(name, content, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const stamp = () => { const d = new Date(); return `${dayKey(d)}_${pad(d.getHours())}${pad(d.getMinutes())}`; };

function buildJson() {
  return JSON.stringify({ app: 'observation-log', version: 1, exportedAt: new Date().toISOString(), emotions: emotionWords, entries }, null, 2);
}
function buildCsv() {
  const cell = v => `"${String(v).replace(/"/g, '""')}"`;
  const fmt = iso => { const d = new Date(iso); return `${dayKey(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const rows = [['일어난 시각', '적은 시각', '메모', '감정']];
  for (const en of [...entries].sort(byOccurredDesc)) rows.push([fmt(en.occurredAt), fmt(en.createdAt), en.memo, en.emotions.join(', ')]);
  return '﻿' + rows.map(r => r.map(cell).join(',')).join('\r\n');
}
$('exportJson').addEventListener('click', () => download(`관찰일지_백업_${stamp()}.json`, buildJson(), 'application/json'));
$('exportCsv').addEventListener('click', () => download(`관찰일지_${stamp()}.csv`, buildCsv(), 'text/csv'));

$('importFile').addEventListener('change', async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (data.app !== 'observation-log' || !Array.isArray(data.entries)) throw new Error('형식');
    const valid = data.entries.filter(x => x && x.id && x.occurredAt && typeof x.memo === 'string');
    const have = new Set(entries.map(x => x.id));
    const fresh = valid.filter(x => !have.has(x.id));
    if (!confirm(`백업에 기록 ${valid.length}개가 있어요. 이 폰에 없는 ${fresh.length}개를 추가할까요? (지금 기록은 지워지지 않아요)`)) return;
    for (const x of fresh) {
      const en = { ...x, emotions: Array.isArray(x.emotions) ? x.emotions : [], createdAt: x.createdAt || x.occurredAt, updatedAt: x.updatedAt || x.occurredAt };
      await putEntry(en);
      entries.push(en);
    }
    for (const w of data.emotions || []) if (!emotionWords.includes(w)) emotionWords.push(w);
    await saveEmotionWords();
    renderAll();
    toast(`${fresh.length}개를 복원했어요`);
  } catch {
    alert('관찰일지 백업 파일이 아니거나 파일이 손상됐어요.');
  }
});

/* ---------- 화면 전환 ---------- */
let currentView = 'write';
function showView(name) {
  currentView = name;
  document.querySelectorAll('.view').forEach(v => v.classList.toggle('active', v.id === `view-${name}`));
  document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('active', b.dataset.view === name));
  if (name === 'write' && !editingId) $('occurredAt').value = timeTouched ? $('occurredAt').value : toLocalInput(new Date());
  if (name === 'settings') renderSettings();
  window.scrollTo(0, 0);
}
document.querySelector('.tabs').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  if (editingId) resetForm();
  showView(b.dataset.view);
});

function renderAll() {
  renderStatus();
  renderFormChips();
  renderTimeline();
  renderCollect();
  renderSearch();
  if (currentView === 'settings') renderSettings();
}

/* ---------- 시작 ---------- */
(async function init() {
  db = await openDB();
  await loadAll();
  resetForm();
  renderAll();
  const params = new URLSearchParams(location.search);
  if (params.has('new')) $('memo').focus();
  // 브라우저가 저장 공간을 임의로 비우지 않도록 요청
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  document.addEventListener('visibilitychange', () => { if (!document.hidden) renderStatus(); });
})();
