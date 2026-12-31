/**
 * app.js — Phonics 音標拼讀教室主入口
 * 負責載入 JSON 單一資料來源、開機登入與 40 人本機紀錄庫、串接 StorageManager / AudioEngine /
 * TeachingView / PracticeView / ExamView，以及頂部全域工具列與各類彈窗。
 */

import { HybridAudioEngine } from './audioEngine.js?v=2';
import { StorageManager, normalizeIdentity } from './storageManager.js?v=5';
import { TeachingView, drawMagicArch } from './teachingView.js?v=5';
import { PracticeView } from './practiceView.js?v=4';
import { ExamView } from './examView.js?v=5';

const appState = {
  mainMode: 'teaching', // 'teaching' | 'practice' | 'exam'
  phoneticSystem: 'kk', // 'kk' | 'ipa'
  speechRate: 1.0,      // 1.0 | 0.75
  phonemes: [],
  phonemeMap: new Map(),
  words: [],
  wordMap: new Map(),
  pendingImport: null,
  pendingClassUrlCode: null
};

let storage = null;
let audioEngine = null;
let teachingView = null;
let practiceView = null;
let examView = null;

function showToast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  if (!container) return;
  const dup = [...container.children].find(el => el.textContent === message);
  if (dup) dup.remove();

  const item = document.createElement('div');
  item.className = `toast-item ${type}`;
  item.textContent = message;
  container.appendChild(item);

  setTimeout(() => {
    item.style.opacity = '0';
    item.style.transition = 'opacity 0.25s';
    setTimeout(() => item.remove(), 260);
  }, 3800);
}

function getSymbol(phonemeId, withSlash = true) {
  const p = appState.phonemeMap.get(phonemeId);
  if (!p) return '';
  const sym = appState.phoneticSystem === 'kk' ? p.kk : p.ipa;
  return withSlash ? `/${sym}/` : sym;
}

function getWordPhonetic(wordObj) {
  if (!wordObj || !Array.isArray(wordObj.segments)) return '';
  const inner = wordObj.segments
    .filter(seg => seg.type !== 'silent' && seg.phonemeId)
    .map(seg => getSymbol(seg.phonemeId, false))
    .join('');
  return `/${inner}/`;
}

function formatTimeAgo(ts) {
  if (!ts) return '尚未匯出備份';
  const diffMin = Math.floor((Date.now() - ts) / 60000);
  if (diffMin < 1) return '剛剛已匯出';
  if (diffMin < 60) return `上次匯出：${diffMin} 分鐘前`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `上次匯出：${diffHr} 小時前`;
  return `上次匯出：${new Date(ts).toLocaleDateString('zh-TW')}`;
}

function downloadJsonFile(filename, jsonText) {
  const blob = new Blob([jsonText], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ==================== 全域導覽列控制 ====================

function switchMainMode(mode) {
  audioEngine.stopAll();
  appState.mainMode = mode;
  const isTeach = mode === 'teaching';
  const isPrac = mode === 'practice';
  const isExam = mode === 'exam';

  document.getElementById('view-teaching').classList.toggle('hidden', !isTeach);
  document.getElementById('view-practice').classList.toggle('hidden', !isPrac);
  document.getElementById('view-exam').classList.toggle('hidden', !isExam);

  document.getElementById('tab-teaching').classList.toggle('active', isTeach);
  document.getElementById('tab-practice').classList.toggle('active', isPrac);
  document.getElementById('tab-exam').classList.toggle('active', isExam);

  if (isPrac) {
    practiceView.refreshScopeOptions();
    if (practiceView.state.questions.length === 0) {
      practiceView.startRound();
    } else {
      requestAnimationFrame(() => drawMagicArch(document.getElementById('prac-prompt-container')));
    }
  } else if (isExam) {
    examView.render();
    if (examView.state.screen === 'active') {
      requestAnimationFrame(() => drawMagicArch(document.getElementById('exam-prompt-container')));
    }
  } else {
    requestAnimationFrame(() => drawMagicArch(document.getElementById('stage-word-container')));
  }
}

function applyPrefsToUi({ phoneticSystem, speechRate }, persist = false) {
  if (phoneticSystem) {
    appState.phoneticSystem = phoneticSystem === 'ipa' ? 'ipa' : 'kk';
    document.getElementById('btn-sys-kk').classList.toggle('active', appState.phoneticSystem === 'kk');
    document.getElementById('btn-sys-ipa').classList.toggle('active', appState.phoneticSystem === 'ipa');
  }
  if (speechRate) {
    appState.speechRate = Number(speechRate) === 0.75 ? 0.75 : 1.0;
    audioEngine.setRate(appState.speechRate);
    document.getElementById('rate-icon').textContent = appState.speechRate === 1.0 ? '⚡' : '🐢';
    document.getElementById('rate-label').textContent = appState.speechRate === 1.0 ? '正常 1.0x' : '慢速 0.75x';
  }
  if (persist && storage.hasActiveSession()) {
    storage.setCurrentPrefs({
      phoneticSystem: appState.phoneticSystem,
      speechRate: appState.speechRate
    });
  }
}

function updateRolePill() {
  const btn = document.getElementById('btn-role-sync');
  const label = document.getElementById('role-pill-text');
  btn.classList.remove('student-mode', 'guest-mode');

  if (storage.isTeacher()) {
    const cls = storage.getActiveClass();
    const prog = storage.getProgressSummary(cls);
    label.textContent = `👨‍🏫 ${cls.name} (${prog.done + prog.inProgress}/${prog.total}) ▾`;
  } else if (storage.isLoggedInStudent()) {
    const ident = storage.getCurrentIdentity();
    btn.classList.add('student-mode');
    label.textContent = `${ident.badgeText} ▾`;
  } else {
    btn.classList.add('guest-mode');
    label.textContent = '👤 遊客模式 ▾';
  }
}

// ==================== 本機 40 人紀錄庫查詢（唯讀查詢＋單筆匯出，不提供點擊登入） ====================

function renderVaultList(containerId, query = '', capElId = null) {
  const cap = storage.getVaultCapacity();
  if (capElId) {
    const capEl = document.getElementById(capElId);
    if (capEl) capEl.textContent = capElId === 'login-vault-cap' ? `${cap.count}/${cap.max}` : `${cap.count} / ${cap.max} 人`;
  }

  const listEl = document.getElementById(containerId);
  if (!listEl) return;

  const q = String(query || '').trim().toLowerCase();
  const list = storage.getStudentVaultList().filter(item => {
    if (!q) return true;
    const hay = `${item.className} ${item.displayClass} ${item.seatNo} ${item.studentName}`.toLowerCase();
    return hay.includes(q);
  });

  if (list.length === 0) {
    listEl.innerHTML = `<div style="font-size:0.8rem; color:var(--text-muted); padding:10px; text-align:center;">
      ${q ? '查無符合條件的學生紀錄' : '本機紀錄庫目前尚無學生登入紀錄'}
    </div>`;
    return;
  }

  listEl.innerHTML = list.map(item => {
    const dateStr = item.updatedAt ? new Date(item.updatedAt).toLocaleString('zh-TW', { hour12: false }) : '—';
    return `<div class="vault-item">
      <div>
        <strong>${item.displayClass} ${item.seatNo}號 ${item.studentName}</strong>
        <div class="vault-item-meta">
          測驗完賽 ${item.completedStages}/6 關（${item.totalScore} 分，作答 ${item.totalDone} 題）｜練習 ${item.practiceSolved} 題｜更新：${dateStr}
        </div>
      </div>
      <button type="button" class="btn btn-sm" data-vault-export="${item.key}">⬇️ 匯出 JSON</button>
    </div>`;
  }).join('');

  listEl.querySelectorAll('[data-vault-export]').forEach(btn => {
    btn.addEventListener('click', () => {
      try {
        const { filename, json } = storage.exportSingleUserJson(btn.dataset.vaultExport);
        downloadJsonFile(filename, json);
        showToast(`已匯出「${filename}」！`, 'ok');
      } catch (err) {
        showToast(err.message, 'warn');
      }
    });
  });
}

// ==================== 開機登入與登出流程 ====================

function openLoginModal() {
  audioEngine.stopAll();
  document.getElementById('modal-sync').classList.add('hidden');
  document.getElementById('modal-cert').classList.add('hidden');
  document.getElementById('modal-audio').classList.add('hidden');

  document.getElementById('login-class').value = '';
  document.getElementById('login-seat').value = '';
  document.getElementById('login-name').value = '';
  document.getElementById('login-vault-search').value = '';
  document.getElementById('login-vault-panel').classList.add('hidden');
  renderVaultList('login-vault-list', '', 'login-vault-cap');

  document.getElementById('modal-login').classList.remove('hidden');
  setTimeout(() => document.getElementById('login-class').focus(), 60);
}

async function finishLoginTransition(welcomeToast) {
  document.getElementById('modal-login').classList.add('hidden');
  // 清空上一位使用者的互動練習題庫快取與測驗畫面
  practiceView.state.questions = [];
  practiceView.state.roundFinished = false;
  examView.state.screen = 'lobby';
  restoreActiveContext();
  if (welcomeToast) showToast(welcomeToast, 'ok');
  await applyPendingClassUrlCodeIfAny();
}

function performLogout() {
  storage.logout();
  openLoginModal();
  showToast('已登出，請輸入下一位使用者的班級、座號與姓名。');
}

// ==================== 音檔完整度狀態與彈窗 ====================

async function scanAudioStatus() {
  const dot = document.getElementById('audio-status-dot');
  const label = document.getElementById('audio-status-label');
  label.textContent = '檢測音檔...';
  dot.className = 'status-dot';

  await audioEngine.checkPhonemeAvailability(appState.phonemes);
  const { ready, total } = audioEngine.getPhonemeStatusSummary(appState.phonemes);

  if (ready.length === total) {
    dot.className = 'status-dot ready';
    label.textContent = `音素 ${ready.length}/${total}`;
  } else if (ready.length === 0) {
    dot.className = 'status-dot missing';
    label.textContent = `音素 0/${total}`;
  } else {
    dot.className = 'status-dot';
    label.textContent = `音素 ${ready.length}/${total}`;
  }

  renderAudioModal();
}

function renderAudioModal() {
  const { ready, missing, total } = audioEngine.getPhonemeStatusSummary(appState.phonemes);
  const summaryEl = document.getElementById('audio-modal-summary');
  if (ready.length === total) {
    summaryEl.textContent = `✅ 太棒了！全部 ${total} 個標準音素 MP3 皆已就緒。`;
  } else {
    summaryEl.textContent = `目前已就緒 ${ready.length} / ${total} 個音素 MP3，尚缺 ${missing.length} 檔。可使用下方「44 音素錄音工作站」補齊。`;
  }

  const grid = document.getElementById('audio-status-grid');
  grid.innerHTML = appState.phonemes.map(p => {
    const ok = audioEngine.phonemeAvailability.get(p.id);
    return `<div class="audio-chip ${ok ? 'ok' : 'miss'}" title="${p.id}.mp3">
      <span class="phonetic-font">${getSymbol(p.id)}</span>
      <span>${ok ? '✓' : p.id}</span>
    </div>`;
  }).join('');
}

// ==================== 帳號、多班級與紀錄庫彈窗 ====================

function openSyncModal() {
  document.getElementById('sync-export-box').classList.add('hidden');
  document.getElementById('sync-import-preview').classList.add('hidden');
  document.getElementById('btn-apply-merge').classList.add('hidden');
  document.getElementById('btn-apply-overwrite').classList.add('hidden');
  document.getElementById('sync-vault-search').value = '';
  appState.pendingImport = null;
  renderSyncModal();
  document.getElementById('modal-sync').classList.remove('hidden');
}

function renderSyncModal() {
  const isTeacher = storage.isTeacher();
  const isGuest = storage.isGuest();
  const ident = storage.getCurrentIdentity();

  document.getElementById('sync-current-identity').textContent = isGuest
    ? '目前身分：👤 遊客模式（共用體驗紀錄，無證書）'
    : `目前身分：${ident.badgeText}`;

  document.getElementById('sync-teacher-panel').classList.toggle('hidden', !isTeacher);
  document.getElementById('sync-student-panel').classList.toggle('hidden', isTeacher);
  document.getElementById('btn-export-teacher-json').classList.toggle('hidden', !isTeacher);

  const backupLabel = document.getElementById('sync-last-backup');
  if (isTeacher) {
    const active = storage.getActiveClass();
    backupLabel.textContent = formatTimeAgo(active.lastExportedAt);
    document.getElementById('input-class-note').value = active.note || '';

    const listEl = document.getElementById('sync-class-list');
    const classes = storage.getClasses();
    listEl.innerHTML = classes.map(cls => {
      const prog = storage.getProgressSummary(cls);
      const isActive = cls.id === active.id;
      return `<div class="class-item ${isActive ? 'active' : ''}" data-cid="${cls.id}">
        <div>
          <strong>${cls.name}</strong>
          ${isActive ? '<span class="count-pill" style="background:var(--primary); color:#fff; margin-left:6px;">目前班級</span>' : ''}
          <div style="font-size:0.76rem; color:var(--text-muted); margin-top:2px;">
            已教完 ${prog.done}｜進行中 ${prog.inProgress}／共 ${prog.total} 音素
            ${cls.note ? `｜備忘：${cls.note}` : ''}
          </div>
        </div>
        <div style="display:flex; gap:5px; flex-wrap:wrap;">
          ${!isActive ? `<button type="button" class="btn btn-sm btn-primary" data-act="select" data-cid="${cls.id}">切換</button>` : ''}
          <button type="button" class="btn btn-sm" data-act="rename" data-cid="${cls.id}">更名</button>
          <button type="button" class="btn btn-sm" data-act="dup" data-cid="${cls.id}">複製</button>
          ${classes.length > 1 ? `<button type="button" class="btn btn-sm btn-danger-soft" data-act="del" data-cid="${cls.id}">刪除</button>` : ''}
        </div>
      </div>`;
    }).join('');

    listEl.querySelectorAll('button[data-act]').forEach(btn => {
      btn.addEventListener('click', () => {
        const cid = btn.dataset.cid;
        const act = btn.dataset.act;
        if (act === 'select') {
          storage.setActiveClass(cid);
          restoreActiveContext();
          renderSyncModal();
          showToast(`已切換至「${storage.getActiveClass().name}」，並還原上次上課書籤。`, 'ok');
        } else if (act === 'rename') {
          const cur = storage.getClasses().find(c => c.id === cid);
          const name = window.prompt('請輸入新的班級名稱：', cur?.name || '');
          if (name && name.trim()) {
            storage.renameClass(cid, name);
            updateRolePill();
            practiceView.refreshScopeOptions();
            renderSyncModal();
          }
        } else if (act === 'dup') {
          const copy = storage.duplicateClass(cid);
          if (copy) {
            restoreActiveContext();
            renderSyncModal();
            showToast(`已複製為「${copy.name}」`, 'ok');
          }
        } else if (act === 'del') {
          const cur = storage.getClasses().find(c => c.id === cid);
          if (window.confirm(`確定要刪除班級「${cur?.name}」的進度紀錄嗎？`)) {
            storage.deleteClass(cid);
            restoreActiveContext();
            renderSyncModal();
            showToast('已刪除該班級。');
          }
        }
      });
    });
  } else {
    const stu = storage.getStudent();
    backupLabel.textContent = formatTimeAgo(stu.lastExportedAt);
    const ms = storage.getStudentMasterySummary();
    const exStages = storage.getAllExamStageRecords();
    const exDone = exStages.filter(r => r.completed).length;
    const exScore = exStages.reduce((s, r) => s + r.score, 0);

    document.getElementById('sync-student-panel-title').textContent = isGuest
      ? '👤 遊客模式紀錄與單人匯出（無證書）'
      : '🎓 個人學習紀錄與單人匯出';
    document.getElementById('btn-export-user-json').textContent = isGuest
      ? '⬇️ 匯出遊客紀錄 (.json)'
      : '⬇️ 匯出本人紀錄 (.json)';

    document.getElementById('student-stats-summary').textContent =
      `練習 ${ms.practicedPhonemes}/44 音素（正確率 ${ms.accuracy}%、錯題 ${ms.wrongWordsCount} 字）｜進階測驗完賽 ${exDone}/6 關（${exScore}/600 分）`;

    const syncedInfo = document.getElementById('student-synced-class-info');
    if (stu.syncedClass) {
      const prog = storage.getProgressSummary(stu.syncedClass);
      syncedInfo.textContent = `📌 已綁定班級「${stu.syncedClass.name}」（已教範圍 ${prog.done + prog.inProgress}/44 音素）${stu.syncedClass.note ? `｜老師提醒：${stu.syncedClass.note}` : ''}`;
    } else {
      syncedInfo.textContent = '尚未匯入老師的班級進度碼（可在下方貼上 CLS1-... 同步本班已教範圍）。';
    }
  }

  renderVaultList('sync-vault-list', document.getElementById('sync-vault-search').value, 'sync-vault-cap');
}

function restoreActiveContext() {
  const prefs = storage.getCurrentPrefs();
  applyPrefsToUi(prefs, false);
  if (storage.isTeacher()) {
    teachingView.loadFromBookmark(storage.getActiveClass().bookmark);
  }
  updateRolePill();
  teachingView.renderAll();
  practiceView.refreshScopeOptions();
  if (practiceView.state.questions.length > 0) {
    practiceView.renderCurrent();
  }
  if (examView) {
    examView.state.screen = 'lobby';
    if (appState.mainMode === 'exam') examView.render();
  }
}

function showGeneratedCode(title, text) {
  document.getElementById('sync-export-title').textContent = title;
  const ta = document.getElementById('textarea-export-code');
  ta.value = text;
  document.getElementById('sync-export-box').classList.remove('hidden');
  ta.focus();
  ta.select();
  renderSyncModal();
}

async function copyTextToClipboard(text, okMsg) {
  try {
    await navigator.clipboard.writeText(text);
    showToast(okMsg, 'ok');
  } catch {
    showToast('已選取文字，請按 Ctrl+C / Cmd+C 複製。', 'warn');
  }
}

function bindGlobalUi() {
  document.getElementById('tab-teaching').addEventListener('click', () => switchMainMode('teaching'));
  document.getElementById('tab-practice').addEventListener('click', () => switchMainMode('practice'));
  document.getElementById('tab-exam').addEventListener('click', () => switchMainMode('exam'));

  document.getElementById('btn-sys-kk').addEventListener('click', () => {
    applyPrefsToUi({ phoneticSystem: 'kk' }, true);
    teachingView.renderAll();
    if (practiceView.state.questions.length > 0) practiceView.renderCurrent();
    if (examView && appState.mainMode === 'exam') examView.render();
    renderAudioModal();
  });

  document.getElementById('btn-sys-ipa').addEventListener('click', () => {
    applyPrefsToUi({ phoneticSystem: 'ipa' }, true);
    teachingView.renderAll();
    if (practiceView.state.questions.length > 0) practiceView.renderCurrent();
    if (examView && appState.mainMode === 'exam') examView.render();
    renderAudioModal();
  });

  document.getElementById('btn-rate').addEventListener('click', () => {
    const nextRate = appState.speechRate === 1.0 ? 0.75 : 1.0;
    applyPrefsToUi({ speechRate: nextRate }, true);
  });

  document.getElementById('btn-audio-status').addEventListener('click', () => {
    renderAudioModal();
    document.getElementById('modal-audio').classList.remove('hidden');
  });

  document.getElementById('btn-rescan-audio').addEventListener('click', async () => {
    await scanAudioStatus();
    showToast('已重新檢測 44 個音素檔狀態。', 'ok');
  });

  document.getElementById('btn-role-sync').addEventListener('click', openSyncModal);
  document.getElementById('btn-logout').addEventListener('click', performLogout);
  document.getElementById('btn-sync-logout').addEventListener('click', performLogout);

  // 關閉一般彈窗（注意：開機登入視窗 #modal-login 不可點背景關閉）
  document.querySelectorAll('[data-close-modal]').forEach(btn => {
    btn.addEventListener('click', () => {
      document.getElementById(btn.dataset.closeModal).classList.add('hidden');
    });
  });
  document.querySelectorAll('.modal-backdrop').forEach(bg => {
    if (bg.id === 'modal-login') return;
    bg.addEventListener('click', (e) => {
      if (e.target === bg) bg.classList.add('hidden');
    });
  });

  // ==================== 開機登入視窗事件 ====================
  document.getElementById('form-student-login').addEventListener('submit', async (e) => {
    e.preventDefault();
    const cls = document.getElementById('login-class').value;
    const seat = document.getElementById('login-seat').value;
    const name = document.getElementById('login-name').value;
    const norm = normalizeIdentity(cls, seat, name);

    if (!norm.valid) {
      showToast('請完整輸入班級、座號與姓名！', 'warn');
      return;
    }

    const existing = storage.findStudent(cls, seat, name);
    if (!existing) {
      const ok = window.confirm(
        `本機紀錄庫尚無「${norm.displayClass} ${norm.seatNo}號 ${norm.studentName}」的紀錄。\n\n確定要建立新紀錄開始嗎？\n（若之前曾登入過或剛匯入 .json 檔案，請按取消並檢查班級、座號、姓名是否輸入一致）`
      );
      if (!ok) return;
    }

    const { created } = storage.loginStudent(cls, seat, name);
    const msg = created
      ? `已建立新紀錄：${norm.displayClass} ${norm.seatNo}號 ${norm.studentName}！`
      : `歡迎回來，${norm.displayClass} ${norm.seatNo}號 ${norm.studentName}！已載入本機紀錄。`;
    await finishLoginTransition(msg);
  });

  document.getElementById('btn-login-guest').addEventListener('click', async () => {
    storage.loginGuest();
    await finishLoginTransition('已進入遊客模式（共用紀錄，無證書功能）。');
  });

  document.getElementById('btn-login-teacher').addEventListener('click', async () => {
    storage.loginTeacher();
    await finishLoginTransition(`已進入老師授課模式（${storage.getActiveClass().name}）。`);
  });

  document.getElementById('btn-toggle-login-vault').addEventListener('click', () => {
    const panel = document.getElementById('login-vault-panel');
    panel.classList.toggle('hidden');
    if (!panel.classList.contains('hidden')) {
      renderVaultList('login-vault-list', document.getElementById('login-vault-search').value, 'login-vault-cap');
    }
  });

  document.getElementById('login-vault-search').addEventListener('input', (e) => {
    renderVaultList('login-vault-list', e.target.value, 'login-vault-cap');
  });

  document.getElementById('input-login-import-json').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const msg = storage.importJsonBackup(text);
      renderVaultList('login-vault-list', document.getElementById('login-vault-search').value, 'login-vault-cap');
      showToast(msg, 'ok');
    } catch (err) {
      showToast(`匯入失敗：${err.message}`, 'warn');
    } finally {
      e.target.value = '';
    }
  });

  // ==================== 老師多班級管理 ====================
  document.getElementById('btn-add-class').addEventListener('click', () => {
    const input = document.getElementById('input-new-class');
    const cls = storage.createClass(input.value);
    input.value = '';
    restoreActiveContext();
    renderSyncModal();
    showToast(`已新增並切換至「${cls.name}」！`, 'ok');
  });

  document.getElementById('input-class-note').addEventListener('input', (e) => {
    if (storage.isTeacher()) {
      storage.updateClassNote(storage.getActiveClass().id, e.target.value);
    }
  });

  // ==================== 匯出換機碼與單人 JSON ====================
  document.getElementById('btn-gen-tch-code').addEventListener('click', async () => {
    const code = await storage.encodeTransferCode('TCH');
    showGeneratedCode('老師全部班級換機碼（TCH1）', code);
    showToast('已產生老師全部班級換機碼！', 'ok');
  });

  document.getElementById('btn-gen-cls-code').addEventListener('click', async () => {
    const cls = storage.getActiveClass();
    const code = await storage.encodeTransferCode('CLS', cls.id);
    showGeneratedCode(`單一班級進度碼：${cls.name}（CLS1）`, code);
    showToast(`已產生「${cls.name}」進度碼！`, 'ok');
  });

  document.getElementById('btn-gen-cls-url').addEventListener('click', async () => {
    const cls = storage.getActiveClass();
    const url = await storage.buildClassShareUrl(cls.id);
    showGeneratedCode(`學生複習連結：${cls.name}`, url);
    await copyTextToClipboard(url, `已複製「${cls.name}」學生複習連結！`);
  });

  document.getElementById('btn-export-user-json').addEventListener('click', () => {
    try {
      const { filename, json } = storage.exportSingleUserJson();
      downloadJsonFile(filename, json);
      renderSyncModal();
      showToast(`已匯出「${filename}」！`, 'ok');
    } catch (err) {
      showToast(err.message, 'warn');
    }
  });

  document.getElementById('btn-export-teacher-json').addEventListener('click', () => {
    const { filename, json } = storage.exportTeacherClassesJson();
    downloadJsonFile(filename, json);
    renderSyncModal();
    showToast(`已下載老師班級備份「${filename}」！`, 'ok');
  });

  document.getElementById('btn-gen-stu-code').addEventListener('click', async () => {
    const code = await storage.encodeTransferCode('STU');
    const ident = storage.getCurrentIdentity();
    showGeneratedCode(`本人換機碼：${ident.badgeText}（STU1）`, code);
    showToast('已產生本人換機碼！', 'ok');
  });

  document.getElementById('btn-clear-student-wrong').addEventListener('click', () => {
    if (window.confirm('確定要清空個人錯題本紀錄嗎？')) {
      storage.clearStudentWrongBank();
      updateRolePill();
      practiceView.refreshScopeOptions();
      renderSyncModal();
      showToast('已清空錯題本。');
    }
  });

  document.getElementById('btn-copy-code').addEventListener('click', async () => {
    const text = document.getElementById('textarea-export-code').value;
    if (text) await copyTextToClipboard(text, '已複製到剪貼簿！');
  });

  // ==================== 匯入換機碼與 .json（學生檔只入庫，不自動開啟） ====================
  document.getElementById('btn-parse-import').addEventListener('click', async () => {
    const raw = document.getElementById('textarea-import-code').value.trim();
    const previewEl = document.getElementById('sync-import-preview');
    const mergeBtn = document.getElementById('btn-apply-merge');
    const overwriteBtn = document.getElementById('btn-apply-overwrite');

    try {
      const decoded = await storage.decodeTransferCode(raw);
      appState.pendingImport = decoded;
      previewEl.textContent = `✅ 校驗通過：${decoded.summary}`;
      previewEl.classList.remove('hidden');
      mergeBtn.classList.remove('hidden');
      overwriteBtn.classList.remove('hidden');
    } catch (err) {
      appState.pendingImport = null;
      previewEl.textContent = `❌ ${err.message}`;
      previewEl.classList.remove('hidden');
      mergeBtn.classList.add('hidden');
      overwriteBtn.classList.add('hidden');
    }
  });

  const applyImport = (mode) => {
    if (!appState.pendingImport) return;
    try {
      const kind = appState.pendingImport.kind;
      const msg = storage.applyTransferImport(appState.pendingImport, mode);
      appState.pendingImport = null;
      document.getElementById('textarea-import-code').value = '';
      document.getElementById('sync-import-preview').classList.add('hidden');
      document.getElementById('btn-apply-merge').classList.add('hidden');
      document.getElementById('btn-apply-overwrite').classList.add('hidden');
      // STU 僅入庫不切換目前登入者，其餘(CLS/TCH)可刷新畫面
      if (kind !== 'STU') restoreActiveContext();
      renderSyncModal();
      showToast(msg, 'ok');
    } catch (err) {
      showToast(err.message, 'warn');
    }
  };

  document.getElementById('btn-apply-merge').addEventListener('click', () => applyImport('merge'));
  document.getElementById('btn-apply-overwrite').addEventListener('click', () => applyImport('overwrite'));

  document.getElementById('input-import-json').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const msg = storage.importJsonBackup(text);
      if (storage.isTeacher()) restoreActiveContext();
      renderSyncModal();
      showToast(msg, 'ok');
    } catch (err) {
      showToast(`匯入失敗：${err.message}`, 'warn');
    } finally {
      e.target.value = '';
    }
  });

  document.getElementById('sync-vault-search').addEventListener('input', (e) => {
    renderVaultList('sync-vault-list', e.target.value, 'sync-vault-cap');
  });
}

async function applyPendingClassUrlCodeIfAny() {
  const code = appState.pendingClassUrlCode;
  if (!code || !storage.hasActiveSession()) return;
  appState.pendingClassUrlCode = null;
  try {
    const decoded = await storage.decodeTransferCode(code);
    if (decoded.kind === 'CLS') {
      const msg = storage.applyTransferImport(decoded, 'merge');
      history.replaceState(null, '', window.location.pathname + window.location.search);
      restoreActiveContext();
      showToast(msg, 'ok');
      document.getElementById('prac-scope').value = 'taught';
      switchMainMode('practice');
      practiceView.startRound();
    }
  } catch (err) {
    showToast(`網址班級進度碼無法解析：${err.message}`, 'warn');
  }
}

// ==================== 應用程式啟動 ====================

async function bootstrap() {
  try {
    const [pRes, wRes] = await Promise.all([
      fetch('./data/phonemes.json'),
      fetch('./data/words.json')
    ]);
    if (!pRes.ok || !wRes.ok) {
      throw new Error('無法載入 data/phonemes.json 或 data/words.json，請確認透過本地靜態伺服器開啟。');
    }

    appState.phonemes = await pRes.json();
    appState.words = await wRes.json();
    appState.phonemeMap = new Map(appState.phonemes.map(p => [p.id, p]));
    appState.wordMap = new Map(appState.words.map(w => [w.id, w]));

    storage = new StorageManager(appState.phonemes);
    appState.pendingClassUrlCode = StorageManager.extractHashClassCode();

    audioEngine = new HybridAudioEngine({
      phonemeBasePath: './audio/phonemes/',
      wordBasePath: './audio/words/',
      onMissingPhoneme: (phonemeId) => {
        showToast(`尚未放入 ${phonemeId}.mp3 音素檔，請使用錄音工具補齊`, 'warn');
      }
    });

    teachingView = new TeachingView({
      phonemes: appState.phonemes,
      phonemeMap: appState.phonemeMap,
      words: appState.words,
      wordMap: appState.wordMap,
      audioEngine,
      storage,
      getSymbol,
      getWordPhonetic,
      onProgressChanged: () => {
        updateRolePill();
        practiceView.refreshScopeOptions();
      }
    });

    practiceView = new PracticeView({
      phonemes: appState.phonemes,
      phonemeMap: appState.phonemeMap,
      words: appState.words,
      wordMap: appState.wordMap,
      audioEngine,
      storage,
      getSymbol,
      getWordPhonetic,
      showToast,
      onStatsUpdated: () => updateRolePill()
    });

    examView = new ExamView({
      phonemes: appState.phonemes,
      phonemeMap: appState.phonemeMap,
      words: appState.words,
      audioEngine,
      storage,
      getSymbol,
      getWordPhonetic,
      showToast
    });

    bindGlobalUi();
    restoreActiveContext();

    if (!storage.hasActiveSession()) {
      openLoginModal();
    } else {
      await applyPendingClassUrlCodeIfAny();
    }

    scanAudioStatus();
  } catch (err) {
    console.error(err);
    showToast(err.message || '初始化失敗', 'warn');
  }
}

window.addEventListener('DOMContentLoaded', bootstrap);
