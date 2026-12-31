/**
 * ExamView — 進階 300 字全挖空認證測驗（6 關 × 50 字）與三區整合學習證書
 *
 * 規則：
 * - 每關固定 50 個不重複單字，6 關共 300 字，循序涵蓋 44 音素。
 * - 每題所有發音音素槽全部挖空（不發音字母自動標記跳過），選項池靜音（測驗模式）。
 * - 支援 Pointer Events 滑鼠／觸控拖曳與點擊配對雙操作，填完後按「送出檢核」。
 * - 計分：每題滿分 2 分（一次全對 2 分／訂正過關 1 分），單關滿分 100 分，總滿分 600 分。
 * - 5 階鼓勵勳章：👑 90+ 金牌大師｜🥇 80-89 銀牌通過｜🥈 60-79 穩步進階｜🌿 40-59 努力成長｜🌱 1-39 勇敢起步（＋🧭 挑戰中）。
 * - 每關皆可獨立手動清除紀錄重來，不影響其他 5 關或教學／練習區歷史累積。
 */

import { drawMagicArch } from './teachingView.js?v=5';

export const EXAM_STAGE_META = [
  { index: 0, title: '第 1 關｜短母音基礎', desc: '短母音 a, e, i, o, u 與基礎 CVC 拼讀' },
  { index: 1, title: '第 2 關｜長母音 Magic e', desc: '長母音 a, e, i, o, u 與不發音 e 變身字' },
  { index: 2, title: '第 3 關｜雙母音與特殊音', desc: 'oo 短音、aw/au、ou/ow、oi/oy 與央母音' },
  { index: 3, title: '第 4 關｜單一子音（上）', desc: '清濁子音配對 p/b、t/d、k/g、f/v、s/z' },
  { index: 4, title: '第 5 關｜單一子音（下）', desc: '鼻音、流音、滑音與雙字母子音拼法' },
  { index: 5, title: '第 6 關｜複合子音與 R 母音', desc: 'sh/zh/ch/th/ng 與 ar/er/or/air/ear 綜合' }
];

const STAGE_SIZE = 50;
const VOWEL_CATEGORIES = new Set(['short_vowel', 'long_vowel', 'r_controlled']);

export function getExamTier(rec) {
  if (!rec || rec.done < rec.total) {
    if (!rec || rec.done === 0) {
      return {
        key: 'idle',
        icon: '⬜',
        label: '尚未挑戰',
        encourage: '準備好就按下開始挑戰，系統會自動存檔進度喔！'
      };
    }
    return {
      key: 'progress',
      icon: '🧭',
      label: `挑戰中 (${rec.done}/${rec.total})`,
      encourage: '已自動存檔進度，隨時可以接續完成 50 題！'
    };
  }
  const s = rec.score;
  if (s >= 90) {
    return {
      key: 'gold',
      icon: '👑',
      label: '金牌大師',
      encourage: '太強了！高度精熟本關音素拼讀，拿下最高榮譽金牌！'
    };
  }
  if (s >= 80) {
    return {
      key: 'silver',
      icon: '🥇',
      label: '銀牌通過',
      encourage: '恭喜達成 80 分進階認證標準！實力相當穩健！'
    };
  }
  if (s >= 60) {
    return {
      key: 'bronze',
      icon: '🥈',
      label: '穩步進階',
      encourage: '已經掌握大部分音素了！複習一下錯音，再考一次就能突破 80 分！'
    };
  }
  if (s >= 40) {
    return {
      key: 'grow',
      icon: '🌿',
      label: '努力成長',
      encourage: '你正在快速累積實力！回到互動練習區加強後，下次一定大躍進！'
    };
  }
  return {
    key: 'sprout',
    icon: '🌱',
    label: '勇敢起步',
    encourage: '完整挑戰完 50 題非常勇敢！多聽教學區逐音拼讀再來挑戰一次吧！'
  };
}

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** 決定性將題庫劃分為 6 關 × 50 字 = 300 個不重複單字 */
function buildSixStages(words, phonemeMap) {
  const used = new Set();
  const takeFrom = (list, count) => {
    const out = [];
    for (const w of list) {
      if (out.length >= count) break;
      if (used.has(w.id)) continue;
      used.add(w.id);
      out.push(w);
    }
    return out;
  };

  // 依群組輪流抽樣（確保第 6 關 6 種複合子音與 5 種 R 控制母音皆均勻出現）
  const interleaveByPrimary = (list) => {
    const buckets = new Map();
    for (const w of list) {
      if (!buckets.has(w.primaryPhoneme)) buckets.set(w.primaryPhoneme, []);
      buckets.get(w.primaryPhoneme).push(w);
    }
    const keys = [...buckets.keys()];
    const res = [];
    let added = true;
    let round = 0;
    while (added) {
      added = false;
      for (const k of keys) {
        const arr = buckets.get(k);
        if (round < arr.length) {
          res.push(arr[round]);
          added = true;
        }
      }
      round++;
    }
    return res;
  };

  const byCat = (cat) => words.filter(w => phonemeMap.get(w.primaryPhoneme)?.category === cat);
  const byPids = (pids) => {
    const set = new Set(pids);
    return words.filter(w => set.has(w.primaryPhoneme));
  };

  // Stage 1: 短母音 (44) + 基礎 3 音素 CVC 子音字 (6)
  const shortWords = byCat('short_vowel');
  const cvcCons = byCat('consonant').filter(w =>
    w.segments.filter(s => s.phonemeId).length === 3 &&
    !w.segments.some(s => s.type === 'silent')
  );
  const s1 = [...takeFrom(shortWords, STAGE_SIZE)];
  if (s1.length < STAGE_SIZE) s1.push(...takeFrom(cvcCons, STAGE_SIZE - s1.length));

  // Stage 2: 長母音核心 5 音 (ei, ii, ai, ou, uu) + 補滿 Magic e 字
  const longCore = byPids(['ei', 'ii', 'ai', 'ou', 'uu']);
  const magicCons = byCat('consonant').filter(w => w.segments.some(s => s.mark === 'split_end'));
  const s2 = [...takeFrom(longCore, STAGE_SIZE)];
  if (s2.length < STAGE_SIZE) s2.push(...takeFrom(magicCons, STAGE_SIZE - s2.length));

  // Stage 3: 雙母音與特殊母音 (oo_short, aw, au, oi, schwa) + 補滿含雙母音/長音之子音字
  const longExt = byPids(['oo_short', 'aw', 'au', 'oi', 'schwa']);
  const consWithExt = byCat('consonant').filter(w =>
    w.segments.some(s => ['oo_short', 'aw', 'au', 'oi', 'schwa', 'ii', 'uu', 'ou'].includes(s.phonemeId))
  );
  const s3 = [...takeFrom(longExt, STAGE_SIZE)];
  if (s3.length < STAGE_SIZE) s3.push(...takeFrom(consWithExt, STAGE_SIZE - s3.length));

  // Stage 4: 單一子音（上：清濁音 p/b/t/d/k/g/f/v/s/z 優先）
  const consUpper = byPids(['p', 'b', 't', 'd', 'k', 'g', 'f', 'v', 's', 'z']);
  const s4 = [...takeFrom(consUpper, STAGE_SIZE)];
  if (s4.length < STAGE_SIZE) s4.push(...takeFrom(byCat('consonant'), STAGE_SIZE - s4.length));

  // Stage 5: 單一子音（下：h/m/n/l/r/w/y/j 與其餘子音）
  const consLower = byPids(['h', 'm', 'n', 'l', 'r', 'w', 'y', 'j']);
  const s5 = [...takeFrom(consLower, STAGE_SIZE)];
  if (s5.length < STAGE_SIZE) s5.push(...takeFrom(byCat('consonant'), STAGE_SIZE - s5.length));

  // Stage 6: 複合子音 (25) + R 控制母音 (25) 均勻涵蓋全部 11 個進階音素
  const digEven = interleaveByPrimary(byCat('digraph'));
  const rctrlEven = interleaveByPrimary(byCat('r_controlled'));
  const s6 = [...takeFrom(digEven, 25), ...takeFrom(rctrlEven, 25)];

  // 最後防呆：若使用者大幅客製 words.json 導致某關不足 50 字，從其餘未使用單字補齊
  const stages = [s1, s2, s3, s4, s5, s6];
  for (const st of stages) {
    if (st.length < STAGE_SIZE) {
      st.push(...takeFrom(words, STAGE_SIZE - st.length));
    }
  }
  return stages;
}

export class ExamView {
  constructor({ phonemes, phonemeMap, words, audioEngine, storage, getSymbol, getWordPhonetic, showToast }) {
    this.phonemes = phonemes;
    this.phonemeMap = phonemeMap;
    this.words = words;
    this.audioEngine = audioEngine;
    this.storage = storage;
    this.getSymbol = getSymbol;
    this.getWordPhonetic = getWordPhonetic;
    this.showToast = showToast;

    this.stageWords = buildSixStages(words, phonemeMap);

    this.state = {
      screen: 'lobby', // 'lobby' | 'active' | 'result'
      stageIdx: 0,
      qIndex: 0,
      question: null,
      selectedOptionId: null
    };

    this._drag = null;
    this._bindEvents();
    this._setupResizeObserver();
  }

  _bindEvents() {
    document.getElementById('btn-exam-open-cert').addEventListener('click', () => this.openCertificateModal());
    document.getElementById('btn-exam-back-lobby').addEventListener('click', () => {
      this.audioEngine.stopAll();
      this.state.screen = 'lobby';
      this.render();
    });

    document.getElementById('btn-exam-play').addEventListener('click', () => this.playPrompt(false));
    document.getElementById('btn-exam-play-slow').addEventListener('click', () => this.playPrompt(true));
    document.getElementById('btn-exam-reset-q').addEventListener('click', () => this.resetCurrentQuestion());
    document.getElementById('btn-exam-return-wrong').addEventListener('click', () => this.returnWrongTiles());
    document.getElementById('btn-exam-check').addEventListener('click', () => this.checkCurrentQuestion());
    document.getElementById('btn-exam-next').addEventListener('click', () => this.nextQuestion());

    document.getElementById('btn-exam-res-cert').addEventListener('click', () => this.openCertificateModal());
    document.getElementById('btn-exam-res-lobby').addEventListener('click', () => {
      this.state.screen = 'lobby';
      this.render();
    });
    document.getElementById('btn-exam-res-clear').addEventListener('click', () => {
      this._confirmResetStage(this.state.stageIdx, true);
    });

    // 證書彈窗互動（僅評語欄可自由修改；班級／座號／姓名嚴格鎖定登入身分）
    document.getElementById('btn-cert-print').addEventListener('click', () => window.print());
    document.getElementById('cert-in-note').addEventListener('input', (e) => {
      this.storage.setTeacherNoteForCert(e.target.value);
      this._syncCertNoteText();
    });

    // Pointer Events 觸控／滑鼠拖曳
    window.addEventListener('pointermove', (e) => this._onPointerMove(e), { passive: false });
    window.addEventListener('pointerup', (e) => this._onPointerUp(e));
    window.addEventListener('pointercancel', () => this._cleanupDrag());
  }

  _setupResizeObserver() {
    const container = document.getElementById('exam-prompt-container');
    if (typeof ResizeObserver !== 'undefined' && container) {
      const ro = new ResizeObserver(() => drawMagicArch(container));
      ro.observe(container);
    }
    window.addEventListener('resize', () => {
      if (this.state.screen === 'active') {
        drawMagicArch(document.getElementById('exam-prompt-container'));
      }
    });
  }

  /** 智慧誘答選項池（測驗模式：母音 3～4 個 ＋ 子音 4～5 個，合計約 8 張，全部隨機混排） */
  _buildOptionPool(correctIds) {
    const isVowel = (pid) => VOWEL_CATEGORIES.has(this.phonemeMap.get(pid)?.category);
    const uniqueCorrect = [...new Set(correctIds)];
    const correctVowels = uniqueCorrect.filter(isVowel);
    const correctCons = uniqueCorrect.filter(pid => !isVowel(pid));

    // 依單字結構計算母音（3～4）與子音（4～5）目標張數，確保兩類皆有充足易混淆誘答
    let vowelTarget;
    let consTarget;
    if (correctVowels.length >= 2) {
      vowelTarget = Math.max(4, correctVowels.length + 1);
      consTarget = Math.max(4, correctCons.length + 1);
    } else if (correctCons.length >= 3) {
      vowelTarget = 3;
      consTarget = Math.max(5, correctCons.length + 1);
    } else {
      vowelTarget = 4;
      consTarget = 4;
    }

    const fillFamily = (seeds, targetCount, wantVowel) => {
      const pool = new Set(seeds);
      const matchFamily = (pid) => this.phonemeMap.has(pid) && (isVowel(pid) === wantVowel);

      // 1. 優先輪流從各正確音素的 confusableIds 抽取同系易混淆誘答
      const confQueues = shuffle(seeds).map(pid =>
        shuffle((this.phonemeMap.get(pid)?.confusableIds || []).filter(matchFamily))
      );
      let progressed = true;
      while (pool.size < targetCount && progressed) {
        progressed = false;
        for (const q of confQueues) {
          while (q.length > 0 && pool.has(q[0])) q.shift();
          if (q.length > 0 && pool.size < targetCount) {
            pool.add(q.shift());
            progressed = true;
          }
        }
      }

      // 2. 若仍不足，從同分類補齊
      if (pool.size < targetCount && seeds.length > 0) {
        const seedCats = new Set(seeds.map(id => this.phonemeMap.get(id)?.category));
        const sameCat = shuffle(
          this.phonemes.filter(p => seedCats.has(p.category) && matchFamily(p.id)).map(p => p.id)
        );
        for (const id of sameCat) {
          if (pool.size >= targetCount) break;
          pool.add(id);
        }
      }

      // 3. 最後從同母音系／子音系補齊
      if (pool.size < targetCount) {
        const allFamily = shuffle(this.phonemes.filter(p => matchFamily(p.id)).map(p => p.id));
        for (const id of allFamily) {
          if (pool.size >= targetCount) break;
          pool.add(id);
        }
      }
      return [...pool];
    };

    const vowels = fillFamily(correctVowels, vowelTarget, true);
    const cons = fillFamily(correctCons, consTarget, false);
    return shuffle([...vowels, ...cons]);
  }

  _createQuestionForWord(wordObj) {
    const activeSegs = wordObj.segments
      .map((seg, idx) => ({ ...seg, idx }))
      .filter(seg => seg.type !== 'silent' && seg.phonemeId);

    const slots = activeSegs.map(seg => ({
      segIdx: seg.idx,
      expected: seg.phonemeId,
      filled: null,
      locked: false,
      status: 'idle'
    }));

    return {
      wordObj,
      options: this._buildOptionPool(slots.map(sl => sl.expected)),
      slots,
      solved: false,
      hadError: false,
      earnedPoints: 0
    };
  }

  render() {
    document.getElementById('exam-lobby').classList.toggle('hidden', this.state.screen !== 'lobby');
    document.getElementById('exam-active').classList.toggle('hidden', this.state.screen !== 'active');
    document.getElementById('exam-result').classList.toggle('hidden', this.state.screen !== 'result');

    if (this.state.screen === 'lobby') this.renderLobby();
    else if (this.state.screen === 'active') this.renderActiveQuestion();
    else if (this.state.screen === 'result') this.renderStageResult();
  }

  renderLobby() {
    const records = this.storage.getAllExamStageRecords();
    const teachSum = this.storage.getTeachingUsageSummary();
    const pracSum = this.storage.getPracticeUsageSummary();

    const completedCount = records.filter(r => r.completed).length;
    const totalScore = records.reduce((sum, r) => sum + r.score, 0);
    const totalDoneQs = records.reduce((sum, r) => sum + r.done, 0);

    const isGuest = this.storage.isGuest();
    const certBtn = document.getElementById('btn-exam-open-cert');
    const guestHint = document.getElementById('exam-guest-cert-hint');
    certBtn.classList.toggle('hidden', isGuest);
    if (guestHint) guestHint.classList.toggle('hidden', !isGuest);

    document.getElementById('exam-lobby-total-score').textContent = `${totalScore} / 600 分`;
    document.getElementById('exam-lobby-stats').textContent =
      `已完成 ${totalDoneQs} / 300 題（完賽 ${completedCount} / 6 關）｜📖 教學探索 ${teachSum.exploredPhonemes}/44 音素｜🎯 互動練習 ${pracSum.questionsSolved} 題`;

    const grid = document.getElementById('exam-stages-grid');
    grid.innerHTML = EXAM_STAGE_META.map((meta, idx) => {
      const rec = records[idx];
      const tier = getExamTier(rec);
      const pct = Math.round((rec.done / rec.total) * 100);
      const actionLabel = rec.completed
        ? '📊 查看本關成績'
        : (rec.done > 0 ? `▶️ 繼續挑戰（第 ${rec.nextIndex + 1} 題）` : '🚀 開始 50 題挑戰');

      return `<div class="exam-stage-card tier-${tier.key}">
        <div class="exam-stage-top">
          <div>
            <div class="exam-stage-title">${meta.title}</div>
            <div class="exam-stage-desc">${meta.desc}</div>
          </div>
          <div class="exam-tier-icon" title="${tier.label}">${tier.icon}</div>
        </div>

        <div class="exam-stage-mid">
          <div class="exam-score-row">
            <span class="exam-score-num">${rec.score}<small> / 100 分</small></span>
            <span class="exam-tier-pill">${tier.label}</span>
          </div>
          <div class="progress-track">
            <div class="progress-fill" style="width:${pct}%"></div>
          </div>
          <div class="exam-sub-stats">
            <span>進度 ${rec.done} / ${rec.total} 題</span>
            <span>一次全對 ${rec.firstTry}｜訂正 ${rec.corrected}</span>
          </div>
        </div>

        <div class="exam-stage-actions">
          <button type="button" class="btn btn-sm btn-primary" data-exam-enter="${idx}">${actionLabel}</button>
          <button type="button" class="btn btn-sm btn-danger-soft" data-exam-clear="${idx}" ${rec.done === 0 ? 'disabled' : ''}>🗑️ 清除本關紀錄</button>
        </div>
      </div>`;
    }).join('');

    grid.querySelectorAll('[data-exam-enter]').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = parseInt(btn.dataset.examEnter, 10);
        this.enterStage(idx);
      });
    });

    grid.querySelectorAll('[data-exam-clear]').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = parseInt(btn.dataset.examClear, 10);
        this._confirmResetStage(idx, false);
      });
    });
  }

  _confirmResetStage(stageIdx, restartImmediately = false) {
    const meta = EXAM_STAGE_META[stageIdx];
    const ok = window.confirm(
      `確定要清除「${meta.title}」的測驗紀錄並重新作答嗎？\n（只會清除本關分數與進度，不影響其他 5 關與教學／練習區紀錄）`
    );
    if (!ok) return;
    this.storage.resetExamStage(stageIdx);
    this.showToast(`已清除「${meta.title}」紀錄，可重新挑戰！`, 'ok');
    if (restartImmediately) {
      this.enterStage(stageIdx);
    } else {
      this.state.screen = 'lobby';
      this.render();
    }
  }

  enterStage(stageIdx) {
    this.audioEngine.stopAll();
    const rec = this.storage.getExamStageRecord(stageIdx);
    this.state.stageIdx = stageIdx;
    if (rec.completed) {
      this.state.screen = 'result';
      this.render();
      return;
    }
    this.state.qIndex = rec.nextIndex;
    this.state.selectedOptionId = null;
    this.state.question = this._createQuestionForWord(this.stageWords[stageIdx][this.state.qIndex]);
    this.state.screen = 'active';
    document.getElementById('exam-feedback-banner').classList.add('hidden');
    this.render();
  }

  renderActiveQuestion() {
    const q = this.state.question;
    if (!q) return;
    const meta = EXAM_STAGE_META[this.state.stageIdx];
    const rec = this.storage.getExamStageRecord(this.state.stageIdx);

    document.getElementById('exam-active-stage-name').textContent = meta.title;
    document.getElementById('exam-progress-text').textContent = `第 ${this.state.qIndex + 1} / ${STAGE_SIZE} 題`;
    document.getElementById('exam-progress-fill').style.width = `${((this.state.qIndex + 1) / STAGE_SIZE) * 100}%`;
    document.getElementById('exam-score-text').textContent = `本關得分：${rec.score} / 100`;

    // 渲染單字字母群與全挖空目標槽
    const container = document.getElementById('exam-prompt-container');
    container.innerHTML = q.wordObj.segments.map((seg, segIdx) => {
      const isSilent = seg.type === 'silent' || !seg.phonemeId;
      const catClass = isSilent ? '' : `cat-${seg.type}`;
      const magicAttr = `${seg.mark === 'split_start' ? 'data-magic-start="true"' : ''} ${seg.mark === 'split_end' ? 'data-magic-end="true"' : ''}`;
      const slotIdx = q.slots.findIndex(sl => sl.segIdx === segIdx);
      const sl = slotIdx !== -1 ? q.slots[slotIdx] : null;

      return `<div class="seg-col ${catClass}">
        <div class="prac-card ${isSilent ? 'silent' : ''}" ${magicAttr}>${seg.text}</div>
        ${isSilent
          ? '<div style="margin-top:26px; font-size:0.74rem; font-weight:800; color:#94a3b8;">不發音</div>'
          : `<div class="slot-arrow">▼</div>${this._renderDropSlotHtml(sl, slotIdx)}`
        }
      </div>`;
    }).join('');

    container.querySelectorAll('.drop-slot').forEach(slotEl => {
      slotEl.addEventListener('click', () => {
        this._handleSlotClick(parseInt(slotEl.dataset.slotIdx, 10));
      });
    });

    this._renderOptionPool(q);

    const hasWrong = q.slots.some(sl => sl.status === 'wrong');
    document.getElementById('btn-exam-return-wrong').disabled = !hasWrong;
    document.getElementById('btn-exam-check').classList.toggle('hidden', q.solved);

    const nextBtn = document.getElementById('btn-exam-next');
    nextBtn.classList.toggle('hidden', !q.solved);
    const updatedRec = this.storage.getExamStageRecord(this.state.stageIdx);
    nextBtn.textContent = updatedRec.completed ? '查看本關成績 🏆' : '下一題 →';

    if (!q.solved && !hasWrong) {
      document.getElementById('exam-feedback-banner').classList.add('hidden');
    }

    requestAnimationFrame(() => drawMagicArch(container));
  }

  _renderDropSlotHtml(sl, slotIdx) {
    let stateClass = '';
    let inner = '<span class="placeholder">放入音標</span>';
    if (sl.status === 'correct') {
      stateClass = 'correct';
      inner = `<span class="sym phonetic-font">${this.getSymbol(sl.filled)}</span><span style="font-size:0.75rem; margin-left:3px;">✓</span>`;
    } else if (sl.status === 'wrong') {
      stateClass = 'wrong animate-shake';
      inner = `<span class="sym phonetic-font">${this.getSymbol(sl.filled)}</span><span style="font-size:0.75rem; margin-left:3px;">✕</span>`;
    } else if (sl.filled) {
      stateClass = 'filled';
      inner = `<span class="sym phonetic-font">${this.getSymbol(sl.filled)}</span>`;
    }
    return `<div class="drop-slot ${stateClass}" data-slot-idx="${slotIdx}">${inner}</div>`;
  }

  _renderOptionPool(q) {
    const poolEl = document.getElementById('exam-option-pool');
    poolEl.innerHTML = q.options.map(pid => {
      const selected = this.state.selectedOptionId === pid;
      return `<button type="button" class="option-tile phonetic-font ${selected ? 'selected' : ''}" data-pid="${pid}">
        ${this.getSymbol(pid)}
      </button>`;
    }).join('');

    poolEl.querySelectorAll('.option-tile').forEach(btn => {
      btn.addEventListener('pointerdown', (e) => this._onOptionPointerDown(e, btn, btn.dataset.pid));
    });
  }

  // ==================== Pointer Events 拖拉＋點擊（靜音測驗） ====================

  _onOptionPointerDown(e, btnEl, phonemeId) {
    if (this.state.screen !== 'active') return;
    const q = this.state.question;
    if (!q || q.solved) return;
    if (e.button !== undefined && e.button !== 0) return;

    e.preventDefault();
    this._drag = {
      pointerId: e.pointerId,
      phonemeId,
      sourceEl: btnEl,
      startX: e.clientX,
      startY: e.clientY,
      dragging: false,
      ghostEl: null,
      hoveredSlot: null
    };
  }

  _onPointerMove(e) {
    if (!this._drag || e.pointerId !== this._drag.pointerId) return;
    const dx = e.clientX - this._drag.startX;
    const dy = e.clientY - this._drag.startY;

    if (!this._drag.dragging && Math.hypot(dx, dy) > 6) {
      this._drag.dragging = true;
      this._drag.sourceEl.classList.add('dragging-source');
      const ghost = document.createElement('div');
      ghost.className = 'drag-ghost phonetic-font';
      ghost.textContent = this.getSymbol(this._drag.phonemeId);
      document.body.appendChild(ghost);
      this._drag.ghostEl = ghost;
    }

    if (this._drag.dragging) {
      e.preventDefault();
      this._drag.ghostEl.style.left = `${e.clientX}px`;
      this._drag.ghostEl.style.top = `${e.clientY}px`;

      const slotEl = this._findDropSlotAt(e.clientX, e.clientY);
      if (this._drag.hoveredSlot && this._drag.hoveredSlot !== slotEl) {
        this._drag.hoveredSlot.classList.remove('drop-over');
      }
      if (slotEl) slotEl.classList.add('drop-over');
      this._drag.hoveredSlot = slotEl;
    }
  }

  _onPointerUp(e) {
    if (!this._drag || e.pointerId !== this._drag.pointerId) return;
    const { dragging, phonemeId, hoveredSlot } = this._drag;
    this._cleanupDrag();

    if (dragging) {
      if (hoveredSlot) {
        this._placePhonemeInSlot(parseInt(hoveredSlot.dataset.slotIdx, 10), phonemeId);
      }
    } else {
      this._handleOptionTap(phonemeId);
    }
  }

  _findDropSlotAt(x, y) {
    const slots = document.querySelectorAll('#exam-prompt-container .drop-slot');
    for (const el of slots) {
      if (el.classList.contains('correct')) continue;
      const r = el.getBoundingClientRect();
      if (x >= r.left - 8 && x <= r.right + 8 && y >= r.top - 8 && y <= r.bottom + 8) {
        return el;
      }
    }
    return null;
  }

  _cleanupDrag() {
    if (!this._drag) return;
    if (this._drag.sourceEl) this._drag.sourceEl.classList.remove('dragging-source');
    if (this._drag.ghostEl) this._drag.ghostEl.remove();
    if (this._drag.hoveredSlot) this._drag.hoveredSlot.classList.remove('drop-over');
    this._drag = null;
  }

  _handleOptionTap(phonemeId) {
    const q = this.state.question;
    if (!q || q.solved) return;
    const editable = q.slots.map((sl, i) => ({ sl, i })).filter(x => !x.sl.locked);
    const emptyEditable = editable.filter(x => !x.sl.filled);

    if (editable.length === 1) {
      this._placePhonemeInSlot(editable[0].i, phonemeId);
      this.state.selectedOptionId = null;
      return;
    }
    if (emptyEditable.length === 1 && this.state.selectedOptionId === phonemeId) {
      this._placePhonemeInSlot(emptyEditable[0].i, phonemeId);
      this.state.selectedOptionId = null;
      return;
    }

    this.state.selectedOptionId = this.state.selectedOptionId === phonemeId ? null : phonemeId;
    this._renderOptionPool(q);
  }

  _handleSlotClick(slotIdx) {
    const q = this.state.question;
    if (!q || q.solved) return;
    const sl = q.slots[slotIdx];
    if (!sl || sl.locked) return;

    if (this.state.selectedOptionId) {
      this._placePhonemeInSlot(slotIdx, this.state.selectedOptionId);
      this.state.selectedOptionId = null;
    } else if (sl.filled) {
      sl.filled = null;
      sl.status = 'idle';
      this.renderActiveQuestion();
    }
  }

  _placePhonemeInSlot(slotIdx, phonemeId) {
    const q = this.state.question;
    if (!q || q.solved) return;
    const sl = q.slots[slotIdx];
    if (!sl || sl.locked) return;
    sl.filled = phonemeId;
    sl.status = 'idle';
    this.audioEngine.playSfx('tap');
    this.renderActiveQuestion();
  }

  playPrompt(slow = false) {
    const q = this.state.question;
    if (!q) return;
    this.audioEngine.playWord(q.wordObj, slow ? 0.68 : this.audioEngine.rate);
  }

  resetCurrentQuestion() {
    const q = this.state.question;
    if (!q || q.solved) return;
    q.slots.forEach(sl => {
      if (!sl.locked) {
        sl.filled = null;
        sl.status = 'idle';
      }
    });
    this.state.selectedOptionId = null;
    document.getElementById('exam-feedback-banner').classList.add('hidden');
    this.renderActiveQuestion();
  }

  returnWrongTiles() {
    const q = this.state.question;
    if (!q) return;
    q.slots.forEach(sl => {
      if (sl.status === 'wrong') {
        sl.filled = null;
        sl.status = 'idle';
      }
    });
    document.getElementById('exam-feedback-banner').classList.add('hidden');
    this.renderActiveQuestion();
  }

  checkCurrentQuestion() {
    const q = this.state.question;
    if (!q || q.solved) return;

    const banner = document.getElementById('exam-feedback-banner');
    const fbText = document.getElementById('exam-feedback-text');
    const fbActions = document.getElementById('exam-feedback-actions');

    if (q.slots.some(sl => !sl.filled)) {
      banner.className = 'feedback-banner warn';
      fbText.textContent = '⚠️ 請先填滿所有音標空格，再按送出檢核！';
      fbActions.innerHTML = '';
      this.audioEngine.playSfx('wrong');
      return;
    }

    let allCorrect = true;
    q.slots.forEach(sl => {
      if (sl.filled === sl.expected) {
        sl.status = 'correct';
        sl.locked = true;
      } else {
        sl.status = 'wrong';
        allCorrect = false;
      }
    });

    if (allCorrect) {
      q.solved = true;
      q.earnedPoints = q.hadError ? 1 : 2;
      this.storage.recordExamAnswer(this.state.stageIdx, this.state.qIndex, q.earnedPoints);
      this.audioEngine.playSfx('correct');

      const wordInfo = `${q.wordObj.word} ${this.getWordPhonetic(q.wordObj)}（${q.wordObj.zh}）`;
      banner.className = 'feedback-banner ok';
      fbText.textContent = q.earnedPoints === 2
        ? `🎉 一次全對！獲得 2 分｜${wordInfo}`
        : `✅ 訂正過關！獲得 1 分｜${wordInfo}`;
      fbActions.innerHTML = `<button id="btn-exam-demo" type="button" class="btn btn-sm btn-success">🔊 逐音拼讀示範</button>`;
      document.getElementById('btn-exam-demo').addEventListener('click', () => {
        this.audioEngine.playBlending(q.wordObj);
      });
      this.renderActiveQuestion();
      setTimeout(() => this.audioEngine.playBlending(q.wordObj), 320);
    } else {
      q.hadError = true;
      this.audioEngine.playSfx('wrong');
      banner.className = 'feedback-banner err';
      fbText.textContent = '💡 紅色格子不太正確，正確格已鎖定！按「一鍵退回錯卡」訂正過關可得 1 分。';
      fbActions.innerHTML = '';
      this.renderActiveQuestion();
    }
  }

  nextQuestion() {
    this.audioEngine.stopAll();
    const rec = this.storage.getExamStageRecord(this.state.stageIdx);
    if (rec.completed) {
      this.state.screen = 'result';
      this.render();
      return;
    }
    this.state.qIndex = rec.nextIndex;
    this.state.selectedOptionId = null;
    this.state.question = this._createQuestionForWord(this.stageWords[this.state.stageIdx][this.state.qIndex]);
    document.getElementById('exam-feedback-banner').classList.add('hidden');
    this.renderActiveQuestion();
  }

  renderStageResult() {
    const meta = EXAM_STAGE_META[this.state.stageIdx];
    const rec = this.storage.getExamStageRecord(this.state.stageIdx);
    const tier = getExamTier(rec);

    document.getElementById('exam-res-icon').textContent = tier.icon;
    document.getElementById('exam-res-title').textContent = `${meta.title}｜${tier.label}`;
    document.getElementById('exam-res-score').textContent = `${rec.score} / 100 分`;
    document.getElementById('exam-res-breakdown').textContent =
      `一次全對 ${rec.firstTry} 題（×2 分）＋ 訂正過關 ${rec.corrected} 題（×1 分）`;
    document.getElementById('exam-res-encourage').textContent = tier.encourage;
    document.getElementById('btn-exam-res-cert').classList.toggle('hidden', this.storage.isGuest());
  }

  // ==================== 三區整合學習與認證證書彈窗 ====================

  _buildAutoNote(records, teachSum, pracSum) {
    const completed = records.filter(r => r.completed);
    const allDone = completed.length === 6;
    if (allDone && completed.every(r => r.score >= 90)) {
      return '300 字全挖空 6 大關卡全部突破 90 分，拼讀實力滿點！榮獲金牌拼讀大師！';
    }
    if (allDone && completed.every(r => r.score >= 80)) {
      return '恭喜完成全部 6 關並皆達 80 分以上認證標準，自然發音基礎非常紮實！';
    }
    if (completed.length > 0) {
      return `已完成 ${completed.length} 個進階測驗關卡，每一份練習都看見你的進步，繼續加油！`;
    }
    if (teachSum.exploredPhonemes > 0 || pracSum.questionsSolved > 0) {
      return '穩步累積教學探索與互動練習中，準備好就可以挑戰 300 字進階測驗喔！';
    }
    return '持續練習，每天進步一點點！';
  }

  openCertificateModal() {
    if (this.storage.isGuest()) {
      this.showToast('遊客模式不提供學習證書，請點右上「換人」以班級、座號、姓名登入！', 'warn');
      return;
    }
    const records = this.storage.getAllExamStageRecords();
    const teachSum = this.storage.getTeachingUsageSummary();
    const pracSum = this.storage.getPracticeUsageSummary();
    const savedNote = this.storage.getTeacherNoteForCert();

    document.getElementById('cert-in-note').value = savedNote || this._buildAutoNote(records, teachSum, pracSum);

    this.renderCertificate();
    document.getElementById('modal-cert').classList.remove('hidden');
  }

  _syncCertNoteText() {
    const note = document.getElementById('cert-in-note').value.trim() || '持續練習，每天進步一點點！';
    document.getElementById('cert-out-note').textContent = note;
  }

  renderCertificate() {
    const ident = this.storage.getCurrentIdentity();
    const records = this.storage.getAllExamStageRecords();
    const teachSum = this.storage.getTeachingUsageSummary();
    const pracSum = this.storage.getPracticeUsageSummary();

    // 證書身分嚴格綁定登入帳號，不可中途修改
    document.getElementById('cert-locked-identity-text').textContent = ident.badgeText;
    document.getElementById('cert-out-name').textContent = ident.studentName;
    document.getElementById('cert-out-class').textContent = ident.displayClass;
    const seatEl = document.getElementById('cert-out-seat');
    if (ident.seatNo) {
      seatEl.textContent = `${ident.seatNo} 號`;
      seatEl.classList.remove('hidden');
    } else {
      seatEl.classList.add('hidden');
    }
    this._syncCertNoteText();
    document.getElementById('cert-out-date').textContent = new Date().toLocaleDateString('zh-TW');

    // 教學區
    const tPct = Math.round((teachSum.exploredPhonemes / teachSum.totalPhonemes) * 100);
    document.getElementById('cert-teach-pill').textContent =
      teachSum.exploredPhonemes === 0 ? '尚未探索' : (teachSum.exploredPhonemes >= 44 ? '全部探索完成' : '部分完成');
    document.getElementById('cert-teach-phonemes').textContent = `${teachSum.exploredPhonemes} / ${teachSum.totalPhonemes} 音素（${tPct}%）`;
    document.getElementById('cert-teach-bar').style.width = `${tPct}%`;
    document.getElementById('cert-teach-words').textContent = String(teachSum.heardWordsCount);
    document.getElementById('cert-teach-blends').textContent = String(teachSum.blendCount);

    // 互動練習區
    document.getElementById('cert-prac-pill').textContent =
      pracSum.questionsSolved === 0 ? '尚未練習' : (pracSum.questionsSolved >= 100 ? '高度投入' : '部分完成');
    document.getElementById('cert-prac-acc').textContent = `${pracSum.accuracy}%`;
    document.getElementById('cert-prac-bar').style.width = `${pracSum.accuracy}%`;
    document.getElementById('cert-prac-rounds').textContent = String(pracSum.roundsCompleted);
    document.getElementById('cert-prac-qs').textContent = String(pracSum.questionsSolved);

    // 測驗區 6 關
    const completed = records.filter(r => r.completed);
    const totalScore = records.reduce((s, r) => s + r.score, 0);
    const allDone = completed.length === 6;
    const all80 = allDone && completed.every(r => r.score >= 80);
    const all90 = allDone && completed.every(r => r.score >= 90);

    document.getElementById('cert-exam-total').textContent = `${totalScore} / 600 分（完賽 ${completed.length}/6 關）`;

    const paper = document.getElementById('cert-paper');
    const title = document.getElementById('cert-main-title');
    const sub = document.getElementById('cert-subtitle');
    const sealIcon = document.getElementById('cert-seal-icon');
    const sealLabel = document.getElementById('cert-seal-label');

    paper.classList.remove('cert-theme-gold', 'cert-theme-silver', 'cert-theme-effort');
    if (all90) {
      paper.classList.add('cert-theme-gold');
      title.textContent = '金牌拼讀大師認證證書';
      sub.textContent = '完成 300 字全挖空 6 大關卡，且每關皆達 90 分以上之最高榮譽';
      sealIcon.textContent = '👑';
      sealLabel.textContent = '金牌大師';
    } else if (all80) {
      paper.classList.add('cert-theme-silver');
      title.textContent = '自然發音進階認證證書';
      sub.textContent = '完成 300 字全挖空 6 大關卡，且每關皆達 80 分以上通過標準';
      sealIcon.textContent = '🏆';
      sealLabel.textContent = '認證通過';
    } else {
      paper.classList.add('cert-theme-effort');
      title.textContent = '努力學習歷程證書';
      sub.textContent = '肯定每一份投入與進步，完整記錄教學探索、互動練習與測驗足跡';
      sealIcon.textContent = '🌟';
      sealLabel.textContent = '努力學習';
    }

    document.getElementById('cert-stages-grid').innerHTML = EXAM_STAGE_META.map((meta, idx) => {
      const rec = records[idx];
      const tier = getExamTier(rec);
      const scoreHtml = rec.completed
        ? `<strong>${rec.score}</strong><span> / 100</span>`
        : `<strong>${rec.done} / 50 題</strong>`;
      const detail = rec.completed
        ? `一次全對 ${rec.firstTry}/50 題`
        : (rec.done > 0 ? `目前累計 ${rec.score} 分` : '尚未開始作答');

      return `<div class="cert-stage-box tier-${tier.key}">
        <div class="cert-stage-head">
          <span>${meta.title}</span>
          <span class="cert-stage-icon">${tier.icon}</span>
        </div>
        <div class="cert-stage-score-line">
          <div class="cert-stage-score">${scoreHtml}</div>
          <span class="cert-stage-pill">${tier.label}</span>
        </div>
        <div class="cert-stage-detail">${detail}</div>
      </div>`;
    }).join('');
  }
}
