# AGENTS.md — Phonics 音標拼讀教室開發與客製化指南

本文件供 Antigravity 與其他 AI 開發助理在開啟本專案時自動載入，快速掌握架構、設計紅線與常見客製化改法。完整設計規格請見 `project_spec.md`。

---

## 1. 專案定位與架構地圖

純靜態前端（免後端、免打包工具、無外部 CDN 相依）之自然發音 × KK／IPA 音標教學與互動練習網頁，可直接部署至 GitHub Pages 專案子路徑，並針對桌面、iPad 與教室大型觸控螢幕最佳化。

```text
├── index.html                  # 主介面結構（頂部三區導覽、教學區、互動練習區、測驗區、彈窗與證書）
├── css/styles.css              # 全站樣式、5 大分類色系 CSS 變數、測驗 5 階色系與列印證書樣式
├── js/
│   ├── app.js                  # 入口初始化、三區分頁、全域狀態（KK/IPA、語速）、彈窗與 #cls= 網址匯入
│   ├── storageManager.js       # localStorage（phonics_classroom_v1）、多班級進度、三區歷程、6 關測驗、換機碼
│   ├── audioEngine.js          # 混合音訊引擎（AudioBuffer 快取、iOS Safari 解鎖、逐音拼讀排程）
│   ├── teachingView.js         # 教學區（5 分類、清濁音配對、SVG Magic e 拱線、卡片/底線視圖）
│   ├── practiceView.js         # 互動練習區（3 題型、Pointer Events 拖拉＋點擊、智慧誘答池）
│   └── examView.js             # 測驗區（6 關 × 50 字 = 300 字全挖空測驗、5 階鼓勵勳章、單關清除與可列印證書）
├── data/
│   ├── phonemes.json           # 單一資料來源：44 個標準音素（純 ASCII ID）
│   └── words.json              # 單一資料來源：345+ 單字（含 segments 音素切分與 magicEPair）
├── audio/
│   ├── phonemes/{id}.mp3       # 44 個純音素 MP3（美式英語）
│   └── words/{id}.mp3          # 單字 MP3（由 edge-tts 批次產出）
├── tools/recorder.html         # 44 音素本地錄音工作站（波形、自動去靜音、零相依 ZIP 匯出）
└── scripts/
    ├── validate_data.py        # 必跑！檢核 JSON 結構、segments 拼接、magicEPair 與缺檔
    ├── generate_words_audio.py # 依 words.json 使用 edge-tts 批次補齊單字 MP3
    ├── download_phonemes_audio.py # 從開源 Orenda-Project/phonics-studio 補齊 44 音素 MP3
    └── normalize_phonemes.py   # 使用 pydub 裁切靜音並標準化音量
```

---

## 2. 不可違反的設計紅線（Invariants）

1. **GitHub Pages 相對路徑與零 CDN**：
   - 所有資源皆須使用相對路徑（`./data/...`、`./audio/...`、`./css/...`），嚴禁使用開頭為 `/` 的絕對路徑或外部 CSS/JS CDN，以免子路徑部署或無外網教室失效。
2. **單一音素嚴禁降級唸字母名**：
   - `js/audioEngine.js` 的 `playPhoneme()` 嚴格讀取 `./audio/phonemes/{id}.mp3`；缺檔時只觸發低調 Toast 提示，**不可**將子音字母丟給 Web Speech API 唸出字母名誤導學生。
   - 完整單字 `playWord()` 優先讀 `./audio/words/{id}.mp3`，缺檔時才降級呼叫 `en-US` Web Speech API。
3. **純 ASCII 檔名與資料一致性**：
   - `phonemes.json` 與 `words.json` 的 `id` 僅允許小寫英數與底線（`^[a-z0-9_]+$`），嚴禁 IPA 特殊符號。
   - `words.json` 中每字的 `segments` 之 `text` 拼接結果（不分大小寫）必須完全等於 `word`。
   - 不發音字母一律設 `"phonemeId": null, "type": "silent"`；Magic e 拱線使用 `"mark": "split_start"` + `"pairIndex"` 指向 `"mark": "split_end"`；`magicEPair` 必須雙向成對。
4. **觸控相容性**：
   - 互動練習區拖曳必須維持 Pointer Events（`js/practiceView.js`）與 `touch-action: none`（`.option-tile`），勿改回不支援 iPad 觸控的 HTML5 Drag and Drop。
5. **換機碼向下相容**：
   - `js/storageManager.js` 的 `TCH1-` / `CLS1-` / `STU1-` 換機碼與 `phonics_classroom_v1` 仰賴 `phonemes.json` 的 44 音素順序（44 字元進度字串）；請勿任意重排或刪減 `phonemes.json` 的順序。

---

## 3. 常見客製化改法速查

| 客製需求 | 修改位置 | 備註 |
| :--- | :--- | :--- |
| 新增／修改單字或依課本單元編排 | `data/words.json` | 改完跑 `python scripts/generate_words_audio.py` 與 `python scripts/validate_data.py` |
| 修改 5 大分類視覺色系 | `css/styles.css` 頂部 `:root` 的 `--cat-*` 變數 | 同步影響教學區卡片、底線、頁籤與練習區 |
| 新增練習區「易混淆音專區」 | `index.html` 的 `#prac-scope` 與 `js/practiceView.js` 的 `CONFUSABLE_SCOPES` | 兩處 key 保持一致即可 |
| 更換單字朗讀語音（男聲／女聲） | 執行 `python scripts/generate_words_audio.py --voice en-US-GuyNeural --overwrite` | 另可選 `en-US-AriaNeural`、`en-US-JennyNeural` |
| 更換或真人重錄個別音素 | 開啟 `tools/recorder.html` 錄製 → 放入 `audio/phonemes/` → `normalize_phonemes.py` | 或執行 `download_phonemes_audio.py --kokoro-only --overwrite` |
| 調整預設音標（KK/IPA）或班級名稱 | `js/storageManager.js` 的 `defaultBookmark()` 與 `_defaultState()` | 僅影響新使用者或清除 `localStorage` 後 |

---

## 4. 開發與修改後必跑驗證

1. **資料與音檔檢核（每次改動 `data/` 或 `audio/` 必跑）**：
   ```bash
   python scripts/validate_data.py
   ```
   目標：`0 錯誤`，且 `audio/phonemes` 與 `audio/words` 皆與 JSON 完整對齊。
2. **本地預覽（勿用 `file://` 直接雙擊開啟）**：
   ```bash
   python -m http.server 8000
   ```
   於瀏覽器開啟 `http://localhost:8000/` 確認教學區、互動練習區、多班級換機碼與瀏覽器 Console 無錯誤。
