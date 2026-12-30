/**
 * StorageManager — localStorage 持久化、多班級進度管理與師生換機碼（免後端）
 *
 * 換機碼格式：{TYPE}1-{FLAG}{BASE64URL}-{CHECKSUM4}
 *   TYPE: TCH (老師全部班級) | CLS (單一班級交接/學生範圍派發) | STU (學生個人紀錄)
 *   FLAG: z (deflate-raw 壓縮) | r (未壓縮 UTF-8 降級)
 *   CHECKSUM4: 4 碼 FNV-1a 十六進位校驗碼
 */

const STORAGE_KEY = 'phonics_classroom_v1';
const SCHEMA_VERSION = 1;

function nowTs() {
  return Date.now();
}

function makeId(prefix = 'cls') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

function defaultBookmark() {
  return {
    category: 'short_vowel',
    phonemeId: 'ae',
    spellingFilter: 'ALL',
    wordId: 'cap',
    viewMode: 'card',
    phoneticSystem: 'kk',
    speechRate: 1.0
  };
}

function createClassRecord(name, phonemeCount, overrides = {}) {
  return {
    id: overrides.id || makeId('cls'),
    name: name || '示範班級',
    progress: overrides.progress && overrides.progress.length === phonemeCount
      ? overrides.progress
      : '0'.repeat(phonemeCount),
    note: overrides.note || '',
    bookmark: { ...defaultBookmark(), ...(overrides.bookmark || {}) },
    weakPhonemes: { ...(overrides.weakPhonemes || {}) },
    updatedAt: overrides.updatedAt || nowTs(),
    lastExportedAt: overrides.lastExportedAt || null
  };
}

function fnv1aHex4(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return ((h >>> 0) & 0xffff).toString(16).padStart(4, '0').toUpperCase();
}

function bytesToBase64Url(bytes) {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(b64url) {
  let b64 = b64url.replace(/-/g, '+').replace(/_/g, '/');
  while (b64.length % 4) b64 += '=';
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function compressDeflateRaw(bytes) {
  if (typeof CompressionStream === 'undefined') return null;
  try {
    const cs = new CompressionStream('deflate-raw');
    const writer = cs.writable.getWriter();
    writer.write(bytes);
    writer.close();
    const res = new Response(cs.readable);
    return new Uint8Array(await res.arrayBuffer());
  } catch {
    return null;
  }
}

async function decompressDeflateRaw(bytes) {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('此瀏覽器不支援解壓縮此換機碼，請改用新版瀏覽器或 .json 備份檔。');
  }
  const ds = new DecompressionStream('deflate-raw');
  const writer = ds.writable.getWriter();
  writer.write(bytes);
  writer.close();
  const res = new Response(ds.readable);
  return new Uint8Array(await res.arrayBuffer());
}

export class StorageManager {
  constructor(phonemes) {
    this.phonemes = phonemes;
    this.phonemeIds = phonemes.map(p => p.id);
    this.phonemeIndex = new Map(this.phonemeIds.map((id, idx) => [id, idx]));
    this.data = this._load();
  }

  _defaultState() {
    const first = createClassRecord('示範班級', this.phonemeIds.length, { id: 'cls_default' });
    return {
      schemaVersion: SCHEMA_VERSION,
      role: 'teacher',
      activeClassId: first.id,
      classes: [first],
      student: {
        name: '自學學生',
        phoneticSystem: 'kk',
        speechRate: 1.0,
        stats: {},
        wrongWordIds: [],
        wrongPhonemeIds: [],
        syncedClass: null,
        updatedAt: nowTs(),
        lastExportedAt: null
      }
    };
  }

  _normalizeProgress(str) {
    const n = this.phonemeIds.length;
    if (typeof str !== 'string') return '0'.repeat(n);
    const cleaned = str.replace(/[^012]/g, '');
    if (cleaned.length >= n) return cleaned.slice(0, n);
    return cleaned.padEnd(n, '0');
  }

  _load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return this._defaultState();
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return this._defaultState();

      const def = this._defaultState();
      const classes = Array.isArray(parsed.classes) && parsed.classes.length > 0
        ? parsed.classes.map(c => createClassRecord(c.name, this.phonemeIds.length, {
            ...c,
            progress: this._normalizeProgress(c.progress)
          }))
        : def.classes;

      const activeClassId = classes.some(c => c.id === parsed.activeClassId)
        ? parsed.activeClassId
        : classes[0].id;

      const stu = { ...def.student, ...(parsed.student || {}) };
      if (stu.syncedClass && stu.syncedClass.progress) {
        stu.syncedClass.progress = this._normalizeProgress(stu.syncedClass.progress);
      }

      return {
        schemaVersion: SCHEMA_VERSION,
        role: parsed.role === 'student' ? 'student' : 'teacher',
        activeClassId,
        classes,
        student: stu
      };
    } catch {
      return this._defaultState();
    }
  }

  save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.data));
    } catch {
      // Ignore quota / private browsing storage restrictions
    }
  }

  // ==================== 角色與全域偏好 ====================

  getRole() {
    return this.data.role;
  }

  setRole(role) {
    this.data.role = role === 'student' ? 'student' : 'teacher';
    this.save();
  }

  getActiveClass() {
    return this.data.classes.find(c => c.id === this.data.activeClassId) || this.data.classes[0];
  }

  getClasses() {
    return this.data.classes;
  }

  getStudent() {
    return this.data.student;
  }

  getCurrentPrefs() {
    if (this.data.role === 'teacher') {
      const cls = this.getActiveClass();
      return {
        phoneticSystem: cls.bookmark.phoneticSystem || 'kk',
        speechRate: cls.bookmark.speechRate || 1.0
      };
    }
    return {
      phoneticSystem: this.data.student.phoneticSystem || 'kk',
      speechRate: this.data.student.speechRate || 1.0
    };
  }

  setCurrentPrefs({ phoneticSystem, speechRate }) {
    if (this.data.role === 'teacher') {
      const cls = this.getActiveClass();
      if (phoneticSystem) cls.bookmark.phoneticSystem = phoneticSystem;
      if (speechRate) cls.bookmark.speechRate = speechRate;
      cls.updatedAt = nowTs();
    } else {
      if (phoneticSystem) this.data.student.phoneticSystem = phoneticSystem;
      if (speechRate) this.data.student.speechRate = speechRate;
      this.data.student.updatedAt = nowTs();
    }
    this.save();
  }

  // ==================== 老師多班級管理 ====================

  setActiveClass(classId) {
    if (!this.data.classes.some(c => c.id === classId)) return false;
    this.data.activeClassId = classId;
    this.save();
    return true;
  }

  createClass(name) {
    const clean = (name || '').trim() || `新班級 ${this.data.classes.length + 1}`;
    const cls = createClassRecord(clean, this.phonemeIds.length);
    this.data.classes.push(cls);
    this.data.activeClassId = cls.id;
    this.save();
    return cls;
  }

  renameClass(classId, newName) {
    const cls = this.data.classes.find(c => c.id === classId);
    const clean = (newName || '').trim();
    if (!cls || !clean) return false;
    cls.name = clean;
    cls.updatedAt = nowTs();
    this.save();
    return true;
  }

  duplicateClass(classId) {
    const src = this.data.classes.find(c => c.id === classId);
    if (!src) return null;
    const copy = createClassRecord(`${src.name} (複製)`, this.phonemeIds.length, {
      progress: src.progress,
      note: src.note,
      bookmark: { ...src.bookmark },
      weakPhonemes: { ...src.weakPhonemes }
    });
    this.data.classes.push(copy);
    this.data.activeClassId = copy.id;
    this.save();
    return copy;
  }

  deleteClass(classId) {
    if (this.data.classes.length <= 1) return false;
    const idx = this.data.classes.findIndex(c => c.id === classId);
    if (idx === -1) return false;
    this.data.classes.splice(idx, 1);
    if (this.data.activeClassId === classId) {
      this.data.activeClassId = this.data.classes[0].id;
    }
    this.save();
    return true;
  }

  updateBookmark(partial) {
    const cls = this.getActiveClass();
    cls.bookmark = { ...cls.bookmark, ...partial };
    cls.updatedAt = nowTs();
    this.save();
  }

  updateClassNote(classId, note) {
    const cls = this.data.classes.find(c => c.id === classId) || this.getActiveClass();
    cls.note = String(note || '').slice(0, 240);
    cls.updatedAt = nowTs();
    this.save();
  }

  // ==================== 44 音素教學進度 ====================

  getPhonemeStatus(phonemeId, classObj = null) {
    const idx = this.phonemeIndex.get(phonemeId);
    if (idx === undefined) return 0;
    const target = classObj || (this.data.role === 'teacher' ? this.getActiveClass() : this.data.student.syncedClass);
    if (!target || !target.progress) return 0;
    return parseInt(target.progress[idx] || '0', 10) || 0;
  }

  setPhonemeStatus(phonemeId, status) {
    const idx = this.phonemeIndex.get(phonemeId);
    if (idx === undefined) return;
    const s = Math.max(0, Math.min(2, Number(status) || 0));
    const cls = this.getActiveClass();
    cls.progress = cls.progress.slice(0, idx) + String(s) + cls.progress.slice(idx + 1);
    cls.updatedAt = nowTs();
    this.save();
  }

  cyclePhonemeStatus(phonemeId) {
    const cur = this.getPhonemeStatus(phonemeId, this.getActiveClass());
    const next = (cur + 1) % 3;
    this.setPhonemeStatus(phonemeId, next);
    return next;
  }

  getProgressSummary(classObj = null) {
    const target = classObj || this.getActiveClass();
    const prog = target?.progress || '';
    let done = 0;
    let inProgress = 0;
    for (let i = 0; i < prog.length; i++) {
      if (prog[i] === '2') done++;
      else if (prog[i] === '1') inProgress++;
    }
    return { done, inProgress, total: this.phonemeIds.length };
  }

  /** 取得已教音素清單（狀態為進行中 1 或已教完 2） */
  getTaughtPhonemeIds() {
    const target = this.data.role === 'teacher' ? this.getActiveClass() : this.data.student.syncedClass;
    if (!target || !target.progress) return [];
    const out = [];
    for (let i = 0; i < this.phonemeIds.length; i++) {
      const ch = target.progress[i];
      if (ch === '1' || ch === '2') out.push(this.phonemeIds[i]);
    }
    return out;
  }

  getActiveScopeLabel() {
    if (this.data.role === 'teacher') {
      const cls = this.getActiveClass();
      return cls.name;
    }
    return this.data.student.syncedClass ? this.data.student.syncedClass.name : null;
  }

  // ==================== 練習紀錄與錯題本 ====================

  recordPracticeResult({ phonemeIds = [], wordId = null, hadError = false }) {
    const uniquePids = [...new Set(phonemeIds.filter(id => this.phonemeIndex.has(id)))];
    if (this.data.role === 'teacher') {
      const cls = this.getActiveClass();
      if (hadError) {
        for (const pid of uniquePids) {
          cls.weakPhonemes[pid] = (cls.weakPhonemes[pid] || 0) + 1;
        }
        cls.updatedAt = nowTs();
        this.save();
      }
      return;
    }

    const stu = this.data.student;
    for (const pid of uniquePids) {
      if (!stu.stats[pid]) stu.stats[pid] = { a: 0, c: 0 };
      stu.stats[pid].a += 1;
      if (!hadError) stu.stats[pid].c += 1;
      if (hadError && !stu.wrongPhonemeIds.includes(pid)) {
        stu.wrongPhonemeIds.push(pid);
      }
    }
    if (wordId) {
      if (hadError) {
        if (!stu.wrongWordIds.includes(wordId)) stu.wrongWordIds.push(wordId);
      } else {
        // 答對一次後自動移出個人錯題本
        stu.wrongWordIds = stu.wrongWordIds.filter(id => id !== wordId);
      }
    }
    stu.updatedAt = nowTs();
    this.save();
  }

  getStudentMasterySummary() {
    const stu = this.data.student;
    let totalAttempts = 0;
    let totalCorrect = 0;
    let practicedPhonemes = 0;
    for (const st of Object.values(stu.stats || {})) {
      if (st.a > 0) {
        practicedPhonemes++;
        totalAttempts += st.a;
        totalCorrect += st.c;
      }
    }
    const accuracy = totalAttempts > 0 ? Math.round((totalCorrect / totalAttempts) * 100) : 0;
    return {
      practicedPhonemes,
      totalAttempts,
      accuracy,
      wrongWordsCount: (stu.wrongWordIds || []).length,
      wrongPhonemesCount: (stu.wrongPhonemeIds || []).length
    };
  }

  clearStudentWrongBank() {
    this.data.student.wrongWordIds = [];
    this.data.student.wrongPhonemeIds = [];
    this.data.student.updatedAt = nowTs();
    this.save();
  }

  // ==================== 換機碼編碼 / 解碼 / 匯入 ====================

  _compactClass(cls) {
    return {
      i: cls.id,
      n: cls.name,
      p: cls.progress,
      m: cls.note || '',
      b: [
        cls.bookmark.category,
        cls.bookmark.phonemeId,
        cls.bookmark.spellingFilter,
        cls.bookmark.wordId,
        cls.bookmark.viewMode,
        cls.bookmark.phoneticSystem,
        cls.bookmark.speechRate
      ],
      w: cls.weakPhonemes || {},
      u: cls.updatedAt || nowTs()
    };
  }

  _expandClass(c) {
    const b = Array.isArray(c.b) ? c.b : [];
    return createClassRecord(c.n, this.phonemeIds.length, {
      id: c.i || makeId('cls'),
      progress: this._normalizeProgress(c.p),
      note: c.m || '',
      bookmark: {
        category: b[0] || 'short_vowel',
        phonemeId: b[1] || 'ae',
        spellingFilter: b[2] || 'ALL',
        wordId: b[3] || 'cap',
        viewMode: b[4] || 'card',
        phoneticSystem: b[5] || 'kk',
        speechRate: Number(b[6]) || 1.0
      },
      weakPhonemes: c.w || {},
      updatedAt: c.u || nowTs()
    });
  }

  async encodeTransferCode(kind, classId = null) {
    const ts = nowTs();
    let payload;
    if (kind === 'TCH') {
      payload = {
        v: 1,
        k: 'TCH',
        t: ts,
        a: this.data.activeClassId,
        c: this.data.classes.map(c => this._compactClass(c))
      };
      this.data.classes.forEach(c => { c.lastExportedAt = ts; });
      this.save();
    } else if (kind === 'CLS') {
      const cls = this.data.classes.find(c => c.id === classId) || this.getActiveClass();
      payload = {
        v: 1,
        k: 'CLS',
        t: ts,
        c: this._compactClass(cls)
      };
      cls.lastExportedAt = ts;
      this.save();
    } else if (kind === 'STU') {
      const stu = this.data.student;
      payload = {
        v: 1,
        k: 'STU',
        t: ts,
        s: {
          n: stu.name,
          ps: stu.phoneticSystem,
          sr: stu.speechRate,
          st: stu.stats,
          ww: stu.wrongWordIds,
          wp: stu.wrongPhonemeIds,
          sc: stu.syncedClass ? {
            n: stu.syncedClass.name,
            p: stu.syncedClass.progress,
            m: stu.syncedClass.note || '',
            u: stu.syncedClass.updatedAt || ts
          } : null
        }
      };
      stu.lastExportedAt = ts;
      this.save();
    } else {
      throw new Error('未知的換機碼類型');
    }

    const rawBytes = new TextEncoder().encode(JSON.stringify(payload));
    const compressed = await compressDeflateRaw(rawBytes);
    const useCompressed = compressed && compressed.length < rawBytes.length;
    const flag = useCompressed ? 'z' : 'r';
    const b64 = bytesToBase64Url(useCompressed ? compressed : rawBytes);
    const body = `${kind}1-${flag}${b64}`;
    const check = fnv1aHex4(body);
    return `${body}-${check}`;
  }

  async decodeTransferCode(codeInput) {
    const cleaned = String(codeInput || '').replace(/\s+/g, '');
    const match = cleaned.match(/^(TCH|CLS|STU)1-([zr])([A-Za-z0-9\-_]+)-([A-Fa-f0-9]{4})$/);
    if (!match) {
      throw new Error('換機碼格式不正確，請確認是否完整複製（開頭應為 TCH1-、CLS1- 或 STU1-）。');
    }

    const [, kind, flag, b64, check] = match;
    const body = `${kind}1-${flag}${b64}`;
    const expectedCheck = fnv1aHex4(body);
    if (check.toUpperCase() !== expectedCheck) {
      throw new Error('換機碼校驗失敗（可能有缺字或貼錯），請重新複製整段換機碼。');
    }

    const bytes = base64UrlToBytes(b64);
    const jsonBytes = flag === 'z' ? await decompressDeflateRaw(bytes) : bytes;
    const payload = JSON.parse(new TextDecoder().decode(jsonBytes));

    if (!payload || payload.k !== kind) {
      throw new Error('換機碼內容損毀或類型不符。');
    }

    let summary = '';
    const dateStr = payload.t ? new Date(payload.t).toLocaleString('zh-TW', { hour12: false }) : '未知時間';
    if (kind === 'TCH') {
      const names = (payload.c || []).map(x => x.n).join('、');
      summary = `老師全部班級碼｜共 ${(payload.c || []).length} 個班級（${names}）｜更新於 ${dateStr}`;
    } else if (kind === 'CLS') {
      const prog = this._normalizeProgress(payload.c?.p || '');
      const taught = [...prog].filter(ch => ch === '1' || ch === '2').length;
      summary = `單一班級進度碼｜班級「${payload.c?.n || '未命名'}」｜已標記 ${taught}/44 音素｜更新於 ${dateStr}`;
    } else {
      const ww = (payload.s?.ww || []).length;
      const practiced = Object.keys(payload.s?.st || {}).length;
      summary = `學生個人換機碼｜已練習 ${practiced} 個音素、錯題本 ${ww} 字｜更新於 ${dateStr}`;
    }

    return { kind, payload, summary };
  }

  applyTransferImport(decoded, mode = 'merge') {
    const { kind, payload } = decoded;

    if (kind === 'TCH') {
      const incoming = (payload.c || []).map(c => this._expandClass(c));
      if (incoming.length === 0) throw new Error('換機碼內沒有班級資料。');

      if (mode === 'overwrite') {
        this.data.classes = incoming;
        this.data.activeClassId = incoming.some(c => c.id === payload.a) ? payload.a : incoming[0].id;
      } else {
        for (const inc of incoming) {
          const existingIdx = this.data.classes.findIndex(c => c.id === inc.id || c.name === inc.name);
          if (existingIdx !== -1) {
            const cur = this.data.classes[existingIdx];
            if ((inc.updatedAt || 0) >= (cur.updatedAt || 0)) {
              this.data.classes[existingIdx] = { ...inc, id: cur.id };
            }
          } else {
            this.data.classes.push(inc);
          }
        }
      }
      this.data.role = 'teacher';
      this.save();
      return `已${mode === 'overwrite' ? '覆蓋' : '合併'}匯入 ${incoming.length} 個班級進度！`;
    }

    if (kind === 'CLS') {
      const cls = this._expandClass(payload.c);
      if (this.data.role === 'student' && mode !== 'as_teacher') {
        this.data.student.syncedClass = {
          name: cls.name,
          progress: cls.progress,
          note: cls.note,
          updatedAt: cls.updatedAt
        };
        this.data.student.updatedAt = nowTs();
        this.save();
        return `已同步「${cls.name}」的已教音素範圍！現在可在練習區選擇「本班已教音素」。`;
      }

      const existingIdx = this.data.classes.findIndex(c => c.id === cls.id || c.name === cls.name);
      if (existingIdx !== -1 && mode === 'overwrite') {
        this.data.classes[existingIdx] = { ...cls, id: this.data.classes[existingIdx].id };
        this.data.activeClassId = this.data.classes[existingIdx].id;
      } else if (existingIdx !== -1) {
        const copy = { ...cls, id: makeId('cls'), name: `${cls.name} (匯入)` };
        this.data.classes.push(copy);
        this.data.activeClassId = copy.id;
      } else {
        this.data.classes.push(cls);
        this.data.activeClassId = cls.id;
      }
      this.data.role = 'teacher';
      this.save();
      return `已匯入班級「${cls.name}」的教學進度！`;
    }

    if (kind === 'STU') {
      const s = payload.s || {};
      const stu = this.data.student;
      if (mode === 'overwrite') {
        stu.name = s.n || stu.name;
        stu.phoneticSystem = s.ps || 'kk';
        stu.speechRate = Number(s.sr) || 1.0;
        stu.stats = s.st || {};
        stu.wrongWordIds = Array.isArray(s.ww) ? s.ww : [];
        stu.wrongPhonemeIds = Array.isArray(s.wp) ? s.wp : [];
        stu.syncedClass = s.sc ? {
          name: s.sc.n,
          progress: this._normalizeProgress(s.sc.p),
          note: s.sc.m || '',
          updatedAt: s.sc.u || nowTs()
        } : null;
      } else {
        for (const [pid, st] of Object.entries(s.st || {})) {
          if (!stu.stats[pid]) stu.stats[pid] = { a: 0, c: 0 };
          stu.stats[pid].a += st.a || 0;
          stu.stats[pid].c += st.c || 0;
        }
        stu.wrongWordIds = [...new Set([...(stu.wrongWordIds || []), ...(s.ww || [])])];
        stu.wrongPhonemeIds = [...new Set([...(stu.wrongPhonemeIds || []), ...(s.wp || [])])];
        if (s.sc) {
          stu.syncedClass = {
            name: s.sc.n,
            progress: this._normalizeProgress(s.sc.p),
            note: s.sc.m || '',
            updatedAt: s.sc.u || nowTs()
          };
        }
      }
      stu.updatedAt = nowTs();
      this.data.role = 'student';
      this.save();
      return `已${mode === 'overwrite' ? '覆蓋' : '合併'}還原學生學習紀錄與錯題本！`;
    }

    throw new Error('不支援的匯入類型');
  }

  exportJsonBackup() {
    const ts = nowTs();
    this.data.classes.forEach(c => { c.lastExportedAt = ts; });
    this.data.student.lastExportedAt = ts;
    this.save();
    return JSON.stringify(this.data, null, 2);
  }

  importJsonBackup(jsonText) {
    const parsed = JSON.parse(jsonText);
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.classes)) {
      throw new Error('備份檔格式不正確。');
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(parsed));
    this.data = this._load();
    this.save();
    return `已從 JSON 備份還原 ${this.data.classes.length} 個班級與學生紀錄！`;
  }

  async buildClassShareUrl(classId = null) {
    const code = await this.encodeTransferCode('CLS', classId);
    const base = `${window.location.origin}${window.location.pathname}`;
    return `${base}#cls=${encodeURIComponent(code)}`;
  }

  static extractHashClassCode() {
    const hash = window.location.hash || '';
    const match = hash.match(/^#cls=(.+)$/);
    return match ? decodeURIComponent(match[1]) : null;
  }
}
