# Phonics 音標拼讀教室｜完整專案開發規格書

本文件為「Phonics 音標拼讀教室」互動教學與練習網頁的完整技術規格與實作指南。本專案採純靜態前端架構，結合「教學區」與「互動練習區」，並搭配本地音檔產製腳本與錄音工具，徹底解決瀏覽器 TTS 無法精準發出孤立子音音素的問題。

---

## 一、專案目錄與檔案結構

```text
phonics-classroom/
├── PROJECT_SPEC.md                 # 本專案規格書（給 Antigravity 閱讀）
├── README.md                       # 專案啟動、音檔補齊與部署說明
├── index.html                      # 主應用程式入口（教學區＋互動練習區）
├── css/
│   └── styles.css                  # 全站樣式、5 大色系變數、卡片／底線與觸控排版
├── js/
│   ├── app.js                      # 入口初始化、分頁切換、全域狀態（KK/IPA、語速）
│   ├── storageManager.js           # localStorage 持久化、角色／多班級進度管理與師生換機碼編解碼
│   ├── audioEngine.js              # 混合音訊引擎（本地 MP3 優先＋單字 TTS 降級）
│   ├── teachingView.js             # 教學區渲染、拼讀舞台、SVG 拱線、Magic e 切換
│   └── practiceView.js             # 互動練習區（3 種題型、拖拉＋點擊、批改與錯題重練）
├── data/
│   ├── phonemes.json               # 44 音素標準定義（KK/IPA、色系、口訣、誘答清單）
│   └── words.json                  # 單字庫（依音素切分 segments，目標 300+ 國中小常見字）
├── audio/
│   ├── phonemes/                   # 44 個純音素預錄檔（以英文 ASCII ID 命名，如 ae.mp3）
│   └── words/                      # 由 Python edge-tts 批次產生的單字 MP3（如 cake.mp3）
├── tools/
│   └── recorder.html               # 本地 44 音素快速錄音、自動去靜音與缺檔檢核工具
└── scripts/
    ├── requirements.txt            # Python 套件清單（edge-tts, pydub 等）
    ├── generate_words_audio.py     # 讀取 words.json 批次產出單字 MP3
    ├── normalize_phonemes.py       # 批次修剪 phonemes 音檔前後靜音並統一音量
    └── validate_data.py            # 檢核 words.json 音素 ID、segments 與缺漏音檔報表
```

---

## 二、核心技術與相容性規範

* **純靜態前端部署**：主程式（`index.html`、`css/`、`js/`、`data/`、`audio/`）不依賴任何後端伺服器與打包工具，所有資源皆使用**相對路徑**（如 `./data/words.json`、`./audio/phonemes/ae.mp3`），確保可直接部署至 GitHub Pages 子路徑。
* **本地測試方式**：因使用 `fetch` 載入 JSON 與 ES Modules，開發驗證時統一透過本地靜態伺服器（如 `python -m http.server 8000`）執行，勿直接雙擊以 `file://` 開啟。
* **平板與觸控大螢幕優化**：
  * 響應式版面須同時適配桌面寬螢幕、iPad 橫向／直向與教室大型觸控螢幕。
  * 音訊引擎須在首次使用者點擊時解鎖 iOS／iPadOS Safari 的音訊播放權限，避免靜音或延遲。
  * 互動練習區必須同時支援**滑鼠／觸控拖曳**（使用 Pointer Events 並正確處理 `touch-action` 防止誤捲動頁面）與**點擊配對**（先點音標卡、再點目標格）。

---

## 三、單一資料來源設計（Single Source of Truth）

所有教學展示、單字庫、互動出題與 Python 音檔腳本，皆讀取 `data/phonemes.json` 與 `data/words.json`。**檔名嚴禁使用 IPA 特殊字元或斜線**，統一使用下方純 ASCII ID。

### 1. 五大分類視覺色系與標記規則

| 分類代碼 (`category`) | 中文名稱 | 卡片色系 | 下方標記符號 | 數量 |
| :--- | :--- | :--- | :--- | :---: |
| `short_vowel` | 短母音 | 暖紅／珊瑚粉 | 單一圓點 `•` | 5 |
| `long_vowel` | 長母音與雙母音 | 金黃／亮橘 | 實心底線 `—` 或拱線 `⌒` | 10 |
| `consonant` | 單一子音 | 淺藍 | 單一圓點 `•` | 18 |
| `digraph` | 複合子音 | 深藍／藍紫 | 實心底線 `—` | 6 |
| `r_controlled` | R 控制母音 | 綠色系 | 實心底線 `—` | 5 |

> 註：`ph` (`/f/`)、`ck` (`/k/`)、`wh` (`/w/`)、`kn` (`/n/`) 等複合拼法歸屬於對應音素的 `spellings` 陣列中，在單字 `segments` 內將 `mark` 設為 `"underline"`，共用同一個音素音檔。

---

### 2. 全部 44 個音素標準對照表（供 `data/phonemes.json` 建置使用）

#### A. 短母音 (`short_vowel`，5 個)

| ASCII ID | KK | IPA | 清/濁 | 常見拼法 (`spellings`) | 繁體中文發音口訣 (`tip`) | 易混淆音素 (`confusableIds`) |
| :--- | :---: | :---: | :---: | :--- | :--- | :--- |
| `ae` | `æ` | `æ` | voiced | `a` | 蝴蝶音：嘴巴張大並往兩側拉開，發短促有力的「ㄝ」。 | `eh`, `ei`, `aa`, `uh` |
| `eh` | `ɛ` | `ɛ` | voiced | `e`, `ea` | 短音 E：嘴巴微張約一指寬，輕鬆短促發「ㄝ」。 | `ae`, `ih`, `ei`, `uh` |
| `ih` | `ɪ` | `ɪ` | voiced | `i`, `y` | 短音 I：嘴角放鬆不拉太開，短促發介於「一」和「ㄝ」之間的音。 | `ii`, `eh`, `ae`, `uh` |
| `aa` | `ɑ` | `ɑ` | voiced | `o`, `a` | 短音 O：嘴巴自然張大像看牙醫，短促發「ㄚ」。 | `uh`, `aw`, `ou`, `ae` |
| `uh` | `ʌ` | `ʌ` | voiced | `u`, `o` | 短音 U：嘴巴放鬆微開，短促輕發「ㄜ」。 | `aa`, `schwa`, `eh`, `oo_short` |

#### B. 長母音與雙母音 (`long_vowel`，10 個)

| ASCII ID | KK | IPA | 清/濁 | 常見拼法 (`spellings`) | 繁體中文發音口訣 (`tip`) | 易混淆音素 (`confusableIds`) |
| :--- | :---: | :---: | :---: | :--- | :--- | :--- |
| `ei` | `e` | `eɪ` | voiced | `a_e`, `ai`, `ay` | 長音 A：唸字母 A 本身的音；在 `a_e` 中字尾 e 不發音，只負責讓前面的 a 變長音。 | `ae`, `eh`, `ai`, `ii` |
| `ii` | `i` | `iː` | voiced | `ee`, `ea`, `e_e`, `y` | 長音 E：嘴角往兩側微笑拉長，發清晰飽滿的長音「一」。 | `ih`, `ei`, `ai`, `ear` |
| `ai` | `aɪ` | `aɪ` | voiced | `i_e`, `igh`, `ie`, `y` | 長音 I：唸字母 I 本身的音，嘴巴從「ㄚ」順滑向「一」。 | `ih`, `ei`, `au`, `oi` |
| `ou` | `o` | `oʊ` | voiced | `o_e`, `oa`, `ow` | 長音 O：唸字母 O 本身的音，嘴唇由圓慢慢收小。 | `aa`, `aw`, `au`, `uu` |
| `uu` | `u` | `uː` | voiced | `u_e`, `oo`, `ue`, `ew` | 長音 U：雙唇圓圓向前嘟起，發拉長的「ㄨ」。 | `oo_short`, `uh`, `ou`, `au` |
| `oo_short` | `ʊ` | `ʊ` | voiced | `oo`, `u` | 短音 OO：嘴唇微微收圓放鬆，短促發介於「ㄨ」和「ㄜ」之間的音（如 `book`）。 | `uu`, `uh`, `ou`, `aw` |
| `aw` | `ɔ` | `ɔː` | voiced | `aw`, `au`, `al`, `o` | 長音 O/AW：嘴唇張開微收圓，發低沉拉長的「ㄛ」。 | `aa`, `ou`, `or`, `uh` |
| `au` | `aʊ` | `aʊ` | voiced | `ou`, `ow` | 雙母音 OU/OW：嘴巴先張大發「ㄚ」，再迅速收圓滑向「ㄨ」。 | `ou`, `aa`, `ai`, `aw` |
| `oi` | `ɔɪ` | `ɔɪ` | voiced | `oi`, `oy` | 雙母音 OI/OY：嘴唇先圓發「ㄛ」，再迅速微笑滑向「一」。 | `ai`, `aw`, `ou`, `or` |
| `schwa` | `ə` | `ə` | voiced | `a`, `e`, `i`, `o`, `u` | 弱化輕音（央母音）：出現在非重音節，嘴巴完全放鬆輕輕帶過「ㄜ」。 | `uh`, `er`, `ih`, `eh` |

#### C. 單一子音 (`consonant`，18 個)

| ASCII ID | KK | IPA | 清/濁 | 常見拼法 (`spellings`) | 繁體中文發音口訣 (`tip`) | 易混淆音素 (`confusableIds`) |
| :--- | :---: | :---: | :---: | :--- | :--- | :--- |
| `p` | `p` | `p` | voiceless | `p`, `pp` | 清音：雙唇緊閉後瞬間送氣爆破，摸喉嚨【不震動】，不可加「額」尾音。 | `b`, `t`, `k`, `f` |
| `b` | `b` | `b` | voiced | `b`, `bb` | 濁音：嘴型與 `p` 相同，爆破時摸喉嚨【有震動】，收音要乾脆。 | `p`, `d`, `g`, `v` |
| `t` | `t` | `t` | voiceless | `t`, `tt` | 清音：舌尖輕頂上齒齦送氣爆破，摸喉嚨【不震動】，不可加「額」尾音。 | `d`, `p`, `k`, `th_voiceless` |
| `d` | `d` | `d` | voiced | `d`, `dd` | 濁音：嘴型與 `t` 相同，發音時摸喉嚨【有震動】。 | `t`, `b`, `g`, `th_voiced` |
| `k` | `k` | `k` | voiceless | `c`, `k`, `ck` | 清音：舌根抬起擋氣再爆破送氣，摸喉嚨【不震動】，不可加「額」尾音。 | `g`, `p`, `t`, `h` |
| `g` | `g` | `ɡ` | voiced | `g`, `gg` | 濁音：嘴型與 `k` 相同，發音時摸喉嚨【有震動】。 | `k`, `d`, `b`, `ng` |
| `f` | `f` | `f` | voiceless | `f`, `ff`, `ph` | 清音：上排牙齒輕咬下唇吹出氣流，摸喉嚨【不震動】。 | `v`, `p`, `th_voiceless`, `h` |
| `v` | `v` | `v` | voiced | `v`, `ve` | 濁音：上排牙齒輕咬下唇並震動聲帶，摸喉嚨【有震動】。 | `f`, `b`, `w`, `th_voiced` |
| `s` | `s` | `s` | voiceless | `s`, `ss`, `c` | 清音：上下齒微合吹出細氣流（像蛇聲），摸喉嚨【不震動】。 | `z`, `sh`, `th_voiceless`, `t` |
| `z` | `z` | `z` | voiced | `z`, `zz`, `s` | 濁音：嘴型與 `s` 相同（像蜜蜂嗡嗡聲），摸喉嚨【有震動】。 | `s`, `zh`, `th_voiced`, `j` |
| `h` | `h` | `h` | voiceless | `h`, `wh` | 清音：嘴巴自然張開，像冬天對雙手哈氣般輕輕吐氣，【不震動】。 | `f`, `k`, `w`, `sh` |
| `m` | `m` | `m` | voiced | `m`, `mm` | 鼻音：雙唇緊閉，聲音從鼻子共鳴出來，摸喉嚨【有震動】。 | `n`, `ng`, `b`, `w` |
| `n` | `n` | `n` | voiced | `n`, `nn`, `kn` | 鼻音：舌尖頂住上齒齦，聲音從鼻子送出，摸喉嚨【有震動】。 | `m`, `ng`, `l`, `d` |
| `l` | `l` | `l` | voiced | `l`, `ll` | 舌邊音：舌尖頂住上齒齦後方，氣流從舌頭兩側送出（字尾發輕「歐」）。 | `r`, `n`, `w`, `m` |
| `r` | `r` | `r` | voiced | `r`, `rr`, `wr` | 捲舌音：嘴唇微嘟，舌尖向後微捲但不碰上顎，【有震動】。 | `l`, `w`, `er`, `y` |
| `w` | `w` | `w` | voiced | `w`, `wh` | 滑音：雙唇圓圓嘟起像發「ㄨ」，再迅速滑向後面的母音。 | `v`, `r`, `l`, `y` |
| `y` | `j` | `j` | voiced | `y` | 滑音：嘴角微拉像發「一」，再迅速滑向後面的母音（如 `yes`）。 | `j`, `w`, `ii`, `r` |
| `j` | `dʒ` | `dʒ` | voiced | `j`, `g`, `dge` | 濁音：嘴唇微嘟，舌尖抵上顎後爆破並震動聲帶，摸喉嚨【有震動】。 | `ch`, `zh`, `z`, `y` |

#### D. 複合子音 (`digraph`，6 個)

| ASCII ID | KK | IPA | 清/濁 | 常見拼法 (`spellings`) | 繁體中文發音口訣 (`tip`) | 易混淆音素 (`confusableIds`) |
| :--- | :---: | :---: | :---: | :--- | :--- | :--- |
| `sh` | `ʃ` | `ʃ` | voiceless | `sh` | 清音：嘴唇微嘟向前，像叫人安靜的「噓—」聲，摸喉嚨【不震動】。 | `ch`, `s`, `zh`, `th_voiceless` |
| `zh` | `ʒ` | `ʒ` | voiced | `s`, `ge` | 濁音：嘴型與 `sh` 相同，發音時摸喉嚨【有震動】（如 `vision`, `beige`）。 | `sh`, `j`, `z`, `th_voiced` |
| `ch` | `tʃ` | `tʃ` | voiceless | `ch`, `tch` | 清音：嘴唇微嘟，短促有力的爆破氣音（像火車聲），【不震動】。 | `sh`, `j`, `t`, `k` |
| `th_voiceless` | `θ` | `θ` | voiceless | `th` | 清音 TH：舌尖輕輕伸出放於上下齒之間吹氣，摸喉嚨【不震動】。 | `th_voiced`, `s`, `f`, `t` |
| `th_voiced` | `ð` | `ð` | voiced | `th` | 濁音 TH：舌尖輕放上下齒之間並震動聲帶，摸喉嚨【有震動】。 | `th_voiceless`, `z`, `d`, `v` |
| `ng` | `ŋ` | `ŋ` | voiced | `ng`, `n` | 後鼻音：舌根抬起堵住口腔，聲音完全從鼻腔送出（如 `sing`）。 | `n`, `m`, `g`, `k` |

#### E. R 控制母音 (`r_controlled`，5 個)

| ASCII ID | KK | IPA | 清/濁 | 常見拼法 (`spellings`) | 繁體中文發音口訣 (`tip`) | 易混淆音素 (`confusableIds`) |
| :--- | :---: | :---: | :---: | :--- | :--- | :--- |
| `ar` | `ɑr` | `ɑːr` | voiced | `ar` | AR 音：先發「ㄚ」再順勢捲舌（像海盜喊 Arr）。 | `or`, `er`, `aa`, `air` |
| `er` | `ɝ` | `ɜːr` | voiced | `er`, `ir`, `ur` | ER/IR/UR 音：三組拼法在重音節常發同一個捲舌「ㄦ」音。 | `ar`, `or`, `schwa`, `r` |
| `or` | `ɔr` | `ɔːr` | voiced | `or`, `ore`, `oor` | OR 音：雙唇先收圓發「ㄛ」，再順勢捲舌。 | `ar`, `er`, `aw`, `ou` |
| `air` | `ɛr` | `ɛr` | voiced | `air`, `are`, `ear` | AIR 音：先發短音「ㄝ」再順勢捲舌（如 `chair`, `care`）。 | `ear`, `ar`, `er`, `eh` |
| `ear` | `ɪr` | `ɪr` | voiced | `ear`, `eer`, `ere` | EAR 音：先發「一」再順勢捲舌（如 `near`, `deer`）。 | `air`, `ii`, `ih`, `er` |

---

### 3. `data/phonemes.json` 資料結構範例

```json
[
  {
    "id": "ei",
    "kk": "e",
    "ipa": "eɪ",
    "category": "long_vowel",
    "voicing": "voiced",
    "spellings": ["a_e", "ai", "ay"],
    "tip": "長音 A：唸字母 A 本身的音；在 a_e 中字尾 e 不發音，只負責讓前面的 a 變長音。",
    "confusableIds": ["ae", "eh", "ai", "ii"],
    "audio": "./audio/phonemes/ei.mp3"
  },
  {
    "id": "p",
    "kk": "p",
    "ipa": "p",
    "category": "consonant",
    "voicing": "voiceless",
    "spellings": ["p", "pp"],
    "tip": "清音：雙唇緊閉後瞬間送氣爆破，摸喉嚨【不震動】，不可加「額」尾音。",
    "confusableIds": ["b", "t", "k", "f"],
    "audio": "./audio/phonemes/p.mp3"
  }
]
```

### 4. `data/words.json` 資料結構範例

每個音素至少收錄 **6～8 個**國中小常見單字，完整字庫目標 **300 字以上**。

```json
[
  {
    "id": "cake",
    "word": "cake",
    "zh": "蛋糕",
    "primaryPhoneme": "ei",
    "spellingGroup": "a_e",
    "magicEPair": null,
    "audio": "./audio/words/cake.mp3",
    "segments": [
      { "text": "c", "phonemeId": "k", "type": "consonant", "mark": "dot" },
      { "text": "a", "phonemeId": "ei", "type": "long_vowel", "mark": "split_start", "pairIndex": 3 },
      { "text": "k", "phonemeId": "k", "type": "consonant", "mark": "dot" },
      { "text": "e", "phonemeId": null, "type": "silent", "mark": "split_end" }
    ]
  },
  {
    "id": "cap",
    "word": "cap",
    "zh": "鴨舌帽",
    "primaryPhoneme": "ae",
    "spellingGroup": "a",
    "magicEPair": "cape",
    "audio": "./audio/words/cap.mp3",
    "segments": [
      { "text": "c", "phonemeId": "k", "type": "consonant", "mark": "dot" },
      { "text": "a", "phonemeId": "ae", "type": "short_vowel", "mark": "dot" },
      { "text": "p", "phonemeId": "p", "type": "consonant", "mark": "dot" }
    ]
  }
]
```

> `magicEPair` 用於成對切換（如 `cap`/`cape`、`hat`/`hate`、`tap`/`tape`、`mad`/`made`、`kit`/`kite`、`bit`/`bite`、`pin`/`pine`、`hop`/`hope`、`not`/`note`、`cod`/`code`、`cub`/`cube`、`tub`/`tube`、`cut`/`cute` 等，至少 15 組）。不發音字母一律設 `"phonemeId": null` 與 `"type": "silent"`，練習區產生填空槽時自動跳過。

---

## 四、混合音訊引擎與音檔產製管線

為徹底解決「瀏覽器 TTS 會把子音唸成字母名」的問題，音訊層採取嚴格分流策略：

### 1. 前端 `js/audioEngine.js` 規則

* **單一音素播放 (`playPhoneme(phonemeId, rate)`)**：
  * 嚴格讀取 `./audio/phonemes/{id}.mp3`（並快取已載入的 AudioBuffer 以達成零延遲播放）。
  * **嚴禁**在音檔缺失時直接把子音字母丟給 Web Speech API 唸出字母名；若該檔尚未錄製，改為在畫面顯示低調 Toast 提示（如「尚未放入 `p.mp3` 音素檔，請使用錄音工具補齊」），避免誤導學生。
* **完整單字播放 (`playWord(wordObj, rate)`)**：
  * 優先播放 `./audio/words/{id}.mp3`（由 Edge TTS 預產）。
  * 若檔案不存在（例如日後手動新增單字還沒跑腳本），自動降級呼叫 Web Speech API（優先選擇 `en-US` 語音）唸出完整單字。
* **逐音拼讀 (`playBlending(wordObj, onStepHighlight, rate)`)**：
  * 依序播放每個非 `silent` segment 的音素檔，同步觸發 `onStepHighlight(index)` 高亮該卡片；每音間隔約 `280ms`（隨語速縮放），全部唸完停頓 `450ms` 後自動唸出完整單字。

### 2. Python 腳本規格（`scripts/`）

* **`generate_words_audio.py`**：
  * 讀取 `../data/words.json`，使用 `edge-tts`（預設語音 `en-US-AriaNeural`，支援命令列參數 `--voice` 切換 `en-US-GuyNeural` 或 `en-US-JennyNeural`）批次產生 `../audio/words/{id}.mp3`。
  * 支援斷點續傳（已存在的檔案預設跳過，加 `--overwrite` 才覆蓋）與並發限流，避免被伺服器限速。
* **`normalize_phonemes.py`**：
  * 掃描 `../audio/phonemes/` 內的 `.wav`、`.webm` 或 `.mp3`，使用 `pydub` 自動裁切前後靜音（避免拼讀連播時有空拍）並標準化音量至一致水準，輸出乾淨的 `.mp3`。
* **`validate_data.py`**：
  * 檢查 `words.json` 中所有 `phonemeId` 與 `magicEPair` 是否皆存在、印出每個音素的單字數量統計，以及列出 `audio/phonemes/` 與 `audio/words/` 尚缺的音檔清單。

### 3. 本地錄音工作站（`tools/recorder.html`）

* 讀取 `../data/phonemes.json`，列出全部 44 個音素與完成進度條（自動偵測 `../audio/phonemes/{id}.mp3` 是否已存在）。
* 每個音素顯示發音口訣與代表單字，提供「按住／點擊錄音」、「波形預覽」、「前端自動裁切頭尾靜音」、「試聽單音與拼讀節奏」功能。
* 支援單檔下載（檔名自動鎖定為 `{id}.wav` 或 `{id}.webm`）及「一鍵打包全部已錄製音檔為 ZIP」，方便錄完後直接丟進 `audio/phonemes/` 並跑 `normalize_phonemes.py` 轉檔。

---

## 五、雙介面功能與互動規格

### 頂部全域導覽列（常駐）

* 模式切換：**【教學區】** / **【互動練習區】**
* 角色與班級切換膠囊：**👨‍🏫 老師（目前班級 ▾）** / **🎓 學生自學**（點開進入班級管理與換機碼同步彈窗）
* 音標系統切換：**KK 音標** / **IPA 國際音標**（全站即時同步更新）
* 語速控制：**正常 `1.0x`** / **慢速 `0.75x`**
* 音檔狀態指示燈（點開可查看目前 44 個音素檔載入完成度，方便備課確認）

### 模組 A：教學區（`js/teachingView.js`）

1. **分類導覽與音素列**：5 大分類頁籤，下方列出該類音素按鈕（單一子音依清音／濁音成對呈現，並標示清／濁音徽章；老師模式下同步顯示各音素教學狀態標記：`未教` / `進行中` / `已教完 ✓`）。
2. **焦點音素區**：大字顯示音標、獨立單音播放鈕、清／濁音或長／短音標籤、發音口訣、**班級教學進度標記按鈕**（老師模式可一鍵切換此音素為未教／進行中／已教完），以及該音素的拼法篩選藥丸（如 `全部`、`a_e`、`ai`、`ay`）。
3. **核心拼讀舞台**：
   * 顯示模式切換：**分格卡片模式**（依音素切塊，複合字母同框）與**單字底線模式**（保持完整拼字，僅在下方畫圓點／底線／拱線）。
   * 動態 SVG 拱形連線：針對 `split_start` 與 `split_end`（如 `a_e`），依實際 DOM 座標計算並繪製底部平滑拱線，視窗縮放時自動重繪。
   * 教學輔助控制：左右換字箭頭、**Magic e 變身開關**（當該字有 `magicEPair` 時顯示）、**遮罩開關**（可單獨隱藏音標或隱藏中文解釋，供課堂抽問）。
   * 發音控制列：**逐音拼讀 →**（帶循序亮燈動畫）與**完整單字**。
4. **音素單字庫**：列出當前音素（及拼法篩選）底下的所有單字按鈕，點擊立即切換舞台，並提供「隨機換字」。

### 模組 B：互動練習區（`js/practiceView.js`）

1. **出題設定列**：
   * **範圍選擇**：可選單一分類、全部混合、**本班已教音素**（依據目前老師班級或學生匯入的班級進度動態篩選）、**個人錯題本專攻**（學生模式累積錯題），或預設的**易混淆音專區**（`/æ/ vs /ɛ/`、`/ɪ/ vs /iː/`、`/p/ vs /b/`、`/t/ vs /d/`、`/θ/ vs /s/`、`/r/ vs /l/`）。
   * **三種題型**：
     1. **字母（群）配對音標**：顯示字母群（如 `sh`, `ee`, `a_e`）與發音鈕，拖拉對應音標。
     2. **單字局部挖空**：鎖定非目標音素，僅挖空 1 個目標音素格（專攻長短母音或易混淆音辨別）。
     3. **完整單字音素拆解**：挖空該字全部發音槽，學生依序填入完整音標組合。
   * **輔助模式**：**練習模式**（點擊下方音標選項可聽單音）與**測驗模式**（音標選項靜音，只能聽上方題目音檔）。
   * **題數設定**：5 題 / 10 題 / 15 題。
2. **智慧誘答選項池**：每題自動由正確音素＋該音素的 `confusableIds` 組成 **4～6 張選項卡**，避免滿版 44 個音標造成認知過載。
3. **作答與批改流程**：
   * 拖拉或點擊放入後可隨時點擊已填格子退回選項池。
   * 按下**「送出檢核」**：正確格變綠並鎖定、錯誤格標紅。
   * 提供**「一鍵退回錯卡」**只清空錯誤格重作，以及**「重設本題」**。
   * 全對過關後顯示中文釋義與完整音標，並解鎖「逐音拼讀示範」與「下一題」。
4. **回合結算面板**：顯示得分、正確率、本次錯題清單（含可點擊聽發音的複習列），以及**「只重練錯題」**按鈕，並自動將作答統計與錯題寫入 `localStorage`（老師模式歸屬目前班級、學生模式歸屬個人紀錄）。

---

## 六、本機儲存、多班級進度管理與師生換機碼（`js/storageManager.js`）

為維持純靜態前端（無需登入伺服器即可部署於 GitHub Pages）並滿足「老師多班級授課」與「跨裝置延續進度」的教學現場需求，全站透過 `js/storageManager.js` 統一管理 `localStorage` 與換機碼同步。

### 1. 本機儲存架構（`localStorage`）

* 統一儲存於帶版本號之命名空間 Key：`phonics_classroom_v1`（保留 `schemaVersion` 供日後無痛升級）。
* 支援兩種角色切換（常駐於頂部導覽列）：
  * **👨‍🏫 老師模式（多班級管理）**：管理多個班級檔位，各班獨立記錄教學進度與書籤。
  * **🎓 學生模式（個人自學）**：記錄個人練習熟練度、累積錯題本與匯入的班級已教範圍。
* 任何設定變更、音素進度標記或練習作答皆即時自動寫入 `localStorage`。

### 2. 老師多班級進度管理

* **班級管理（CRUD）**：於「班級與換機碼」彈窗中支援新增、重新命名、複製與刪除班級（首次開啟預設建立「示範班級」），並於頂部導覽列一鍵切換目前班級。
* **各班獨立儲存欄位**：
  * **44 音素教學進度**：以 44 音素標準順序記錄各音素狀態：`0`（未教）、`1`（進行中）、`2`（已教完），並於班級總覽顯示進度條（例：`18 / 44`）。
  * **上次上課書籤**：記住該班最後停留的分類、音素、拼法篩選、單字 ID、卡片／底線視圖、KK/IPA 與語速；切換班級後立即還原上次下課畫面。
  * **班級備忘錄**：每班可撰寫簡短課堂提醒（例：「502班 `th` 清濁音下週複習」）。
  * **班級課堂弱點紀錄**：記錄該班於互動練習區常錯的音素，並與練習區「🎯 本班已教音素」範圍即時聯動。
  * **時間戳提醒**：記錄 `updatedAt` 與 `lastExportedAt`，於介面提示距上次匯出換機碼時間，避免教室公用電腦還原卡清空資料。

### 3. 學生個人學習紀錄

* 獨立保存學生偏好設定（KK/IPA、語速）、各音素練習作答／答對次數（計算熟練度百分比）、跨回合累積的**個人錯題本**（單字與音素），以及匯入老師班級碼後取得的「本班已教音素範圍」。

### 4. 師生換機碼與備份規格

* **精簡壓縮與防呆校驗**：
  * 匯出前先精簡序列化（如將 44 音素進度壓縮成 44 字元的 `0/1/2` 字串），再透過瀏覽器原生 `CompressionStream('deflate-raw')` 壓縮（若舊瀏覽器不支援則自動降級未壓縮格式並以編碼旗標區分），最後轉為 Base64URL 並附上 **前綴 ＋ 4 碼校驗碼**（貼錯或漏字時立即攔截提示）。
* **三種換機碼類型**：
  * **`TCH1-...`（老師全部班級碼）**：一次打包所有班級進度、書籤、備忘與全域設定，供老師於「備課筆電 ↔ 教室觸控大屏／iPad」整批同步。
  * **`CLS1-...`（單一班級進度／派發碼）**：僅打包單一指定班級的教學進度與備忘，供代課交接，或派發給學生匯入以同步「本班已教範圍」。
  * **`STU1-...`（學生個人換機碼）**：打包學生個人偏好、各音素熟練度與個人錯題本，供「學校平板 ↔ 家用電腦」延續練習。
* **匯入預覽與衝突保護**：
  * 貼上換機碼後先解析並顯示預覽摘要（類型、班級名稱／數量、更新時間），由使用者選擇「**合併匯入**（保留本機其他班級，同名班級可更新或另存）」或「**完全覆蓋**」，避免誤覆蓋其他班級紀錄。
* **檔案備份與複習連結**：
  * 同步提供一鍵匯出／匯入 `.json` 完整備份檔。
  * 針對單一班級（`CLS1-...`）支援一鍵產生**學生複習連結**（如 `index.html#cls=CLS1-...`），學生點擊開啟網頁時自動偵測 Hash 並提示匯入該班已教進度。

---

## 七、給 Antigravity 的分階段執行提示詞

建好專案資料夾並放入本 `PROJECT_SPEC.md` 後，建議依序分 4 個階段指揮 Antigravity 實作：

### Phase 1：建立目錄骨架、44 音素與完整單字庫

```text
請閱讀 PROJECT_SPEC.md。先執行 Phase 1：
1. 依規格建立完整目錄結構與 README.md。
2. 嚴格依照規格書第三節的 44 音素對照表，產出完整的 data/phonemes.json。
3. 產出完整的 data/words.json（44 個音素每個至少 6～8 個國中小常見單字，總計 300 字以上，並包含至少 15 組 Magic e 對照字，確保每個單字的 segments 與 phonemeId 完全對應）。
4. 撰寫 scripts/validate_data.py 並直接執行驗證，確保 JSON 語法、所有 phonemeId、magicEPair 與 segments 零錯誤。
```

### Phase 2：音訊管線與 44 音素錄音工具

```text
請依據 PROJECT_SPEC.md 執行 Phase 2：
1. 撰寫 js/audioEngine.js，實作混合音訊邏輯（音素嚴格讀 audio/phonemes/*.mp3 且缺失時顯示提示不唸字母名、單字優先讀 audio/words/*.mp3 並支援 Web Speech API 降級、iPad Safari 解鎖機制與逐音拼讀排程）。
2. 撰寫 scripts/requirements.txt、scripts/generate_words_audio.py（使用 edge-tts 批次產出單字 MP3 並支援斷點續傳）與 scripts/normalize_phonemes.py（使用 pydub 自動去前後靜音與統一音量）。
3. 撰寫 tools/recorder.html，做成可直接於瀏覽器使用的 44 音素錄音工作站（顯示已存在／缺漏狀態、錄音波形、前端自動去靜音、試聽與依 ID 命名單檔／ZIP 打包匯出）。
```

### Phase 3：主程式外框、本機儲存與多班級管理、教學區

```text
請依據 PROJECT_SPEC.md 執行 Phase 3：
1. 建立 index.html、css/styles.css、js/storageManager.js、js/app.js 與 js/teachingView.js。
2. 完整實作 js/storageManager.js（localStorage 持久化、老師多班級 CRUD／進度書籤／備忘、學生個人紀錄、TCH1/CLS1/STU1 壓縮換機碼含校驗與合併/覆蓋匯入、JSON 備份與 #cls= 複習連結偵測）。
3. 完整實作頂部全域工具列（教學／練習切換、角色與班級切換膠囊、KK/IPA 切換、語速控制、音檔完整度檢視彈窗）。
4. 完整實作教學區（5 大分類、焦點音素區含進度標記按鈕、拼法篩選、卡片／底線雙視圖、動態 SVG 拱線、Magic e 開關、遮罩抽問、逐音拼讀動畫與單字庫換字）。
5. 啟動本地靜態伺服器檢查瀏覽器 Console 無錯誤，並確認版面在桌面與 iPad 尺寸皆無跑版。
```

### Phase 4：互動練習區、觸控優化與進度聯動

```text
請依據 PROJECT_SPEC.md 執行 Phase 4：
1. 建立並串接 js/practiceView.js。
2. 完整實作練習範圍（含「本班已教音素」、「個人錯題本」與 6 組易混淆專區）、3 種題型（字母群配對、單字局部挖空、完整音素拆解）、練習／測驗模式切換與智慧誘答池。
3. 實作 Pointer Events 拖拉＋點擊配對雙操作（確保觸控不誤觸頁面捲動）、送出檢核鎖定正確格、一鍵退回錯卡、過關自動拼讀示範與回合結算重練錯題，並將作答統計與錯題即時寫入 storageManager。
4. 進行全流程測試（含換機碼匯出／匯入與多班級切換驗證），並執行 scripts/validate_data.py 確認所有檔案與路徑皆相容 GitHub Pages 靜態部署。
```