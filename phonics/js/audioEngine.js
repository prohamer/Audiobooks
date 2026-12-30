/**
 * HybridAudioEngine — Phonics 音標拼讀教室混合音訊引擎
 *
 * 設計原則：
 * 1. 單一音素嚴格讀取 ./audio/phonemes/{id}.mp3（並快取 AudioBuffer 達零延遲播放）。
 *    嚴禁在音檔缺失時以 Web Speech API 唸出字母名誤導學生；缺檔時觸發 onMissingPhoneme 提示。
 * 2. 完整單字優先讀取 ./audio/words/{id}.mp3，缺檔時自動降級呼叫 Web Speech API（優先 en-US）。
 * 3. iOS / iPadOS Safari 首次使用者互動自動解鎖 AudioContext。
 * 4. 逐音拼讀支援可中斷排程與步驟高亮回呼。
 */

export class HybridAudioEngine {
  constructor(options = {}) {
    this.phonemeBasePath = options.phonemeBasePath || './audio/phonemes/';
    this.wordBasePath = options.wordBasePath || './audio/words/';
    this.defaultLang = options.defaultLang || 'en-US';
    this.onMissingPhoneme = options.onMissingPhoneme || null;

    this.rate = 1.0;
    this.audioCtx = null;
    this.unlocked = false;

    this.phonemeBuffers = new Map(); // id -> AudioBuffer | null (null = confirmed missing)
    this.wordBuffers = new Map();    // id -> AudioBuffer | null
    this.phonemeAvailability = new Map(); // id -> boolean
    this.activeSources = new Set();

    this.preferredVoice = null;
    this._blendToken = 0;

    this._initVoices();
    this._bindUnlockListeners();
  }

  _initVoices() {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const loadVoices = () => {
      const voices = window.speechSynthesis.getVoices() || [];
      this.preferredVoice =
        voices.find(v => v.lang === 'en-US' && /Aria|Jenny|Samantha|Google US English|Natural/i.test(v.name)) ||
        voices.find(v => v.lang === 'en-US') ||
        voices.find(v => v.lang && v.lang.toLowerCase().startsWith('en')) ||
        null;
    };
    loadVoices();
    window.speechSynthesis.onvoiceschanged = loadVoices;
  }

  _bindUnlockListeners() {
    if (typeof window === 'undefined') return;
    const unlock = () => {
      this.unlock();
      window.removeEventListener('pointerdown', unlock, true);
      window.removeEventListener('touchstart', unlock, true);
      window.removeEventListener('click', unlock, true);
    };
    window.addEventListener('pointerdown', unlock, { capture: true, passive: true });
    window.addEventListener('touchstart', unlock, { capture: true, passive: true });
    window.addEventListener('click', unlock, { capture: true, passive: true });
  }

  _ensureAudioContext() {
    if (typeof window === 'undefined') return null;
    if (!this.audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) this.audioCtx = new Ctx();
    }
    return this.audioCtx;
  }

  /** 解鎖 iOS / iPadOS Safari AudioContext */
  async unlock() {
    const ctx = this._ensureAudioContext();
    if (!ctx) return;
    try {
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }
      if (!this.unlocked) {
        const buffer = ctx.createBuffer(1, 1, 22050);
        const src = ctx.createBufferSource();
        src.buffer = buffer;
        src.connect(ctx.destination);
        src.start(0);
        this.unlocked = true;
      }
    } catch {
      // Ignore unlock errors before user gesture
    }
  }

  setRate(rate) {
    this.rate = rate;
  }

  /** 批次檢測 44 個音素 MP3 是否存在 */
  async checkPhonemeAvailability(phonemes) {
    const results = await Promise.all(
      phonemes.map(async (p) => {
        const url = p.audio || `${this.phonemeBasePath}${p.id}.mp3`;
        try {
          const res = await fetch(url, { method: 'HEAD', cache: 'no-store' });
          const ok = res.ok;
          this.phonemeAvailability.set(p.id, ok);
          if (!ok) this.phonemeBuffers.set(p.id, null);
          return [p.id, ok];
        } catch {
          this.phonemeAvailability.set(p.id, false);
          return [p.id, false];
        }
      })
    );
    return Object.fromEntries(results);
  }

  /** 取得已偵測的音素可用統計 */
  getPhonemeStatusSummary(phonemes) {
    const ready = [];
    const missing = [];
    for (const p of phonemes) {
      if (this.phonemeAvailability.get(p.id)) {
        ready.push(p);
      } else {
        missing.push(p);
      }
    }
    return { ready, missing, total: phonemes.length };
  }

  async _fetchAndDecodeBuffer(url) {
    const ctx = this._ensureAudioContext();
    if (!ctx) return null;
    try {
      const res = await fetch(url);
      if (!res.ok) return null;
      const arrayBuf = await res.arrayBuffer();
      if (!arrayBuf || arrayBuf.byteLength === 0) return null;
      return await ctx.decodeAudioData(arrayBuf.slice(0));
    } catch {
      return null;
    }
  }

  _playAudioBuffer(buffer, playbackRate = 1.0) {
    return new Promise((resolve) => {
      const ctx = this._ensureAudioContext();
      if (!ctx || !buffer) {
        resolve(false);
        return;
      }
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      try {
        const src = ctx.createBufferSource();
        src.buffer = buffer;
        src.playbackRate.value = Math.max(0.5, Math.min(2.0, playbackRate));
        src.connect(ctx.destination);
        this.activeSources.add(src);
        src.onended = () => {
          this.activeSources.delete(src);
          resolve(true);
        };
        src.start(0);
      } catch {
        resolve(false);
      }
    });
  }

  /**
   * 播放單一音素（嚴格讀取本地 MP3，缺失時不唸字母名，只顯示提示）
   */
  async playPhoneme(phonemeId, rateOverride = null, { silentToast = false } = {}) {
    if (!phonemeId) return false;
    await this.unlock();
    const useRate = rateOverride || this.rate;

    let buffer = this.phonemeBuffers.get(phonemeId);
    if (buffer === undefined) {
      const url = `${this.phonemeBasePath}${phonemeId}.mp3`;
      buffer = await this._fetchAndDecodeBuffer(url);
      this.phonemeBuffers.set(phonemeId, buffer);
      this.phonemeAvailability.set(phonemeId, !!buffer);
    }

    if (buffer) {
      return await this._playAudioBuffer(buffer, useRate);
    }

    // 音檔不存在：絕不呼叫 TTS 唸字母名，改回報 UI 顯示低調 Toast
    if (!silentToast && typeof this.onMissingPhoneme === 'function') {
      this.onMissingPhoneme(phonemeId);
    }
    return false;
  }

  /** 使用 Web Speech API 朗讀完整單字（降級備援） */
  _speakWordTTS(text, rate = 1.0) {
    return new Promise((resolve) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window) || !text) {
        resolve(false);
        return;
      }
      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(text);
        utter.lang = this.defaultLang;
        if (this.preferredVoice) utter.voice = this.preferredVoice;
        utter.rate = Math.max(0.5, Math.min(1.5, rate));
        utter.onend = () => resolve(true);
        utter.onerror = () => resolve(false);
        window.speechSynthesis.speak(utter);
      } catch {
        resolve(false);
      }
    });
  }

  /**
   * 播放完整單字（優先讀取 ./audio/words/{id}.mp3，缺失時自動降級 Web Speech API）
   */
  async playWord(wordObjOrText, rateOverride = null) {
    if (!wordObjOrText) return false;
    await this.unlock();
    const useRate = rateOverride || this.rate;

    const isObj = typeof wordObjOrText === 'object';
    const wordId = isObj ? wordObjOrText.id : String(wordObjOrText).toLowerCase();
    const wordText = isObj ? wordObjOrText.word : String(wordObjOrText);
    const url = (isObj && wordObjOrText.audio) ? wordObjOrText.audio : `${this.wordBasePath}${wordId}.mp3`;

    let buffer = this.wordBuffers.get(wordId);
    if (buffer === undefined) {
      buffer = await this._fetchAndDecodeBuffer(url);
      this.wordBuffers.set(wordId, buffer);
    }

    if (buffer) {
      return await this._playAudioBuffer(buffer, useRate);
    }

    // 自動降級至 Web Speech API 唸出完整單字
    return await this._speakWordTTS(wordText, useRate);
  }

  /**
   * 逐音拼讀：依序播放每個非 silent segment，同步高亮，最後停頓唸出完整單字
   */
  async playBlending(wordObj, onStepHighlight = null, rateOverride = null) {
    if (!wordObj || !Array.isArray(wordObj.segments)) return;
    this.stopAll();
    await this.unlock();

    const token = ++this._blendToken;
    const useRate = rateOverride || this.rate;
    const stepGapMs = Math.round(280 / useRate);
    const wordGapMs = Math.round(450 / useRate);
    let warnedMissing = false;

    const wait = (ms) => new Promise((r) => setTimeout(r, ms));

    for (let i = 0; i < wordObj.segments.length; i++) {
      if (token !== this._blendToken) return;
      const seg = wordObj.segments[i];
      if (!seg.phonemeId || seg.type === 'silent') continue;

      if (typeof onStepHighlight === 'function') onStepHighlight(i);

      const played = await this.playPhoneme(seg.phonemeId, useRate, { silentToast: warnedMissing });
      if (!played) {
        warnedMissing = true;
        await wait(Math.round(260 / useRate));
      }
      if (token !== this._blendToken) return;
      await wait(stepGapMs);
    }

    if (token !== this._blendToken) return;
    if (typeof onStepHighlight === 'function') onStepHighlight(-1);
    await wait(wordGapMs);

    if (token !== this._blendToken) return;
    if (typeof onStepHighlight === 'function') onStepHighlight('whole');
    await this.playWord(wordObj, useRate);

    if (token === this._blendToken && typeof onStepHighlight === 'function') {
      onStepHighlight(null);
    }
  }

  /** 播放輕柔 UI 回饋音效（correct / wrong / tap） */
  playSfx(type = 'tap') {
    const ctx = this._ensureAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);

      if (type === 'correct') {
        osc.type = 'sine';
        osc.frequency.setValueAtTime(523.25, now);
        osc.frequency.setValueAtTime(659.25, now + 0.085);
        osc.frequency.setValueAtTime(783.99, now + 0.17);
        gain.gain.setValueAtTime(0.11, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
        osc.start(now);
        osc.stop(now + 0.35);
      } else if (type === 'wrong') {
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(220, now);
        osc.frequency.linearRampToValueAtTime(160, now + 0.2);
        gain.gain.setValueAtTime(0.11, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
        osc.start(now);
        osc.stop(now + 0.25);
      } else {
        osc.type = 'sine';
        osc.frequency.setValueAtTime(460, now);
        gain.gain.setValueAtTime(0.05, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
        osc.start(now);
        osc.stop(now + 0.08);
      }
    } catch {
      // Ignore SFX errors
    }
  }

  /** 停止所有進行中的音訊與拼讀排程 */
  stopAll() {
    this._blendToken++;
    for (const src of this.activeSources) {
      try {
        src.stop();
      } catch {
        // Already stopped
      }
    }
    this.activeSources.clear();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore
      }
    }
  }
}
