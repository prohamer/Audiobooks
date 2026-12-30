# Third-Party Audio & License Notices

本專案程式碼可自由於教學與二次客製化使用；音檔資產來源與授權資訊如下：

## 1. 44 音素純音檔（`audio/phonemes/*.mp3`）

- **目前內建音檔來源**：採用美式英語 `US Female Clear`（`1.0x`，經由 Google Cloud TTS 搭配 IPA 斜線標記生成），並已於本地進行頭尾去靜音與峰值音量標準化（單聲道 44.1kHz / 128kbps MP3）。
- **備選下載來源**：`scripts/download_phonemes_audio.py` 另提供由 [Orenda-Project/phonics-studio](https://github.com/Orenda-Project/phonics-studio) 下載 Kokoro（Apache-2.0）美式女聲單音的選項。
- 若您使用 `tools/recorder.html` 重新錄製並覆蓋 `audio/phonemes/*.mp3`，則該檔案版權歸您本人所有。

## 2. 單字發音檔（`audio/words/*.mp3`）

- 透過 `scripts/generate_words_audio.py` 呼叫開源工具 `edge-tts`（預設美式英語 `en-US-AriaNeural`）批次產生。
- 可隨時透過 `python scripts/generate_words_audio.py --voice <語音名稱> --overwrite` 重新產製或替換為您自錄之音檔。
