/**
 * PracticeView — 互動練習區
 * 支援 3 種題型、本班已教音素／個人錯題本／6 組易混淆專區、
 * Pointer Events 滑鼠與觸控拖曳＋點擊配對雙操作、智慧誘答池與錯題重練。
 */

import { drawMagicArch } from './teachingView.js?v=2';

const VOWEL_CATEGORIES = new Set(['short_vowel', 'long_vowel', 'r_controlled']);

const CONFUSABLE_SCOPES = {
  conf_ae_eh: ['ae', 'eh'],
  conf_ih_ii: ['ih', 'ii'],
  conf_p_b: ['p', 'b'],
  conf_t_d: ['t', 'd'],
  conf_th_s: ['th_voiceless', 's'],
  conf_r_l: ['r', 'l']
};

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export class PracticeView {
  constructor({ phonemes, phonemeMap, words, wordMap, audioEngine, storage, getSymbol, getWordPhonetic, showToast, onStatsUpdated }) {
    this.phonemes = phonemes;
    this.phonemeMap = phonemeMap;
    this.words = words;
    this.wordMap = wordMap;
    this.audioEngine = audioEngine;
    this.storage = storage;
    this.getSymbol = getSymbol;
    this.getWordPhonetic = getWordPhonetic;
    this.showToast = showToast;
    this.onStatsUpdated = onStatsUpdated;

    this.state = {
      type: 'partial',
      scope: 'all',
      count: 10,
      assistMode: 'practice',
      questions: [],
      currentIndex: 0,
      score: 0,
      selectedOptionId: null,
      wrongRecords: [],
      roundFinished: false
    };

    this._drag = null;
    this._bindEvents();
    this._setupResizeObserver();
  }

  _bindEvents() {
    document.getElementById('btn-prac-start').addEventListener('click', () => this.startRound());
    document.getElementById('prac-assist').addEventListener('change', () => this._updateAssistUi());

    document.getElementById('btn-prac-play').addEventListener('click', () => this.playPrompt(false));
    document.getElementById('btn-prac-play-slow').addEventListener('click', () => this.playPrompt(true));

    document.getElementById('btn-prac-reset').addEventListener('click', () => this.resetCurrentQuestion());
    document.getElementById('btn-prac-return-wrong').addEventListener('click', () => this.returnWrongTiles());
    document.getElementById('btn-prac-check').addEventListener('click', () => this.checkCurrentQuestion());
    document.getElementById('btn-prac-next').addEventListener('click', () => this.nextQuestion());

    document.getElementById('btn-retry-wrong').addEventListener('click', () => {
      if (this.state.wrongRecords.length > 0) {
        this.startRound(this.state.wrongRecords);
      }
    });
    document.getElementById('btn-new-round').addEventListener('click', () => this.startRound());

    // 全域 Pointer Events 用於觸控／滑鼠流暢拖曳
    window.addEventListener('pointermove', (e) => this._onPointerMove(e), { passive: false });
    window.addEventListener('pointerup', (e) => this._onPointerUp(e));
    window.addEventListener('pointercancel', () => this._cleanupDrag());
  }

  _setupResizeObserver() {
    const container = document.getElementById('prac-prompt-container');
    if (typeof ResizeObserver !== 'undefined' && container) {
      const ro = new ResizeObserver(() => drawMagicArch(container));
      ro.observe(container);
    }
    window.addEventListener('resize', () => {
      if (!this.state.roundFinished) {
        drawMagicArch(document.getElementById('prac-prompt-container'));
      }
    });
  }

  refreshScopeOptions() {
    const scopeEl = document.getElementById('prac-scope');
    const taughtOpt = scopeEl.querySelector('option[value="taught"]');
    const wrongOpt = scopeEl.querySelector('option[value="wrong_bank"]');

    const taughtIds = this.storage.getTaughtPhonemeIds();
    const label = this.storage.getActiveScopeLabel();
    if (taughtOpt) {
      taughtOpt.textContent = label
        ? `📌 本班已教音素：${label} (${taughtIds.length}/44)`
        : `📌 本班已教音素（尚未匯入班級碼）`;
    }

    if (wrongOpt) {
      if (this.storage.getRole() === 'student') {
        const stu = this.storage.getStudent();
        const cnt = (stu.wrongWordIds || []).length;
        wrongOpt.textContent = `🔁 個人錯題本專攻 (${cnt} 字)`;
      } else {
        const weakCnt = Object.keys(this.storage.getActiveClass().weakPhonemes || {}).length;
        wrongOpt.textContent = `🔁 本班弱點音素專攻 (${weakCnt} 音素)`;
      }
    }
  }

  _updateAssistUi() {
    this.state.assistMode = document.getElementById('prac-assist').value;
    const hint = document.getElementById('prac-assist-hint');
    if (this.state.assistMode === 'practice') {
      hint.textContent = '🎧 練習模式：點擊音標可聽單音';
      hint.style.color = 'var(--primary)';
    } else {
      hint.textContent = '📝 測驗模式：音標選項已靜音，請聽題目發音作答';
      hint.style.color = 'var(--warn)';
    }
  }

  _getScopedPhonemeIds(scope) {
    if (scope === 'all') return this.phonemes.map(p => p.id);
    if (CONFUSABLE_SCOPES[scope]) return [...CONFUSABLE_SCOPES[scope]];
    if (scope === 'taught') {
      return this.storage.getTaughtPhonemeIds();
    }
    if (scope === 'wrong_bank') {
      if (this.storage.getRole() === 'student') {
        return [...(this.storage.getStudent().wrongPhonemeIds || [])];
      }
      return Object.keys(this.storage.getActiveClass().weakPhonemes || {});
    }
    return this.phonemes.filter(p => p.category === scope).map(p => p.id);
  }

  /** 智慧誘答選項池（局部/字母群維持 4～6 張；完整拆解 full 採 2～3 母音＋3～4 子音 ≈ 6～7 張） */
  _buildOptionPool(correctIds, scope, qType = 'partial') {
    const uniqueCorrect = [...new Set(correctIds)];

    if (qType === 'full') {
      const isVowel = (pid) => VOWEL_CATEGORIES.has(this.phonemeMap.get(pid)?.category);
      const correctVowels = uniqueCorrect.filter(isVowel);
      const correctCons = uniqueCorrect.filter(pid => !isVowel(pid));

      // 熱身階梯配比：2～3 母音 ＋ 3～4 子音（合計約 6～7 張，長字自動留足誘答）
      let vowelTarget;
      let consTarget;
      if (correctVowels.length >= 2) {
        vowelTarget = Math.max(3, correctVowels.length + 1);
        consTarget = Math.max(4, correctCons.length + 1);
      } else if (correctCons.length >= 3) {
        vowelTarget = 2;
        consTarget = Math.max(4, correctCons.length + 1);
      } else {
        vowelTarget = 3;
        consTarget = 3;
      }

      const scopeExtras = CONFUSABLE_SCOPES[scope] || [];
      const fillFamily = (seeds, targetCount, wantVowel) => {
        const pool = new Set(seeds);
        const matchFamily = (pid) => this.phonemeMap.has(pid) && (isVowel(pid) === wantVowel);

        for (const cid of scopeExtras) {
          if (pool.size >= targetCount) break;
          if (matchFamily(cid)) pool.add(cid);
        }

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

    const pool = new Set(uniqueCorrect);
    const targetSize = Math.max(uniqueCorrect.length, Math.min(6, Math.max(4, uniqueCorrect.length + 3)));

    // 若屬易混淆專區，優先納入該專區對照音素
    if (CONFUSABLE_SCOPES[scope]) {
      for (const cid of CONFUSABLE_SCOPES[scope]) {
        if (pool.size < targetSize) pool.add(cid);
      }
    }

    // 從各正確音素的 confusableIds 抽取誘答
    for (const pid of uniqueCorrect) {
      const conf = this.phonemeMap.get(pid)?.confusableIds || [];
      for (const cid of shuffle(conf)) {
        if (pool.size >= targetSize) break;
        if (this.phonemeMap.has(cid)) pool.add(cid);
      }
    }

    // 若不足 4 張，從同分類補齊
    if (pool.size < Math.min(4, targetSize)) {
      const firstCat = this.phonemeMap.get(uniqueCorrect[0])?.category;
      const sameCat = shuffle(this.phonemes.filter(p => p.category === firstCat).map(p => p.id));
      for (const id of sameCat) {
        if (pool.size >= targetSize) break;
        pool.add(id);
      }
    }

    // 最後備援
    if (pool.size < targetSize) {
      for (const p of shuffle(this.phonemes)) {
        if (pool.size >= targetSize) break;
        pool.add(p.id);
      }
    }

    return shuffle([...pool]);
  }

  startRound(customQuestions = null) {
    this.audioEngine.stopAll();
    this.refreshScopeOptions();
    this.state.type = document.getElementById('prac-type').value;
    this.state.scope = document.getElementById('prac-scope').value;
    this.state.count = parseInt(document.getElementById('prac-count').value, 10) || 10;
    this._updateAssistUi();

    let questions = [];

    if (customQuestions && customQuestions.length > 0) {
      questions = customQuestions.map(q => ({
        ...q,
        slots: q.slots.map(sl => ({
          ...sl,
          filled: sl.prefilled ? sl.expected : null,
          locked: !!sl.prefilled,
          status: 'idle'
        })),
        solved: false,
        hadError: false
      }));
    } else {
      let scopedIds = this._getScopedPhonemeIds(this.state.scope);

      // 處理「本班已教音素」或「錯題本」為空時的友善引導
      if (this.state.scope === 'taught' && scopedIds.length === 0) {
        this.showToast('尚未標記任何已教音素！請先在教學區標記音素進度（或匯入班級碼），以下暫改以全部分類出題。', 'warn');
        scopedIds = this.phonemes.map(p => p.id);
      } else if (this.state.scope === 'wrong_bank') {
        const stuWrongs = this.storage.getRole() === 'student'
          ? (this.storage.getStudent().wrongWordIds || [])
          : [];
        if (scopedIds.length === 0 && stuWrongs.length === 0) {
          this.showToast('目前尚無累積錯題紀錄，以下暫改以全部分類出題！', 'warn');
          scopedIds = this.phonemes.map(p => p.id);
        }
      }

      const type = this.state.type;

      if (type === 'grapheme') {
        // 為每個音素展開常見拼法組，避免範圍僅 2 音素時題數不足
        const pairs = [];
        for (const pid of scopedIds) {
          const p = this.phonemeMap.get(pid);
          if (!p) continue;
          for (const sp of p.spellings) {
            pairs.push({ pid, grapheme: sp });
          }
        }
        const pool = [];
        while (pool.length < this.state.count && pairs.length > 0) {
          pool.push(...shuffle(pairs));
        }
        questions = pool.slice(0, this.state.count).map(({ pid, grapheme }) => ({
          qType: 'grapheme',
          targetPhoneme: pid,
          grapheme,
          options: this._buildOptionPool([pid], this.state.scope, 'grapheme'),
          slots: [{ segIdx: 0, expected: pid, filled: null, locked: false, prefilled: false, status: 'idle' }],
          solved: false,
          hadError: false
        }));
      } else {
        let candidateWords = [];
        if (this.state.scope === 'wrong_bank' && this.storage.getRole() === 'student') {
          const wrongWids = new Set(this.storage.getStudent().wrongWordIds || []);
          candidateWords = this.words.filter(w => wrongWids.has(w.id));
        }
        if (candidateWords.length === 0) {
          // 優先挑 primaryPhoneme 在範圍內的單字，若不足再補任何 segment 含範圍音素的單字
          const primaryWords = this.words.filter(w => scopedIds.includes(w.primaryPhoneme));
          const secondaryWords = this.words.filter(w =>
            !scopedIds.includes(w.primaryPhoneme) &&
            w.segments.some(seg => seg.phonemeId && scopedIds.includes(seg.phonemeId))
          );
          candidateWords = [...shuffle(primaryWords), ...shuffle(secondaryWords)];
        } else {
          candidateWords = shuffle(candidateWords);
        }

        const pickedWords = candidateWords.slice(0, this.state.count);
        questions = pickedWords.map(w => {
          const activeSegs = w.segments
            .map((seg, idx) => ({ ...seg, idx }))
            .filter(seg => seg.type !== 'silent' && seg.phonemeId);

          let targetIndices = [];
          if (type === 'partial') {
            const primarySeg = activeSegs.find(seg => seg.phonemeId === w.primaryPhoneme && scopedIds.includes(seg.phonemeId));
            const inScope = activeSegs.filter(seg => scopedIds.includes(seg.phonemeId));
            const chosen = primarySeg || inScope[Math.floor(Math.random() * inScope.length)] || activeSegs[0];
            targetIndices = [chosen.idx];
          } else {
            targetIndices = activeSegs.map(seg => seg.idx);
          }

          const slots = activeSegs.map(seg => {
            const isTarget = targetIndices.includes(seg.idx);
            return {
              segIdx: seg.idx,
              expected: seg.phonemeId,
              filled: isTarget ? null : seg.phonemeId,
              locked: !isTarget,
              prefilled: !isTarget,
              status: 'idle'
            };
          });

          const correctIds = slots.filter(sl => !sl.prefilled).map(sl => sl.expected);
          return {
            qType: type,
            wordObj: w,
            options: this._buildOptionPool(correctIds, this.state.scope, type),
            slots,
            solved: false,
            hadError: false
          };
        });
      }
    }

    this.state.questions = questions;
    this.state.currentIndex = 0;
    this.state.score = 0;
    this.state.selectedOptionId = null;
    this.state.wrongRecords = [];
    this.state.roundFinished = false;

    document.getElementById('prac-active-area').classList.remove('hidden');
    document.getElementById('prac-summary-area').classList.add('hidden');
    document.getElementById('prac-feedback-banner').classList.add('hidden');
    this.renderCurrent();
  }

  renderCurrent() {
    if (this.state.roundFinished) {
      this.renderSummary();
      return;
    }
    const q = this.state.questions[this.state.currentIndex];
    if (!q) return;

    const total = this.state.questions.length;
    document.getElementById('prac-progress-text').textContent = `第 ${this.state.currentIndex + 1} / ${total} 題`;
    document.getElementById('prac-progress-fill').style.width = `${((this.state.currentIndex + 1) / total) * 100}%`;
    document.getElementById('prac-score-text').textContent = `一次答對：${this.state.score}`;

    const badgeMap = {
      grapheme: '🔤 字母（群）配對音標',
      partial: '🎯 單字局部挖空',
      full: '🧩 完整單字音素拆解'
    };
    const instMap = {
      grapheme: '請聽發音，將下方正確的音標拖拉（或點擊）填入空格中。',
      partial: '請觀察單字並聆聽發音，將空格處缺少的目標音標填入。',
      full: '請依序將單字每個發音音素的音標填入空格（不發音字母已自動跳過）。'
    };
    document.getElementById('prac-q-badge').textContent = badgeMap[q.qType];
    document.getElementById('prac-q-instruction').textContent = instMap[q.qType];

    // 渲染題目與目標槽
    const container = document.getElementById('prac-prompt-container');
    if (q.qType === 'grapheme') {
      const p = this.phonemeMap.get(q.targetPhoneme);
      const sl = q.slots[0];
      container.innerHTML = `<div class="seg-col cat-${p.category}">
        <div id="prac-grapheme-card" class="prac-card clickable">${q.grapheme}</div>
        <div class="slot-arrow">▼</div>
        ${this._renderDropSlotHtml(sl, 0)}
      </div>`;
      document.getElementById('prac-grapheme-card').addEventListener('click', () => this.playPrompt(false));
    } else {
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
    }

    container.querySelectorAll('.drop-slot').forEach(slotEl => {
      slotEl.addEventListener('click', () => {
        this._handleSlotClick(parseInt(slotEl.dataset.slotIdx, 10));
      });
    });

    this._renderOptionPool(q);

    // 按鈕狀態
    const hasWrong = q.slots.some(sl => sl.status === 'wrong');
    document.getElementById('btn-prac-return-wrong').disabled = !hasWrong;
    document.getElementById('btn-prac-check').classList.toggle('hidden', q.solved);

    const nextBtn = document.getElementById('btn-prac-next');
    nextBtn.classList.toggle('hidden', !q.solved);
    nextBtn.textContent = this.state.currentIndex === total - 1 ? '查看結算 🏆' : '下一題 →';

    if (!q.solved && !hasWrong) {
      document.getElementById('prac-feedback-banner').classList.add('hidden');
    }

    requestAnimationFrame(() => drawMagicArch(container));
  }

  _renderDropSlotHtml(sl, slotIdx) {
    let stateClass = '';
    let inner = '<span class="placeholder">放入音標</span>';

    if (sl.prefilled) {
      stateClass = 'prefilled';
      inner = `<span class="sym phonetic-font">${this.getSymbol(sl.filled)}</span>`;
    } else if (sl.status === 'correct') {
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
    const poolEl = document.getElementById('prac-option-pool');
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

  // ==================== Pointer Events 觸控／滑鼠拖曳與點擊雙模式 ====================

  _onOptionPointerDown(e, btnEl, phonemeId) {
    const q = this.state.questions[this.state.currentIndex];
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

      if (this.state.assistMode === 'practice') {
        this.audioEngine.playPhoneme(this._drag.phonemeId);
      }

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
        const slotIdx = parseInt(hoveredSlot.dataset.slotIdx, 10);
        this._placePhonemeInSlot(slotIdx, phonemeId);
      }
    } else {
      // 視為點擊選取／快填
      this._handleOptionTap(phonemeId);
    }
  }

  _findDropSlotAt(x, y) {
    const slots = document.querySelectorAll('#prac-prompt-container .drop-slot');
    for (const el of slots) {
      if (el.classList.contains('prefilled') || el.classList.contains('correct')) continue;
      const r = el.getBoundingClientRect();
      // 給予 8px 觸控寬容緩衝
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
    const q = this.state.questions[this.state.currentIndex];
    if (!q || q.solved) return;

    if (this.state.assistMode === 'practice') {
      this.audioEngine.playPhoneme(phonemeId);
    }

    const editable = q.slots.map((sl, i) => ({ sl, i })).filter(x => !x.sl.locked);
    const emptyEditable = editable.filter(x => !x.sl.filled);

    // 若只有 1 個未鎖定目標格，點擊音標直接放入最順手
    if (editable.length === 1) {
      this._placePhonemeInSlot(editable[0].i, phonemeId);
      this.state.selectedOptionId = null;
      return;
    }
    // 若只剩最後 1 個空格且再次點擊已選取音標，直接放入
    if (emptyEditable.length === 1 && this.state.selectedOptionId === phonemeId) {
      this._placePhonemeInSlot(emptyEditable[0].i, phonemeId);
      this.state.selectedOptionId = null;
      return;
    }

    this.state.selectedOptionId = this.state.selectedOptionId === phonemeId ? null : phonemeId;
    this._renderOptionPool(q);
  }

  _handleSlotClick(slotIdx) {
    const q = this.state.questions[this.state.currentIndex];
    if (!q || q.solved) return;
    const sl = q.slots[slotIdx];
    if (!sl || sl.locked) return;

    if (this.state.selectedOptionId) {
      this._placePhonemeInSlot(slotIdx, this.state.selectedOptionId);
      this.state.selectedOptionId = null;
    } else if (sl.filled) {
      // 點擊已填入且未鎖定的格子，退回選項池
      sl.filled = null;
      sl.status = 'idle';
      this.renderCurrent();
    }
  }

  _placePhonemeInSlot(slotIdx, phonemeId) {
    const q = this.state.questions[this.state.currentIndex];
    if (!q || q.solved) return;
    const sl = q.slots[slotIdx];
    if (!sl || sl.locked) return;
    sl.filled = phonemeId;
    sl.status = 'idle';
    this.audioEngine.playSfx('tap');
    this.renderCurrent();
  }

  // ==================== 播放、批改與結算 ====================

  playPrompt(slow = false) {
    const q = this.state.questions[this.state.currentIndex];
    if (!q) return;
    const rate = slow ? 0.68 : this.audioEngine.rate;
    if (q.qType === 'grapheme') {
      this.audioEngine.playPhoneme(q.targetPhoneme, rate);
    } else {
      this.audioEngine.playWord(q.wordObj, rate);
    }
  }

  resetCurrentQuestion() {
    const q = this.state.questions[this.state.currentIndex];
    if (!q || q.solved) return;
    q.slots.forEach(sl => {
      if (!sl.prefilled) {
        sl.filled = null;
        sl.locked = false;
        sl.status = 'idle';
      }
    });
    this.state.selectedOptionId = null;
    document.getElementById('prac-feedback-banner').classList.add('hidden');
    this.renderCurrent();
  }

  returnWrongTiles() {
    const q = this.state.questions[this.state.currentIndex];
    if (!q) return;
    q.slots.forEach(sl => {
      if (sl.status === 'wrong') {
        sl.filled = null;
        sl.status = 'idle';
      }
    });
    document.getElementById('prac-feedback-banner').classList.add('hidden');
    this.renderCurrent();
  }

  checkCurrentQuestion() {
    const q = this.state.questions[this.state.currentIndex];
    if (!q || q.solved) return;

    const banner = document.getElementById('prac-feedback-banner');
    const fbText = document.getElementById('prac-feedback-text');
    const fbActions = document.getElementById('prac-feedback-actions');

    if (q.slots.some(sl => !sl.filled)) {
      banner.className = 'feedback-banner warn';
      fbText.textContent = '⚠️ 還有空格尚未填入音標喔！';
      fbActions.innerHTML = '';
      this.audioEngine.playSfx('wrong');
      return;
    }

    let allCorrect = true;
    const wrongPids = [];
    const testedPids = [];

    q.slots.forEach(sl => {
      if (sl.prefilled) return;
      testedPids.push(sl.expected);
      if (sl.filled === sl.expected) {
        sl.status = 'correct';
        sl.locked = true;
      } else {
        sl.status = 'wrong';
        allCorrect = false;
        wrongPids.push(sl.expected);
      }
    });

    if (allCorrect) {
      q.solved = true;
      if (!q.hadError) this.state.score += 1;
      this.audioEngine.playSfx('correct');

      this.storage.recordPracticeResult({
        phonemeIds: testedPids,
        wordId: q.wordObj ? q.wordObj.id : null,
        hadError: q.hadError,
        solvedNow: true
      });
      this.refreshScopeOptions();
      if (typeof this.onStatsUpdated === 'function') this.onStatsUpdated();

      const info = q.qType === 'grapheme'
        ? `${q.grapheme} → ${this.getSymbol(q.targetPhoneme)}`
        : `${q.wordObj.word} ${this.getWordPhonetic(q.wordObj)}（${q.wordObj.zh}）`;

      banner.className = 'feedback-banner ok';
      fbText.textContent = `🎉 全對過關！ ${info}`;
      fbActions.innerHTML = `<button id="btn-prac-demo" type="button" class="btn btn-sm btn-success">🔊 逐音拼讀示範</button>`;
      document.getElementById('btn-prac-demo').addEventListener('click', () => this.playDemo());

      this.renderCurrent();
      setTimeout(() => this.playDemo(), 360);
    } else {
      q.hadError = true;
      if (!this.state.wrongRecords.includes(q)) {
        this.state.wrongRecords.push(q);
      }
      this.storage.recordPracticeResult({
        phonemeIds: wrongPids,
        wordId: q.wordObj ? q.wordObj.id : null,
        hadError: true
      });
      this.refreshScopeOptions();
      if (typeof this.onStatsUpdated === 'function') this.onStatsUpdated();

      this.audioEngine.playSfx('wrong');
      banner.className = 'feedback-banner err';
      fbText.textContent = '💡 紅色格子不太正確，正確格已為你鎖定！可按「一鍵退回錯卡」重作。';
      fbActions.innerHTML = '';
      this.renderCurrent();
    }
  }

  playDemo() {
    const q = this.state.questions[this.state.currentIndex];
    if (!q) return;
    if (q.qType === 'grapheme') {
      this.audioEngine.playPhoneme(q.targetPhoneme);
    } else {
      this.audioEngine.playBlending(q.wordObj);
    }
  }

  nextQuestion() {
    this.audioEngine.stopAll();
    if (this.state.currentIndex < this.state.questions.length - 1) {
      this.state.currentIndex += 1;
      this.state.selectedOptionId = null;
      document.getElementById('prac-feedback-banner').classList.add('hidden');
      this.renderCurrent();
    } else {
      this.state.roundFinished = true;
      this.storage.recordPracticeRoundComplete();
      this.renderSummary();
    }
  }

  renderSummary() {
    document.getElementById('prac-active-area').classList.add('hidden');
    document.getElementById('prac-summary-area').classList.remove('hidden');

    const total = this.state.questions.length || 1;
    const score = this.state.score;
    const pct = Math.round((score / total) * 100);

    document.getElementById('summary-stars').textContent = pct >= 90 ? '⭐⭐⭐' : (pct >= 60 ? '⭐⭐' : '⭐');
    document.getElementById('summary-stats').textContent = `一次答對：${score} / ${total} 題（正確率 ${pct}%）`;

    const wrongs = this.state.wrongRecords;
    const wrongSec = document.getElementById('summary-wrong-section');
    const retryBtn = document.getElementById('btn-retry-wrong');

    if (wrongs.length > 0) {
      wrongSec.classList.remove('hidden');
      retryBtn.classList.remove('hidden');
      const listEl = document.getElementById('summary-wrong-list');
      listEl.innerHTML = wrongs.map((q, idx) => {
        if (q.qType === 'grapheme') {
          return `<div class="wrong-item">
            <div>
              <strong>${q.grapheme}</strong>
              <span class="phonetic-font" style="color:var(--primary); font-weight:800; margin-left:8px;">${this.getSymbol(q.targetPhoneme)}</span>
            </div>
            <button type="button" class="btn btn-sm" data-replay-idx="${idx}">🔊 聽單音</button>
          </div>`;
        }
        return `<div class="wrong-item">
          <div>
            <strong>${q.wordObj.word}</strong>
            <span class="phonetic-font" style="color:var(--primary); font-weight:800; margin-left:8px;">${this.getWordPhonetic(q.wordObj)}</span>
            <span style="color:var(--text-muted); font-size:0.84rem; margin-left:8px;">${q.wordObj.zh}</span>
          </div>
          <button type="button" class="btn btn-sm" data-replay-idx="${idx}">🔊 聽單字</button>
        </div>`;
      }).join('');

      listEl.querySelectorAll('[data-replay-idx]').forEach(btn => {
        btn.addEventListener('click', () => {
          const item = wrongs[parseInt(btn.dataset.replayIdx, 10)];
          if (!item) return;
          if (item.qType === 'grapheme') this.audioEngine.playPhoneme(item.targetPhoneme);
          else this.audioEngine.playWord(item.wordObj);
        });
      });
    } else {
      wrongSec.classList.add('hidden');
      retryBtn.classList.add('hidden');
    }
  }
}
