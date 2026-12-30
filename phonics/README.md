# Phonics 音標拼讀教室

純靜態前端的「Phonics 自然發音 × 音標拼讀」互動教學與練習網頁，適合國小／國中英語課堂、iPad 與教室大型觸控螢幕使用，並可直接部署至 GitHub Pages。

## 主要特色

- **44 音素標準庫＋300+ 國中小常見單字**：單一資料來源（`data/phonemes.json`、`data/words.json`），支援 KK 音標與 IPA 國際音標即時切換。
- **混合音訊引擎**：單一音素嚴格播放 `./audio/phonemes/{id}.mp3`（缺檔時提示，絕不用 TTS 唸出字母名誤導學生）；完整單字優先播放 `./audio/words/{id}.mp3` 並支援 Web Speech API 降級，內建 iOS/iPadOS Safari 音訊解鎖與逐音拼讀動畫。
- **教學區**：5 大分類色系、焦點音素與清／濁音標示、拼法篩選、卡片／底線雙視圖、動態 SVG Magic e 拱線、Magic e 變身對照、抽問遮罩與隨機換字。
- **互動練習區**：支援「本班已教音素」、「個人錯題本」、6 組易混淆專區與 3 種題型；採 Pointer Events 觸控拖拉＋點擊配對雙操作、智慧誘答池（4～6 張）、送出檢核鎖定正確格、一鍵退回錯卡與回合錯題重練。
- **多班級進度管理與師生換機碼**：免後端即可透過 `localStorage` 自動存檔，並產生壓縮＋校驗的換機碼（`TCH1-` 老師全班級、`CLS1-` 單一班級／派發、`STU1-` 學生個人）、`.json` 備份檔與 `#cls=` 學生複習連結。

## 目錄結構

```text
├── index.html                  # 主應用程式入口（教學區＋互動練習區）
├── css/styles.css              # 全站樣式、5 大色系與觸控響應式排版
├── js/
│   ├── app.js                  # 入口初始化、分頁切換、全域狀態與彈窗管理
│   ├── storageManager.js       # localStorage 持久化、多班級管理與換機碼編解碼
│   ├── audioEngine.js          # 混合音訊引擎（本地 MP3 優先＋單字 TTS 降級）
│   ├── teachingView.js         # 教學區渲染、拼讀舞台、SVG 拱線與 Magic e
│   └── practiceView.js         # 互動練習區（3 題型、Pointer Events 拖拉＋點擊）
├── data/
│   ├── phonemes.json           # 44 音素定義
│   └── words.json              # 300+ 單字庫（含音素切分 segments）
├── audio/
│   ├── phonemes/               # 44 個預錄純音素 MP3（如 ae.mp3）
│   └── words/                  # Edge TTS 批次產生的單字 MP3（如 cake.mp3）
├── tools/recorder.html         # 44 音素本地錄音工作站（去靜音＋ZIP 匯出）
└── scripts/
    ├── requirements.txt        # Python 套件清單
    ├── validate_data.py        # 資料與缺檔檢核報表
    ├── generate_words_audio.py # 批次產生單字 MP3
    └── normalize_phonemes.py   # 音素去靜音與音量標準化
```

## 快速啟動（本地預覽）

因專案使用 ES Modules 與 `fetch` 載入 JSON，請透過本地靜態伺服器開啟（勿直接雙擊 `index.html`）：

```bash
python -m http.server 8000
```

啟動後於瀏覽器開啟：
- 主程式：`http://localhost:8000/`
- 44 音素錄音工作站：`http://localhost:8000/tools/recorder.html`

## 音檔補齊與維護流程

1. **安裝 Python 套件**（需先安裝 `ffmpeg` 供 `pydub` 轉檔）：
   ```bash
   pip install -r scripts/requirements.txt
   ```
2. **批次產生單字 MP3**（預設 `en-US-AriaNeural`，支援斷點續傳）：
   ```bash
   python scripts/generate_words_audio.py
   # 切換語音或強制覆蓋：
   python scripts/generate_words_audio.py --voice en-US-JennyNeural --overwrite
   ```
3. **補齊 44 個純音素檔（兩種方式擇一或混用）**：
   - **線上開源音檔一鍵補齊**（來源：`Orenda-Project/phonics-studio`，僅取 Apache-2.0／MIT 寬鬆授權之美式英語單音 MP3）：
     ```bash
     python scripts/download_phonemes_audio.py
     # 若希望 44 音素統一使用單一 Kokoro 音色：
     python scripts/download_phonemes_audio.py --kokoro-only --overwrite
     ```
   - **真人自錄覆蓋特定音素**：開啟 `http://localhost:8000/tools/recorder.html`，逐一錄製並下載（或一鍵打包 ZIP 解壓）至 `audio/phonemes/`，再執行前後去靜音與音量標準化：
     ```bash
     python scripts/normalize_phonemes.py --remove-source
     ```
4. **驗證資料與音檔完整度**：
   ```bash
   python scripts/validate_data.py
   ```

## 部署至 GitHub Pages

所有資源皆採用相對路徑（`./data/...`、`./audio/...`），直接將本專案推上 GitHub 並於 **Settings → Pages** 選擇主分支根目錄即可部署，相容專案子路徑（`https://<user>.github.io/<repo>/`）。
