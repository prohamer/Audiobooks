---
name: customize-phonics
description: >-
  Use this skill when the user wants to customize this Phonics classroom project:
  adding or editing vocabulary words/units, generating or replacing word/phoneme MP3 audio,
  adding confusable-sound practice sets, or adjusting colors and classroom defaults.
---

# Customize Phonics Classroom

Follow the matching workflow below whenever modifying content, audio, or UI in this repository.

## Workflow A: Add or Edit Vocabulary Words

1. Inspect existing schemas in `data/phonemes.json` (44 fixed ASCII IDs) and `data/words.json`.
2. Add or edit word entries in `data/words.json`, ensuring:
   - `id` matches `^[a-z0-9_]+$` and is unique; `audio` is `"./audio/words/{id}.mp3"`.
   - `primaryPhoneme` exists in `data/phonemes.json` and appears in `segments`.
   - Concatenating every `segment.text` equals `word` (case-insensitive).
   - Every segment's `type` matches its phoneme's `category` (or `"silent"` when `phonemeId` is `null`).
   - Use `"mark": "dot"` for single-letter short vowels/consonants, `"underline"` for multi-letter graphemes / long vowels / digraphs / r-controlled vowels, and `"split_start"` (`pairIndex`) + `"split_end"` for Magic e words.
   - If `magicEPair` is set, both words must reference each other symmetrically.
3. Generate MP3 audio for the newly added words (skips existing files automatically):
   ```bash
   python scripts/generate_words_audio.py
   ```
   To regenerate only specific words:
   ```bash
   python scripts/generate_words_audio.py --only word1,word2 --overwrite
   ```
4. Run full validation and verify `0` errors:
   ```bash
   python scripts/validate_data.py
   ```

## Workflow B: Replace Word Voice or Phoneme Audio

- **Switch all word audio to another Edge TTS voice** (e.g., `en-US-GuyNeural`, `en-US-JennyNeural`, `en-US-AriaNeural`):
  ```bash
  python scripts/generate_words_audio.py --voice en-US-JennyNeural --overwrite
  ```
- **Switch all 44 phonemes to one consistent open-licensed voice (Kokoro Apache-2.0)**:
  ```bash
  python scripts/download_phonemes_audio.py --kokoro-only --overwrite
  ```
- **Normalize custom recorded phoneme WAV/WebM files placed in `audio/phonemes/`**:
  ```bash
  python scripts/normalize_phonemes.py --remove-source
  ```
- Always finish by running `python scripts/validate_data.py`.

## Workflow C: Add a New Confusable Practice Set or Re-Theme Colors

- **New confusable set**:
  1. Add a new `<option value="conf_xxx">...</option>` inside `#prac-scope` in `index.html`.
  2. Add the matching `conf_xxx: ['id1', 'id2']` entry to `CONFUSABLE_SCOPES` in `js/practiceView.js`.
- **Re-theme the 5 phoneme category colors**:
  - Edit the `--cat-short-*`, `--cat-long-*`, `--cat-cons-*`, `--cat-dig-*`, `--cat-rctrl-*` custom properties in `:root` inside `css/styles.css`.
- **Verify in browser**:
  - Start `python -m http.server 8000` and verify desktop + iPad (~768px) layouts have zero console errors and zero horizontal overflow.
