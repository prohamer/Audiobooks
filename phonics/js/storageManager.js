/**
 * StorageManager — 本機 40 人使用者紀錄庫、登入比對（班級＋座號＋姓名）、遊客模式、
 * 老師多班級進度、三區學習歷程、6 關 300 字測驗與師生換機碼（純前端免後端）
 *
 * 設計規範：
 * - 學生本機紀錄庫最多保留 40 位使用者（LRU 自動淘汰最久未登入者）；遊客共用 1 筆獨立紀錄不計入上限。
 * - 學生需「班級＋座號＋姓名」三欄吻合才載入對應紀錄（自動正規化空白、全形字、座號前導零與尾端「班」字）。
 * - 匯入學生 .json / STU1 換機碼只寫入本機紀錄庫，不會直接開啟切換；匯出只匯出單一使用者。
 * - 本機紀錄庫開放查詢清單與單人匯出，但不提供點擊直接登入。
 */

const STORAGE_KEY = 'phonics_classroom_v1';
const SESSION_KEY = 'phonics_classroom_session_v1';
const SCHEMA_VERSION = 3;
const MAX_STUDENTS = 40;
const EXAM_STAGE_COUNT = 6;
const EXAM_STAGE_SIZE = 50;

function nowTs() {
  return Date.now();
}

function makeId(prefix = 'cls') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

/** 全形英數空白轉半形 */
function toHalfWidth(str) {
  return String(str || '')
    .replace(/\u3000/g, ' ')
    .replace(/[\uff01-\uff5e]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xfee0));
}

/** 標準化學生三欄身分，避免全形數字、前導零(05/5)或有無「班」字導致找不到紀錄 */
export function normalizeIdentity(className, seatNo, studentName) {
  const rawClass = toHalfWidth(className).trim().replace(/\s+/g, '');
  const normClass = rawClass.replace(/班$/u, '');
  const rawSeat = toHalfWidth(seatNo).trim().replace(/\s+/g, '').replace(/號$/u, '');
  const normSeat = /^\d+$/.test(rawSeat) ? String(parseInt(rawSeat, 10)) : rawSeat;
  const normName = toHalfWidth(studentName).trim().replace(/\s+/g, '');

  const displayClass = normClass ? (/班$/u.test(normClass) ? normClass : `${normClass}班`) : '';
  const key = `${normClass.toLowerCase()}::${normSeat.toLowerCase()}::${normName.toLowerCase()}`;

  return {
    key,
    className: normClass,
    displayClass,
    seatNo: normSeat,
    studentName: normName,
    valid: Boolean(normClass && normSeat && normName)
  };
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

function defaultTeachingUsage(phonemeCount) {
  return {
    explored: '0'.repeat(phonemeCount),
    heardWords: [],
    blendCount: 0
  };
}

function defaultPracticeUsage() {
  return {
    roundsCompleted: 0,
    questionsSolved: 0,
    firstTryCorrect: 0
  };
}

function defaultExamStages() {
  return Array.from({ length: EXAM_STAGE_COUNT }, () => ({
    answers: '.'.repeat(EXAM_STAGE_SIZE),
    completedAt: null
  }));
}

function normalizeBitString(str, len, allowedRe, fillChar) {
  if (typeof str !== 'string') return fillChar.repeat(len);
  const cleaned = str.replace(allowedRe, '');
  if (cleaned.length >= len) return cleaned.slice(0, len);
  return cleaned.padEnd(len, fillChar);
}

function normalizeTeachingUsage(raw, phonemeCount) {
  const def = defaultTeachingUsage(phonemeCount);
  if (!raw || typeof raw !== 'object') return def;
  return {
    explored: normalizeBitString(raw.explored, phonemeCount, /[^01]/g, '0'),
    heardWords: Array.isArray(raw.heardWords) ? [...new Set(raw.heardWords.filter(Boolean))] : [],
    blendCount: Math.max(0, Number(raw.blendCount) || 0)
  };
}

function normalizePracticeUsage(raw) {
  const def = defaultPracticeUsage();
  if (!raw || typeof raw !== 'object') return def;
  return {
    roundsCompleted: Math.max(0, Number(raw.roundsCompleted) || 0),
    questionsSolved: Math.max(0, Number(raw.questionsSolved) || 0),
    firstTryCorrect: Math.max(0, Number(raw.firstTryCorrect) || 0)
  };
}

function normalizeExamStages(raw) {
  const def = defaultExamStages();
  if (!Array.isArray(raw)) return def;
  return def.map((fallback, idx) => {
    const item = raw[idx];
    if (!item || typeof item !== 'object') return fallback;
    return {
      answers: normalizeBitString(item.answers, EXAM_STAGE_SIZE, /[^.12]/g, '.'),
      completedAt: item.completedAt || null
    };
  });
}

function createStudentProfile(identity, phonemeCount, overrides = {}) {
  const ts = nowTs();
  return {
    key: identity.key,
    isGuest: false,
    className: identity.className,
    seatNo: identity.seatNo,
    studentName: identity.studentName,
    phoneticSystem: overrides.phoneticSystem === 'ipa' ? 'ipa' : 'kk',
    speechRate: Number(overrides.speechRate) === 0.75 ? 0.75 : 1.0,
    stats: overrides.stats && typeof overrides.stats === 'object' ? { ...overrides.stats } : {},
    wrongWordIds: Array.isArray(overrides.wrongWordIds) ? [...new Set(overrides.wrongWordIds)] : [],
    wrongPhonemeIds: Array.isArray(overrides.wrongPhonemeIds) ? [...new Set(overrides.wrongPhonemeIds)] : [],
    syncedClass: overrides.syncedClass || null,
    teachingUsage: normalizeTeachingUsage(overrides.teachingUsage, phonemeCount),
    practiceUsage: normalizePracticeUsage(overrides.practiceUsage),
    examStages: normalizeExamStages(overrides.examStages),
    teacherNote: String(overrides.teacherNote || ''),
    updatedAt: overrides.updatedAt || ts,
    lastActiveAt: overrides.lastActiveAt || ts,
    lastExportedAt: overrides.lastExportedAt || null
  };
}

function createGuestProfile(phonemeCount, overrides = {}) {
  const ts = nowTs();
  return {
    key: '__guest__',
    isGuest: true,
    className: '',
    seatNo: '',
    studentName: '遊客',
    phoneticSystem: overrides.phoneticSystem === 'ipa' ? 'ipa' : 'kk',
    speechRate: Number(overrides.speechRate) === 0.75 ? 0.75 : 1.0,
    stats: overrides.stats && typeof overrides.stats === 'object' ? { ...overrides.stats } : {},
    wrongWordIds: Array.isArray(overrides.wrongWordIds) ? [...new Set(overrides.wrongWordIds)] : [],
    wrongPhonemeIds: Array.isArray(overrides.wrongPhonemeIds) ? [...new Set(overrides.wrongPhonemeIds)] : [],
    syncedClass: overrides.syncedClass || null,
    teachingUsage: normalizeTeachingUsage(overrides.teachingUsage, phonemeCount),
    practiceUsage: normalizePracticeUsage(overrides.practiceUsage),
    examStages: normalizeExamStages(overrides.examStages),
    teacherNote: String(overrides.teacherNote || ''),
    updatedAt: overrides.updatedAt || ts,
    lastActiveAt: overrides.lastActiveAt || ts,
    lastExportedAt: overrides.lastExportedAt || null
  };
}

function createClassRecord(name, phonemeCount, overrides = {}) {
  return {
    id: overrides.id || makeId('cls'),
    name: name || '示範班級',
    progress: normalizeBitString(overrides.progress, phonemeCount, /[^012]/g, '0'),
    note: overrides.note || '',
    bookmark: { ...defaultBookmark(), ...(overrides.bookmark || {}) },
    weakPhonemes: { ...(overrides.weakPhonemes || {}) },
    teachingUsage: normalizeTeachingUsage(overrides.teachingUsage, phonemeCount),
    practiceUsage: normalizePracticeUsage(overrides.practiceUsage),
    examStages: normalizeExamStages(overrides.examStages),
    teacherNote: String(overrides.teacherNote || overrides.certProfile?.teacherNote || ''),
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
    this.session = this._loadSession();
  }

  _defaultState() {
    const n = this.phonemeIds.length;
    const first = createClassRecord('示範班級', n, { id: 'cls_default' });
    return {
      schemaVersion: SCHEMA_VERSION,
      activeClassId: first.id,
      classes: [first],
      students: [],
      guest: createGuestProfile(n)
    };
  }

  _normalizeProgress(str) {
    return normalizeBitString(str, this.phonemeIds.length, /[^012]/g, '0');
  }

  _load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return this._defaultState();
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return this._defaultState();

      const n = this.phonemeIds.length;
      const def = this._defaultState();

      const classes = Array.isArray(parsed.classes) && parsed.classes.length > 0
        ? parsed.classes.map(c => createClassRecord(c.name, n, c))
        : def.classes;

      const activeClassId = classes.some(c => c.id === parsed.activeClassId)
        ? parsed.activeClassId
        : classes[0].id;

      // 向下相容舊版 v1/v2 的 parsed.student
      let guest = createGuestProfile(n, parsed.guest || {});
      const students = [];
      if (Array.isArray(parsed.students)) {
        for (const s of parsed.students) {
          const id = normalizeIdentity(s.className, s.seatNo, s.studentName);
          if (!id.valid) continue;
          const prof = createStudentProfile(id, n, s);
          if (prof.syncedClass?.progress) {
            prof.syncedClass.progress = this._normalizeProgress(prof.syncedClass.progress);
          }
          students.push(prof);
        }
      } else if (parsed.student && typeof parsed.student === 'object') {
        // 舊版單一 student 資料保留至 guest，避免升級後遺失練習紀錄
        guest = createGuestProfile(n, {
          ...parsed.student,
          teacherNote: parsed.student.certProfile?.teacherNote || ''
        });
      }

      if (guest.syncedClass?.progress) {
        guest.syncedClass.progress = this._normalizeProgress(guest.syncedClass.progress);
      }

      return {
        schemaVersion: SCHEMA_VERSION,
        activeClassId,
        classes,
        students: students.slice(0, MAX_STUDENTS),
        guest
      };
    } catch {
      return this._defaultState();
    }
  }

  _loadSession() {
    try {
      const raw = sessionStorage.getItem(SESSION_KEY);
      if (!raw) return null;
      const s = JSON.parse(raw);
      if (!s || typeof s !== 'object') return null;
      if (s.mode === 'teacher') return { mode: 'teacher' };
      if (s.mode === 'guest') return { mode: 'guest' };
      if (s.mode === 'student' && s.studentKey) {
        const exists = this.data.students.some(st => st.key === s.studentKey);
        if (exists) return { mode: 'student', studentKey: s.studentKey };
      }
      return null;
    } catch {
      return null;
    }
  }

  _saveSession() {
    try {
      if (!this.session) {
        sessionStorage.removeItem(SESSION_KEY);
      } else {
        sessionStorage.setItem(SESSION_KEY, JSON.stringify(this.session));
      }
    } catch {
      // Ignore sessionStorage restrictions
    }
  }

  save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.data));
    } catch {
      // Ignore quota / private browsing restrictions
    }
  }

  // ==================== 登入、登出與 40 人紀錄庫 ====================

  hasActiveSession() {
    return this.session !== null;
  }

  getAuthMode() {
    return this.session?.mode || 'guest';
  }

  /** 對外維持 'teacher' | 'student' 語意（guest 屬於學生體驗模式） */
  getRole() {
    return this.session?.mode === 'teacher' ? 'teacher' : 'student';
  }

  isGuest() {
    return !this.session || this.session.mode === 'guest';
  }

  isTeacher() {
    return this.session?.mode === 'teacher';
  }

  isLoggedInStudent() {
    return this.session?.mode === 'student';
  }

  findStudent(className, seatNo, studentName) {
    const id = normalizeIdentity(className, seatNo, studentName);
    if (!id.valid) return null;
    return this.data.students.find(st => st.key === id.key) || null;
  }

  _enforceVaultCap() {
    if (this.data.students.length <= MAX_STUDENTS) return;
    // LRU：依 lastActiveAt 由新到舊排序，淘汰最久未使用的紀錄
    this.data.students.sort((a, b) => (b.lastActiveAt || b.updatedAt || 0) - (a.lastActiveAt || a.updatedAt || 0));
    this.data.students = this.data.students.slice(0, MAX_STUDENTS);
  }

  loginStudent(className, seatNo, studentName) {
    const id = normalizeIdentity(className, seatNo, studentName);
    if (!id.valid) {
      throw new Error('請完整輸入班級、座號與姓名。');
    }
    let prof = this.data.students.find(st => st.key === id.key);
    let created = false;
    if (!prof) {
      prof = createStudentProfile(id, this.phonemeIds.length);
      this.data.students.unshift(prof);
      this._enforceVaultCap();
      created = true;
    } else {
      prof.lastActiveAt = nowTs();
    }
    this.session = { mode: 'student', studentKey: prof.key };
    this.save();
    this._saveSession();
    return { profile: prof, created };
  }

  loginGuest() {
    this.data.guest.lastActiveAt = nowTs();
    this.session = { mode: 'guest' };
    this.save();
    this._saveSession();
    return this.data.guest;
  }

  loginTeacher() {
    this.session = { mode: 'teacher' };
    this._saveSession();
    return this.getActiveClass();
  }

  logout() {
    this.session = null;
    this._saveSession();
  }

  getCurrentStudentProfile() {
    if (this.session?.mode === 'student' && this.session.studentKey) {
      const found = this.data.students.find(st => st.key === this.session.studentKey);
      if (found) return found;
    }
    return this.data.guest;
  }

  getStudent() {
    return this.getCurrentStudentProfile();
  }

  _activeProfile() {
    return this.isTeacher() ? this.getActiveClass() : this.getCurrentStudentProfile();
  }

  getCurrentIdentity() {
    if (this.isTeacher()) {
      const cls = this.getActiveClass();
      return {
        mode: 'teacher',
        isGuest: false,
        className: cls.name,
        displayClass: cls.name,
        seatNo: '',
        studentName: '授課教師',
        badgeText: `👨‍🏫 ${cls.name}`
      };
    }
    if (this.isLoggedInStudent()) {
      const stu = this.getCurrentStudentProfile();
      const displayClass = /班$/u.test(stu.className) ? stu.className : `${stu.className}班`;
      return {
        mode: 'student',
        isGuest: false,
        className: stu.className,
        displayClass,
        seatNo: stu.seatNo,
        studentName: stu.studentName,
        badgeText: `🎓 ${displayClass} ${stu.seatNo}號 ${stu.studentName}`
      };
    }
    return {
      mode: 'guest',
      isGuest: true,
      className: '',
      displayClass: '遊客模式',
      seatNo: '',
      studentName: '遊客',
      badgeText: '👤 遊客模式'
    };
  }

  /** 取得本機紀錄庫清單（供查詢與單筆匯出，最多 40 位學生） */
  getStudentVaultList() {
    return [...this.data.students]
      .sort((a, b) => (b.lastActiveAt || b.updatedAt || 0) - (a.lastActiveAt || a.updatedAt || 0))
      .map(stu => {
        const stages = stu.examStages.map((st, idx) => this._summarizeExamStage(st, idx));
        const completedStages = stages.filter(r => r.completed).length;
        const totalScore = stages.reduce((sum, r) => sum + r.score, 0);
        const totalDone = stages.reduce((sum, r) => sum + r.done, 0);
        const displayClass = /班$/u.test(stu.className) ? stu.className : `${stu.className}班`;
        return {
          key: stu.key,
          className: stu.className,
          displayClass,
          seatNo: stu.seatNo,
          studentName: stu.studentName,
          practiceSolved: stu.practiceUsage?.questionsSolved || 0,
          completedStages,
          totalScore,
          totalDone,
          updatedAt: stu.updatedAt || stu.lastActiveAt || 0
        };
      });
  }

  getVaultCapacity() {
    return { count: this.data.students.length, max: MAX_STUDENTS };
  }

  // ==================== 全域偏好 ====================

  getCurrentPrefs() {
    if (this.isTeacher()) {
      const cls = this.getActiveClass();
      return {
        phoneticSystem: cls.bookmark.phoneticSystem || 'kk',
        speechRate: cls.bookmark.speechRate || 1.0
      };
    }
    const stu = this.getCurrentStudentProfile();
    return {
      phoneticSystem: stu.phoneticSystem || 'kk',
      speechRate: stu.speechRate || 1.0
    };
  }

  setCurrentPrefs({ phoneticSystem, speechRate }) {
    if (this.isTeacher()) {
      const cls = this.getActiveClass();
      if (phoneticSystem) cls.bookmark.phoneticSystem = phoneticSystem;
      if (speechRate) cls.bookmark.speechRate = speechRate;
      cls.updatedAt = nowTs();
    } else {
      const stu = this.getCurrentStudentProfile();
      if (phoneticSystem) stu.phoneticSystem = phoneticSystem;
      if (speechRate) stu.speechRate = speechRate;
      stu.updatedAt = nowTs();
    }
    this.save();
  }

  // ==================== 老師多班級管理 ====================

  getActiveClass() {
    return this.data.classes.find(c => c.id === this.data.activeClassId) || this.data.classes[0];
  }

  getClasses() {
    return this.data.classes;
  }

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
      weakPhonemes: { ...src.weakPhonemes },
      teachingUsage: {
        explored: src.teachingUsage.explored,
        heardWords: [...src.teachingUsage.heardWords],
        blendCount: src.teachingUsage.blendCount
      },
      practiceUsage: { ...src.practiceUsage },
      examStages: src.examStages.map(st => ({ ...st }))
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
    const target = classObj || (this.isTeacher() ? this.getActiveClass() : this.getCurrentStudentProfile().syncedClass);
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

  getTaughtPhonemeIds() {
    const target = this.isTeacher() ? this.getActiveClass() : this.getCurrentStudentProfile().syncedClass;
    if (!target || !target.progress) return [];
    const out = [];
    for (let i = 0; i < this.phonemeIds.length; i++) {
      const ch = target.progress[i];
      if (ch === '1' || ch === '2') out.push(this.phonemeIds[i]);
    }
    return out;
  }

  getActiveScopeLabel() {
    if (this.isTeacher()) return this.getActiveClass().name;
    const sc = this.getCurrentStudentProfile().syncedClass;
    return sc ? sc.name : null;
  }

  // ==================== 三區使用紀錄（教學區 / 練習區 / 測驗區） ====================

  recordTeachingActivity({ phonemeId = null, wordId = null, blended = false } = {}) {
    if (!this.hasActiveSession()) return;
    const prof = this._activeProfile();
    const tu = prof.teachingUsage;
    let changed = false;

    if (phonemeId && this.phonemeIndex.has(phonemeId)) {
      const idx = this.phonemeIndex.get(phonemeId);
      if (tu.explored[idx] !== '1') {
        tu.explored = tu.explored.slice(0, idx) + '1' + tu.explored.slice(idx + 1);
        changed = true;
      }
    }
    if (wordId && !tu.heardWords.includes(wordId)) {
      tu.heardWords.push(wordId);
      changed = true;
    }
    if (blended) {
      tu.blendCount += 1;
      changed = true;
    }
    if (changed) {
      prof.updatedAt = nowTs();
      if (!this.isTeacher()) prof.lastActiveAt = prof.updatedAt;
      this.save();
    }
  }

  getTeachingUsageSummary() {
    const prof = this._activeProfile();
    const tu = prof.teachingUsage;
    let exploredCount = 0;
    for (let i = 0; i < tu.explored.length; i++) {
      if (tu.explored[i] === '1') exploredCount++;
    }
    if (this.isTeacher()) {
      const prog = prof.progress || '';
      let unionCount = 0;
      for (let i = 0; i < this.phonemeIds.length; i++) {
        if (tu.explored[i] === '1' || prog[i] === '1' || prog[i] === '2') unionCount++;
      }
      exploredCount = unionCount;
    }
    return {
      exploredPhonemes: exploredCount,
      totalPhonemes: this.phonemeIds.length,
      heardWordsCount: tu.heardWords.length,
      blendCount: tu.blendCount
    };
  }

  recordPracticeResult({ phonemeIds = [], wordId = null, hadError = false, solvedNow = false }) {
    if (!this.hasActiveSession()) return;
    const uniquePids = [...new Set(phonemeIds.filter(id => this.phonemeIndex.has(id)))];
    const prof = this._activeProfile();

    if (solvedNow) {
      prof.practiceUsage.questionsSolved += 1;
      if (!hadError) prof.practiceUsage.firstTryCorrect += 1;
    }

    if (this.isTeacher()) {
      const cls = this.getActiveClass();
      if (hadError) {
        for (const pid of uniquePids) {
          cls.weakPhonemes[pid] = (cls.weakPhonemes[pid] || 0) + 1;
        }
      }
      cls.updatedAt = nowTs();
      this.save();
      return;
    }

    const stu = this.getCurrentStudentProfile();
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
        stu.wrongWordIds = stu.wrongWordIds.filter(id => id !== wordId);
      }
    }
    stu.updatedAt = nowTs();
    stu.lastActiveAt = stu.updatedAt;
    this.save();
  }

  recordPracticeRoundComplete() {
    if (!this.hasActiveSession()) return;
    const prof = this._activeProfile();
    prof.practiceUsage.roundsCompleted += 1;
    prof.updatedAt = nowTs();
    if (!this.isTeacher()) prof.lastActiveAt = prof.updatedAt;
    this.save();
  }

  getPracticeUsageSummary() {
    const prof = this._activeProfile();
    const pu = prof.practiceUsage;
    const accuracy = pu.questionsSolved > 0
      ? Math.round((pu.firstTryCorrect / pu.questionsSolved) * 100)
      : 0;
    return {
      roundsCompleted: pu.roundsCompleted,
      questionsSolved: pu.questionsSolved,
      firstTryCorrect: pu.firstTryCorrect,
      accuracy
    };
  }

  getStudentMasterySummary() {
    const stu = this.getCurrentStudentProfile();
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
    const stu = this.getCurrentStudentProfile();
    stu.wrongWordIds = [];
    stu.wrongPhonemeIds = [];
    stu.updatedAt = nowTs();
    this.save();
  }

  // ==================== 6 關 300 字進階測驗紀錄 ====================

  getExamStageRecord(stageIdx) {
    const prof = this._activeProfile();
    const st = prof.examStages[stageIdx] || { answers: '.'.repeat(EXAM_STAGE_SIZE), completedAt: null };
    return this._summarizeExamStage(st, stageIdx);
  }

  getAllExamStageRecords() {
    const prof = this._activeProfile();
    return prof.examStages.map((st, idx) => this._summarizeExamStage(st, idx));
  }

  _summarizeExamStage(st, stageIdx) {
    const ans = st.answers || '.'.repeat(EXAM_STAGE_SIZE);
    let done = 0;
    let score = 0;
    let firstTry = 0;
    let corrected = 0;
    let nextIdx = -1;

    for (let i = 0; i < EXAM_STAGE_SIZE; i++) {
      const ch = ans[i] || '.';
      if (ch === '2') {
        done++;
        firstTry++;
        score += 2;
      } else if (ch === '1') {
        done++;
        corrected++;
        score += 1;
      } else if (nextIdx === -1) {
        nextIdx = i;
      }
    }
    return {
      stageIndex: stageIdx,
      answers: ans,
      done,
      total: EXAM_STAGE_SIZE,
      score,
      maxScore: EXAM_STAGE_SIZE * 2,
      firstTry,
      corrected,
      completed: done >= EXAM_STAGE_SIZE,
      nextIndex: nextIdx === -1 ? 0 : nextIdx,
      completedAt: st.completedAt || null
    };
  }

  recordExamAnswer(stageIdx, questionIdx, points) {
    if (!this.hasActiveSession()) return null;
    if (stageIdx < 0 || stageIdx >= EXAM_STAGE_COUNT) return null;
    if (questionIdx < 0 || questionIdx >= EXAM_STAGE_SIZE) return null;
    const prof = this._activeProfile();
    const st = prof.examStages[stageIdx];
    const ch = points >= 2 ? '2' : '1';
    st.answers = st.answers.slice(0, questionIdx) + ch + st.answers.slice(questionIdx + 1);

    const summary = this._summarizeExamStage(st, stageIdx);
    if (summary.completed && !st.completedAt) {
      st.completedAt = nowTs();
    }
    prof.updatedAt = nowTs();
    if (!this.isTeacher()) prof.lastActiveAt = prof.updatedAt;
    this.save();
    return summary;
  }

  resetExamStage(stageIdx) {
    if (stageIdx < 0 || stageIdx >= EXAM_STAGE_COUNT) return;
    const prof = this._activeProfile();
    prof.examStages[stageIdx] = {
      answers: '.'.repeat(EXAM_STAGE_SIZE),
      completedAt: null
    };
    prof.updatedAt = nowTs();
    this.save();
  }

  getTeacherNoteForCert() {
    return this._activeProfile().teacherNote || '';
  }

  setTeacherNoteForCert(note) {
    const prof = this._activeProfile();
    prof.teacherNote = String(note || '').slice(0, 240);
    prof.updatedAt = nowTs();
    this.save();
  }

  // ==================== 換機碼與 JSON 匯出／匯入 ====================

  _compactTeachingUsage(tu) {
    return { e: tu.explored, w: tu.heardWords.length, b: tu.blendCount };
  }

  _expandTeachingUsage(c) {
    if (!c) return defaultTeachingUsage(this.phonemeIds.length);
    return {
      explored: normalizeBitString(c.e, this.phonemeIds.length, /[^01]/g, '0'),
      heardWords: Array.from({ length: Math.max(0, Number(c.w) || 0) }, (_, i) => `w${i}`),
      blendCount: Math.max(0, Number(c.b) || 0)
    };
  }

  _compactPracticeUsage(pu) {
    return [pu.roundsCompleted, pu.questionsSolved, pu.firstTryCorrect];
  }

  _expandPracticeUsage(arr) {
    if (!Array.isArray(arr)) return defaultPracticeUsage();
    return {
      roundsCompleted: Math.max(0, Number(arr[0]) || 0),
      questionsSolved: Math.max(0, Number(arr[1]) || 0),
      firstTryCorrect: Math.max(0, Number(arr[2]) || 0)
    };
  }

  _compactExamStages(stages) {
    return stages.map(st => [st.answers, st.completedAt || 0]);
  }

  _expandExamStages(arr) {
    if (!Array.isArray(arr)) return defaultExamStages();
    return Array.from({ length: EXAM_STAGE_COUNT }, (_, idx) => {
      const item = arr[idx];
      if (!Array.isArray(item)) return { answers: '.'.repeat(EXAM_STAGE_SIZE), completedAt: null };
      return {
        answers: normalizeBitString(item[0], EXAM_STAGE_SIZE, /[^.12]/g, '.'),
        completedAt: item[1] ? Number(item[1]) : null
      };
    });
  }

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
      tu: this._compactTeachingUsage(cls.teachingUsage),
      pu: this._compactPracticeUsage(cls.practiceUsage),
      ex: this._compactExamStages(cls.examStages),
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
      teachingUsage: this._expandTeachingUsage(c.tu),
      practiceUsage: this._expandPracticeUsage(c.pu),
      examStages: this._expandExamStages(c.ex),
      updatedAt: c.u || nowTs()
    });
  }

  _mergeExamStages(localStages, incomingStages) {
    return localStages.map((loc, idx) => {
      const inc = incomingStages[idx];
      if (!inc) return loc;
      const locSum = this._summarizeExamStage(loc, idx);
      const incSum = this._summarizeExamStage(inc, idx);
      if (incSum.done > locSum.done || (incSum.done === locSum.done && incSum.score > locSum.score)) {
        return inc;
      }
      return loc;
    });
  }

  _mergeStudentIntoTarget(target, incoming, mode = 'merge') {
    if (mode === 'overwrite') {
      target.phoneticSystem = incoming.phoneticSystem || 'kk';
      target.speechRate = Number(incoming.speechRate) === 0.75 ? 0.75 : 1.0;
      target.stats = incoming.stats || {};
      target.wrongWordIds = [...(incoming.wrongWordIds || [])];
      target.wrongPhonemeIds = [...(incoming.wrongPhonemeIds || [])];
      target.teachingUsage = normalizeTeachingUsage(incoming.teachingUsage, this.phonemeIds.length);
      target.practiceUsage = normalizePracticeUsage(incoming.practiceUsage);
      target.examStages = normalizeExamStages(incoming.examStages);
      target.teacherNote = incoming.teacherNote || '';
      if (incoming.syncedClass) {
        target.syncedClass = {
          ...incoming.syncedClass,
          progress: this._normalizeProgress(incoming.syncedClass.progress)
        };
      }
    } else {
      for (const [pid, st] of Object.entries(incoming.stats || {})) {
        if (!target.stats[pid]) target.stats[pid] = { a: 0, c: 0 };
        target.stats[pid].a += st.a || 0;
        target.stats[pid].c += st.c || 0;
      }
      target.wrongWordIds = [...new Set([...(target.wrongWordIds || []), ...(incoming.wrongWordIds || [])])];
      target.wrongPhonemeIds = [...new Set([...(target.wrongPhonemeIds || []), ...(incoming.wrongPhonemeIds || [])])];

      const incTu = normalizeTeachingUsage(incoming.teachingUsage, this.phonemeIds.length);
      let mergedExp = '';
      for (let i = 0; i < this.phonemeIds.length; i++) {
        mergedExp += (target.teachingUsage.explored[i] === '1' || incTu.explored[i] === '1') ? '1' : '0';
      }
      target.teachingUsage.explored = mergedExp;
      target.teachingUsage.blendCount = Math.max(target.teachingUsage.blendCount, incTu.blendCount);
      if (incTu.heardWords.length > target.teachingUsage.heardWords.length) {
        target.teachingUsage.heardWords = incTu.heardWords;
      }

      const incPu = normalizePracticeUsage(incoming.practiceUsage);
      target.practiceUsage.roundsCompleted = Math.max(target.practiceUsage.roundsCompleted, incPu.roundsCompleted);
      target.practiceUsage.questionsSolved = Math.max(target.practiceUsage.questionsSolved, incPu.questionsSolved);
      target.practiceUsage.firstTryCorrect = Math.max(target.practiceUsage.firstTryCorrect, incPu.firstTryCorrect);
      target.examStages = this._mergeExamStages(target.examStages, normalizeExamStages(incoming.examStages));
      if (incoming.teacherNote && !target.teacherNote) target.teacherNote = incoming.teacherNote;
      if (incoming.syncedClass) {
        target.syncedClass = {
          ...incoming.syncedClass,
          progress: this._normalizeProgress(incoming.syncedClass.progress)
        };
      }
    }
    target.updatedAt = nowTs();
    target.lastActiveAt = target.updatedAt;
  }

  /** 將單一使用者紀錄寫入本機紀錄庫（絕不自動登入或切換目前使用者） */
  _upsertStudentToVault(incomingProfile, mode = 'merge') {
    if (incomingProfile.isGuest || !incomingProfile.className || !incomingProfile.seatNo || !incomingProfile.studentName) {
      this._mergeStudentIntoTarget(this.data.guest, incomingProfile, mode);
      this.save();
      return { isGuest: true, label: '遊客' };
    }

    const id = normalizeIdentity(incomingProfile.className, incomingProfile.seatNo, incomingProfile.studentName);
    if (!id.valid) {
      this._mergeStudentIntoTarget(this.data.guest, incomingProfile, mode);
      this.save();
      return { isGuest: true, label: '遊客' };
    }

    let existing = this.data.students.find(st => st.key === id.key);
    if (existing) {
      this._mergeStudentIntoTarget(existing, incomingProfile, mode);
    } else {
      const fresh = createStudentProfile(id, this.phonemeIds.length, incomingProfile);
      this.data.students.unshift(fresh);
      this._enforceVaultCap();
    }
    this.save();
    return { isGuest: false, label: `${id.displayClass} ${id.seatNo}號 ${id.studentName}` };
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
      const stu = this.getCurrentStudentProfile();
      payload = {
        v: 1,
        k: 'STU',
        t: ts,
        s: {
          g: !!stu.isGuest,
          cl: stu.className || '',
          sn: stu.seatNo || '',
          n: stu.studentName || '遊客',
          ps: stu.phoneticSystem,
          sr: stu.speechRate,
          st: stu.stats,
          ww: stu.wrongWordIds,
          wp: stu.wrongPhonemeIds,
          tu: this._compactTeachingUsage(stu.teachingUsage),
          pu: this._compactPracticeUsage(stu.practiceUsage),
          ex: this._compactExamStages(stu.examStages),
          tn: stu.teacherNote || '',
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
      const s = payload.s || {};
      const idText = (!s.g && s.cl && s.sn && s.n)
        ? `${s.cl}班 ${s.sn}號 ${s.n}`
        : '遊客紀錄';
      const exStages = this._expandExamStages(s.ex);
      const exDone = exStages.filter((st, idx) => this._summarizeExamStage(st, idx).completed).length;
      summary = `學生紀錄換機碼（${idText}）｜測驗完賽 ${exDone}/6 關｜更新於 ${dateStr}（匯入後將存入本機紀錄庫，不自動開啟）`;
    }

    return { kind, payload, summary };
  }

  applyTransferImport(decoded, mode = 'merge') {
    const { kind, payload } = decoded;

    if (kind === 'TCH') {
      if (!this.isTeacher()) {
        throw new Error('此為老師全部班級碼，請先切換至「老師授課模式」再匯入。');
      }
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
      this.save();
      return `已${mode === 'overwrite' ? '覆蓋' : '合併'}匯入 ${incoming.length} 個班級進度！`;
    }

    if (kind === 'CLS') {
      const cls = this._expandClass(payload.c);
      if (!this.isTeacher()) {
        const stu = this.getCurrentStudentProfile();
        stu.syncedClass = {
          name: cls.name,
          progress: cls.progress,
          note: cls.note,
          updatedAt: cls.updatedAt
        };
        stu.updatedAt = nowTs();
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
      this.save();
      return `已匯入班級「${cls.name}」的教學進度！`;
    }

    if (kind === 'STU') {
      const s = payload.s || {};
      const incomingProfile = {
        isGuest: !!s.g || !(s.cl && s.sn && s.n),
        className: s.cl || '',
        seatNo: s.sn || '',
        studentName: s.n || '遊客',
        phoneticSystem: s.ps || 'kk',
        speechRate: Number(s.sr) || 1.0,
        stats: s.st || {},
        wrongWordIds: Array.isArray(s.ww) ? s.ww : [],
        wrongPhonemeIds: Array.isArray(s.wp) ? s.wp : [],
        teachingUsage: this._expandTeachingUsage(s.tu),
        practiceUsage: this._expandPracticeUsage(s.pu),
        examStages: this._expandExamStages(s.ex),
        teacherNote: s.tn || '',
        syncedClass: s.sc ? {
          name: s.sc.n,
          progress: this._normalizeProgress(s.sc.p),
          note: s.sc.m || '',
          updatedAt: s.sc.u || nowTs()
        } : null
      };

      const res = this._upsertStudentToVault(incomingProfile, mode);
      return `已將「${res.label}」加入本機紀錄庫（不自動開啟）；請輸入吻合的班級、座號與姓名登入即可查看！`;
    }

    throw new Error('不支援的匯入類型');
  }

  /** 只匯出單一使用者（目前登入者，或本機紀錄庫中查詢到的指定單一學生） */
  exportSingleUserJson(studentKey = null) {
    let target;
    if (studentKey === '__guest__') {
      target = this.data.guest;
    } else if (studentKey) {
      target = this.data.students.find(st => st.key === studentKey);
      if (!target) throw new Error('找不到該使用者紀錄。');
    } else {
      target = this.getCurrentStudentProfile();
    }

    const ts = nowTs();
    target.lastExportedAt = ts;
    this.save();

    const dateTag = new Date(ts).toISOString().slice(0, 10).replace(/-/g, '');
    const filename = target.isGuest
      ? `phonics_guest_${dateTag}.json`
      : `phonics_${target.className}_${target.seatNo}_${target.studentName}_${dateTag}.json`;

    const payload = {
      format: 'phonics_user_v1',
      exportedAt: ts,
      user: {
        isGuest: !!target.isGuest,
        className: target.className || '',
        seatNo: target.seatNo || '',
        studentName: target.studentName || '遊客',
        phoneticSystem: target.phoneticSystem,
        speechRate: target.speechRate,
        stats: target.stats,
        wrongWordIds: target.wrongWordIds,
        wrongPhonemeIds: target.wrongPhonemeIds,
        syncedClass: target.syncedClass,
        teachingUsage: target.teachingUsage,
        practiceUsage: target.practiceUsage,
        examStages: target.examStages,
        teacherNote: target.teacherNote || '',
        updatedAt: target.updatedAt
      }
    };
    return { filename, json: JSON.stringify(payload, null, 2) };
  }

  /** 老師模式專屬：匯出老師班級備份（不含學生 40 人庫） */
  exportTeacherClassesJson() {
    const ts = nowTs();
    this.data.classes.forEach(c => { c.lastExportedAt = ts; });
    this.save();
    const dateTag = new Date(ts).toISOString().slice(0, 10).replace(/-/g, '');
    const payload = {
      format: 'phonics_teacher_v1',
      exportedAt: ts,
      activeClassId: this.data.activeClassId,
      classes: this.data.classes
    };
    return {
      filename: `phonics_teacher_classes_${dateTag}.json`,
      json: JSON.stringify(payload, null, 2)
    };
  }

  /**
   * 匯入 JSON：
   * - 單一學生/遊客檔（phonics_user_v1）：只加入本機紀錄庫（滿 40 人自動 LRU 淘汰），絕不直接開啟！
   * - 老師班級備份檔（phonics_teacher_v1 或舊版含 classes）：僅在老師模式下匯入班級進度。
   */
  importJsonBackup(jsonText) {
    const parsed = JSON.parse(jsonText);
    if (!parsed || typeof parsed !== 'object') {
      throw new Error('JSON 備份檔格式不正確。');
    }

    if (parsed.format === 'phonics_user_v1' && parsed.user) {
      const res = this._upsertStudentToVault(parsed.user, 'merge');
      return `已將「${res.label}」紀錄加入本機紀錄庫（目前 ${this.data.students.length}/${MAX_STUDENTS} 人），不會自動開啟；請以吻合的班級、座號、姓名登入即可載入！`;
    }

    if (parsed.format === 'phonics_teacher_v1' || Array.isArray(parsed.classes)) {
      if (!this.isTeacher()) {
        throw new Error('此檔案為「老師班級備份檔」，請切換至老師授課模式匯入。');
      }
      const n = this.phonemeIds.length;
      const incoming = (parsed.classes || []).map(c => createClassRecord(c.name, n, c));
      if (incoming.length === 0) throw new Error('備份檔內沒有班級資料。');
      this.data.classes = incoming;
      this.data.activeClassId = incoming.some(c => c.id === parsed.activeClassId)
        ? parsed.activeClassId
        : incoming[0].id;
      this.save();
      return `已還原 ${incoming.length} 個老師班級教學進度！`;
    }

    throw new Error('無法識別的 JSON 檔案格式（請匯入由本系統匯出的使用者紀錄檔）。');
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
