/**
 * TeachingView — 教學區渲染、拼讀舞台、動態 SVG 拱線、Magic e 切換與單字庫
 */

export const CATEGORY_ORDER = [
  { id: 'short_vowel', label: '短母音' },
  { id: 'long_vowel', label: '長母音與雙母音' },
  { id: 'consonant', label: '單一子音' },
  { id: 'digraph', label: '複合子音' },
  { id: 'r_controlled', label: 'R 控制母音' }
];

const CONSONANT_PAIRS = [
  ['p', 'b'],
  ['t', 'd'],
  ['k', 'g'],
  ['f', 'v'],
  ['s', 'z']
];

const PROGRESS_LABELS = [
  { text: '○ 未教', cls: '' },
  { text: '◐ 進行中', cls: 'st-1' },
  { text: '✓ 已教完', cls: 'st-2' }
];

/** 繪製 Magic e 精準對齊的 SVG 拱形連線（供教學區與練習區共用） */
export function drawMagicArch(containerEl) {
  if (!containerEl) return;
  const oldSvg = containerEl.querySelector('.magic-arch-svg');
  if (oldSvg) oldSvg.remove();

  const startEl = containerEl.querySelector('[data-magic-start="true"]');
  const endEl = containerEl.querySelector('[data-magic-end="true"]');
  if (!startEl || !endEl) return;

  const cRect = containerEl.getBoundingClientRect();
  const sRect = startEl.getBoundingClientRect();
  const eRect = endEl.getBoundingClientRect();
  if (cRect.width === 0 || sRect.width === 0 || eRect.width === 0) return;

  const x1 = sRect.left - cRect.left + sRect.width / 2;
  const x2 = eRect.left - cRect.left + eRect.width / 2;
  const yTop = Math.max(sRect.bottom, eRect.bottom) - cRect.top + 6;
  const midX = (x1 + x2) / 2;
  const archDepth = Math.min(28, Math.max(18, Math.abs(x2 - x1) * 0.16));

  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('class', 'magic-arch-svg');
  svg.setAttribute('width', String(Math.ceil(cRect.width)));
  svg.setAttribute('height', String(Math.ceil(yTop + archDepth + 12)));

  const path = document.createElementNS(svgNS, 'path');
  path.setAttribute('d', `M ${x1.toFixed(1)},${yTop.toFixed(1)} Q ${midX.toFixed(1)},${(yTop + archDepth).toFixed(1)} ${x2.toFixed(1)},${yTop.toFixed(1)}`);
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke', '#f59e0b');
  path.setAttribute('stroke-width', '4');
  path.setAttribute('stroke-linecap', 'round');

  svg.appendChild(path);
  containerEl.appendChild(svg);
}

export class TeachingView {
  constructor({ phonemes, phonemeMap, words, wordMap, audioEngine, storage, getSymbol, getWordPhonetic, onProgressChanged }) {
    this.phonemes = phonemes;
    this.phonemeMap = phonemeMap;
    this.words = words;
    this.wordMap = wordMap;
    this.audioEngine = audioEngine;
    this.storage = storage;
    this.getSymbol = getSymbol;
    this.getWordPhonetic = getWordPhonetic;
    this.onProgressChanged = onProgressChanged;

    this.state = {
      category: 'short_vowel',
      phonemeId: 'ae',
      spellingFilter: 'ALL',
      wordId: 'cap',
      viewMode: 'card',
      hidePhonetics: false,
      hideMeaning: false
    };

    this._bindEvents();
    this._setupResizeObserver();
  }

  loadFromBookmark(bm) {
    if (!bm) return;
    const p = this.phonemeMap.get(bm.phonemeId) || this.phonemes[0];
    this.state.category = p.category;
    this.state.phonemeId = p.id;
    this.state.spellingFilter = bm.spellingFilter || 'ALL';
    this.state.viewMode = bm.viewMode === 'underline' ? 'underline' : 'card';

    const candidates = this.getFilteredWords();
    if (bm.wordId && this.wordMap.has(bm.wordId)) {
      this.state.wordId = bm.wordId;
    } else if (candidates.length > 0) {
      this.state.wordId = candidates[0].id;
    } else {
      this.state.wordId = this.words[0].id;
    }
    this._syncViewModeButtons();
  }

  _persistBookmark() {
    if (this.storage.getRole() !== 'teacher') return;
    this.storage.updateBookmark({
      category: this.state.category,
      phonemeId: this.state.phonemeId,
      spellingFilter: this.state.spellingFilter,
      wordId: this.state.wordId,
      viewMode: this.state.viewMode
    });
  }

  _bindEvents() {
    document.getElementById('btn-focus-sound').addEventListener('click', () => {
      const btn = document.getElementById('btn-focus-sound');
      btn.classList.remove('animate-ring');
      void btn.offsetWidth;
      btn.classList.add('animate-ring');
      this.storage.recordTeachingActivity({ phonemeId: this.state.phonemeId });
      this.audioEngine.playPhoneme(this.state.phonemeId);
    });

    document.getElementById('btn-focus-progress').addEventListener('click', () => {
      if (this.storage.getRole() !== 'teacher') return;
      this.storage.cyclePhonemeStatus(this.state.phonemeId);
      this.renderPhonemeList();
      this.renderFocusCard();
      if (typeof this.onProgressChanged === 'function') this.onProgressChanged();
    });

    document.getElementById('btn-view-card').addEventListener('click', () => this.setViewMode('card'));
    document.getElementById('btn-view-underline').addEventListener('click', () => this.setViewMode('underline'));

    document.getElementById('btn-magic-e').addEventListener('click', () => this.toggleMagicEPair());

    document.getElementById('btn-toggle-phonetics').addEventListener('click', () => {
      this.state.hidePhonetics = !this.state.hidePhonetics;
      document.getElementById('btn-toggle-phonetics').textContent =
        this.state.hidePhonetics ? '🙈 顯示音標' : '👁️ 隱藏音標';
      this.renderStage();
    });

    document.getElementById('btn-toggle-meaning').addEventListener('click', () => {
      this.state.hideMeaning = !this.state.hideMeaning;
      document.getElementById('btn-toggle-meaning').textContent =
        this.state.hideMeaning ? '🙈 顯示中文' : '👁️ 隱藏中文';
      this.renderStage();
    });

    document.getElementById('btn-word-prev').addEventListener('click', () => this.navigateWord(-1));
    document.getElementById('btn-word-next').addEventListener('click', () => this.navigateWord(1));

    document.getElementById('btn-blend-play').addEventListener('click', () => this.playBlending());
    document.getElementById('btn-word-play').addEventListener('click', () => {
      const w = this.wordMap.get(this.state.wordId);
      if (w) {
        this.storage.recordTeachingActivity({ wordId: w.id });
        this.audioEngine.playWord(w);
      }
    });
    document.getElementById('btn-random-word').addEventListener('click', () => this.pickRandomWord());

    document.addEventListener('keydown', (e) => {
      const teachingVisible = !document.getElementById('view-teaching').classList.contains('hidden');
      const modalOpen = !document.getElementById('modal-audio').classList.contains('hidden') ||
                        !document.getElementById('modal-sync').classList.contains('hidden') ||
                        !document.getElementById('modal-cert').classList.contains('hidden') ||
                        !document.getElementById('modal-login').classList.contains('hidden');
      if (!teachingVisible || modalOpen) return;
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT') return;
      if (e.key === 'ArrowLeft') this.navigateWord(-1);
      else if (e.key === 'ArrowRight') this.navigateWord(1);
    });
  }

  _setupResizeObserver() {
    const container = document.getElementById('stage-word-container');
    if (typeof ResizeObserver !== 'undefined' && container) {
      const ro = new ResizeObserver(() => drawMagicArch(container));
      ro.observe(container);
    }
    window.addEventListener('resize', () => {
      drawMagicArch(document.getElementById('stage-word-container'));
    });
  }

  getWordsForPhoneme(phonemeId, spellingFilter = 'ALL') {
    const primaryMatches = [];
    const secondaryMatches = [];
    for (const w of this.words) {
      const isPrimary = w.primaryPhoneme === phonemeId;
      const segMatch = w.segments.find(seg => seg.phonemeId === phonemeId);
      if (!isPrimary && !segMatch) continue;

      if (spellingFilter !== 'ALL') {
        if (isPrimary) {
          if (w.spellingGroup !== spellingFilter) continue;
        } else {
          // 檢查次要出現單字之字母群是否符合該拼法
          const hasTextMatch = w.segments.some(seg => seg.phonemeId === phonemeId && seg.text.toLowerCase() === spellingFilter.toLowerCase());
          if (!hasTextMatch) continue;
        }
      }
      if (isPrimary) primaryMatches.push(w);
      else secondaryMatches.push(w);
    }
    // 優先顯示該音素專屬核心字（若核心字已有 6+ 字則保持精簡專注，避免子音一次列出 70 字）
    return primaryMatches.length > 0 ? primaryMatches : secondaryMatches;
  }

  getFilteredWords() {
    return this.getWordsForPhoneme(this.state.phonemeId, this.state.spellingFilter);
  }

  renderAll() {
    this.renderCategoryTabs();
    this.renderPhonemeList();
    this.renderFocusCard();
    this.renderStage();
    this.renderWordBank();
  }

  renderCategoryTabs() {
    const wrap = document.getElementById('teaching-category-tabs');
    wrap.innerHTML = CATEGORY_ORDER.map(cat => {
      const active = this.state.category === cat.id;
      const count = this.phonemes.filter(p => p.category === cat.id).length;
      return `<button type="button" class="cat-tab cat-${cat.id} ${active ? 'active' : ''}" data-cat="${cat.id}">
        ${cat.label} <span style="opacity:0.75; font-size:0.75rem;">(${count})</span>
      </button>`;
    }).join('');

    wrap.querySelectorAll('.cat-tab').forEach(btn => {
      btn.addEventListener('click', () => {
        const catId = btn.dataset.cat;
        this.state.category = catId;
        const first = this.phonemes.find(p => p.category === catId);
        if (first) this.selectPhoneme(first.id);
      });
    });
  }

  _renderPhonemeButtonHtml(p) {
    const active = this.state.phonemeId === p.id;
    const isTeacher = this.storage.getRole() === 'teacher';
    const st = isTeacher ? this.storage.getPhonemeStatus(p.id) : 0;
    const progHtml = st === 2
      ? '<span class="prog-dot done" title="已教完">✓</span>'
      : (st === 1 ? '<span class="prog-dot doing" title="進行中">•</span>' : '');
    const showVoicing = p.category === 'consonant' || p.category === 'digraph';
    const vBadge = showVoicing
      ? `<span class="voice-tag ${p.voicing}">${p.voicing === 'voiceless' ? '清' : '濁'}</span>`
      : '';

    return `<button type="button" class="phoneme-btn cat-${p.category} ${active ? 'active' : ''}" data-pid="${p.id}">
      <span class="sym phonetic-font">${this.getSymbol(p.id)}</span>
      <span class="sp">${p.spellings[0]}</span>
      ${vBadge}
      ${progHtml}
    </button>`;
  }

  renderPhonemeList() {
    const wrap = document.getElementById('teaching-phoneme-list');
    const list = this.phonemes.filter(p => p.category === this.state.category);

    if (this.state.category === 'consonant') {
      const pairedIds = new Set(CONSONANT_PAIRS.flat());
      const pairsHtml = CONSONANT_PAIRS.map(([a, b]) => {
        const pa = this.phonemeMap.get(a);
        const pb = this.phonemeMap.get(b);
        return `<div class="voicing-pair">${this._renderPhonemeButtonHtml(pa)}${this._renderPhonemeButtonHtml(pb)}</div>`;
      }).join('');
      const restHtml = list.filter(p => !pairedIds.has(p.id)).map(p => this._renderPhonemeButtonHtml(p)).join('');
      wrap.innerHTML = pairsHtml + restHtml;
    } else {
      wrap.innerHTML = list.map(p => this._renderPhonemeButtonHtml(p)).join('');
    }

    wrap.querySelectorAll('.phoneme-btn').forEach(btn => {
      btn.addEventListener('click', () => this.selectPhoneme(btn.dataset.pid));
    });
  }

  selectPhoneme(phonemeId) {
    this.audioEngine.stopAll();
    const p = this.phonemeMap.get(phonemeId);
    if (!p) return;
    this.state.category = p.category;
    this.state.phonemeId = p.id;
    this.state.spellingFilter = 'ALL';
    const words = this.getFilteredWords();
    if (words.length > 0) this.state.wordId = words[0].id;
    this.storage.recordTeachingActivity({ phonemeId: p.id });
    this._persistBookmark();
    this.renderAll();
  }

  renderFocusCard() {
    const p = this.phonemeMap.get(this.state.phonemeId);
    if (!p) return;
    const catMeta = CATEGORY_ORDER.find(c => c.id === p.category);
    const card = document.getElementById('teaching-focus-card');
    card.className = `panel focus-card cat-${p.category}`;

    document.getElementById('focus-symbol').textContent = this.getSymbol(p.id);
    document.getElementById('focus-category-badge').textContent = catMeta ? catMeta.label : p.category;

    const vBadge = document.getElementById('focus-voicing-badge');
    vBadge.className = `voice-tag ${p.voicing}`;
    vBadge.textContent = p.voicing === 'voiceless' ? '清音（喉嚨不震動）' : '濁音（聲帶震動）';

    const progBtn = document.getElementById('btn-focus-progress');
    if (this.storage.getRole() === 'teacher') {
      progBtn.classList.remove('hidden');
      const st = this.storage.getPhonemeStatus(p.id);
      const info = PROGRESS_LABELS[st] || PROGRESS_LABELS[0];
      progBtn.textContent = info.text;
      progBtn.className = `progress-toggle-btn ${info.cls}`;
    } else {
      progBtn.classList.add('hidden');
    }

    document.getElementById('focus-tip').textContent = p.tip;

    // 拼法篩選藥丸
    const filtersWrap = document.getElementById('focus-pattern-filters');
    const allSpellings = ['ALL', ...p.spellings];
    filtersWrap.innerHTML = allSpellings.map(sp => {
      const active = this.state.spellingFilter === sp;
      return `<button type="button" class="filter-pill ${active ? 'active' : ''}" data-sp="${sp}">
        ${sp === 'ALL' ? '全部' : sp}
      </button>`;
    }).join('');

    filtersWrap.querySelectorAll('.filter-pill').forEach(btn => {
      btn.addEventListener('click', () => {
        this.state.spellingFilter = btn.dataset.sp;
        const list = this.getFilteredWords();
        if (list.length > 0 && !list.some(w => w.id === this.state.wordId)) {
          this.state.wordId = list[0].id;
        }
        this._persistBookmark();
        this.renderFocusCard();
        this.renderStage();
        this.renderWordBank();
      });
    });
  }

  _syncViewModeButtons() {
    document.getElementById('btn-view-card').classList.toggle('active', this.state.viewMode === 'card');
    document.getElementById('btn-view-underline').classList.toggle('active', this.state.viewMode === 'underline');
  }

  setViewMode(mode) {
    this.state.viewMode = mode === 'underline' ? 'underline' : 'card';
    this._syncViewModeButtons();
    this._persistBookmark();
    this.renderStage();
  }

  renderStage() {
    const wordObj = this.wordMap.get(this.state.wordId) || this.words[0];
    const container = document.getElementById('stage-word-container');
    const isCard = this.state.viewMode === 'card';

    // Magic e 變身開關
    const magicBtn = document.getElementById('btn-magic-e');
    if (wordObj.magicEPair && this.wordMap.has(wordObj.magicEPair)) {
      const pairObj = this.wordMap.get(wordObj.magicEPair);
      const hasSplitE = wordObj.segments.some(seg => seg.mark === 'split_end');
      magicBtn.classList.remove('hidden');
      document.getElementById('magic-e-label').textContent = hasSplitE
        ? `移除 Magic e（→ ${pairObj.word}）`
        : `加上 Magic e（→ ${pairObj.word}）`;
    } else {
      magicBtn.classList.add('hidden');
    }

    container.className = `word-stage ${isCard ? 'mode-card' : 'mode-underline'}`;
    container.innerHTML = wordObj.segments.map((seg, idx) => {
      const isSilent = seg.type === 'silent' || !seg.phonemeId;
      const catClass = isSilent ? '' : `cat-${seg.type}`;
      const magicAttr = `${seg.mark === 'split_start' ? 'data-magic-start="true"' : ''} ${seg.mark === 'split_end' ? 'data-magic-end="true"' : ''}`;

      // 下方標記（圓點 / 底線 / Magic e 拱線交給 SVG）
      let markHtml = '<div class="seg-mark"></div>';
      if (!isSilent && seg.mark !== 'split_start') {
        if (seg.mark === 'underline') {
          markHtml = '<div class="seg-mark"><span class="mark-line"></span></div>';
        } else {
          markHtml = '<div class="seg-mark"><span class="mark-dot"></span></div>';
        }
      }

      const symHtml = (!isSilent && !this.state.hidePhonetics)
        ? `<div class="seg-sym phonetic-font">${this.getSymbol(seg.phonemeId)}</div>`
        : '<div class="seg-sym"></div>';

      const tileClass = isCard
        ? `seg-tile ${isSilent ? 'silent' : ''}`
        : `seg-letter ${isSilent ? 'silent' : ''}`;

      return `<div class="seg-col ${catClass}">
        <div id="stage-seg-${idx}" class="${tileClass}" ${magicAttr} data-seg-idx="${idx}" data-pid="${seg.phonemeId || ''}">
          ${seg.text}
        </div>
        ${markHtml}
        ${symHtml}
      </div>`;
    }).join('');

    container.querySelectorAll('[data-pid]').forEach(el => {
      const pid = el.dataset.pid;
      if (!pid) return;
      el.addEventListener('click', () => {
        el.classList.remove('animate-pop');
        void el.offsetWidth;
        el.classList.add('animate-pop');
        this.storage.recordTeachingActivity({ phonemeId: pid });
        this.audioEngine.playPhoneme(pid);
      });
    });

    document.getElementById('stage-full-phonetic').textContent =
      this.state.hidePhonetics ? '/ • • • /' : this.getWordPhonetic(wordObj);
    document.getElementById('stage-meaning').textContent =
      this.state.hideMeaning ? '（已隱藏）' : wordObj.zh;

    requestAnimationFrame(() => drawMagicArch(container));
  }

  toggleMagicEPair() {
    const wordObj = this.wordMap.get(this.state.wordId);
    if (!wordObj || !wordObj.magicEPair || !this.wordMap.has(wordObj.magicEPair)) return;
    this.audioEngine.stopAll();
    this.state.wordId = wordObj.magicEPair;
    this._persistBookmark();
    this.renderStage();
    this.renderWordBank();
    const nextWord = this.wordMap.get(this.state.wordId);
    this.storage.recordTeachingActivity({ wordId: nextWord.id });
    setTimeout(() => this.audioEngine.playWord(nextWord), 100);
  }

  playBlending() {
    const wordObj = this.wordMap.get(this.state.wordId);
    if (!wordObj) return;
    this.storage.recordTeachingActivity({ phonemeId: this.state.phonemeId, wordId: wordObj.id, blended: true });
    const container = document.getElementById('stage-word-container');
    const clearAll = () => {
      container.classList.remove('animate-pop');
      container.querySelectorAll('.blending-active').forEach(el => el.classList.remove('blending-active'));
    };

    this.audioEngine.playBlending(wordObj, (step) => {
      clearAll();
      if (typeof step === 'number' && step >= 0) {
        const el = document.getElementById(`stage-seg-${step}`);
        if (el) el.classList.add('blending-active');
      } else if (step === 'whole') {
        container.classList.add('animate-pop');
      }
    });
  }

  navigateWord(delta) {
    const list = this.getFilteredWords();
    if (!list.length) return;
    const idx = list.findIndex(w => w.id === this.state.wordId);
    const nextIdx = idx === -1 ? 0 : (idx + delta + list.length) % list.length;
    this.state.wordId = list[nextIdx].id;
    this._persistBookmark();
    this.renderStage();
    this.renderWordBank();
  }

  pickRandomWord() {
    const list = this.getFilteredWords();
    if (list.length <= 1) return;
    const others = list.filter(w => w.id !== this.state.wordId);
    const chosen = others[Math.floor(Math.random() * others.length)];
    this.state.wordId = chosen.id;
    this._persistBookmark();
    this.renderStage();
    this.renderWordBank();
    this.storage.recordTeachingActivity({ wordId: chosen.id });
    this.audioEngine.playWord(chosen);
  }

  renderWordBank() {
    const list = this.getFilteredWords();
    document.getElementById('wordbank-count').textContent = `共 ${list.length} 字`;

    const groups = new Map();
    for (const w of list) {
      const key = w.primaryPhoneme === this.state.phonemeId ? w.spellingGroup : '相關字';
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(w);
    }

    const wrap = document.getElementById('teaching-wordbank-groups');
    wrap.innerHTML = [...groups.entries()].map(([groupKey, items]) => {
      const pills = items.map(w => `
        <button type="button" class="wb-word-btn ${w.id === this.state.wordId ? 'active' : ''}" data-wid="${w.id}">
          ${w.word} <span>${w.zh}</span>
        </button>
      `).join('');
      return `<div class="wb-group-row">
        <span class="wb-group-tag">${groupKey}</span>
        <div class="wb-pills">${pills}</div>
      </div>`;
    }).join('') || '<div style="color:var(--text-muted); font-size:0.86rem;">此篩選條件下尚無單字</div>';

    wrap.querySelectorAll('.wb-word-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        this.audioEngine.stopAll();
        this.state.wordId = btn.dataset.wid;
        this._persistBookmark();
        this.renderStage();
        this.renderWordBank();
        const w = this.wordMap.get(this.state.wordId);
        if (w) {
          this.storage.recordTeachingActivity({ wordId: w.id });
          this.audioEngine.playWord(w);
        }
      });
    });
  }
}
