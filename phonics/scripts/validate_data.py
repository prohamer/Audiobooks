#!/usr/bin/env python3
"""
檢核 Phonics 音標拼讀教室的資料完整性與音檔缺漏報表。

驗證項目：
1. data/phonemes.json：共 44 音素、ID 唯讀 ASCII、confusableIds 皆存在、分類與相對路徑正確。
2. data/words.json：ID 唯一、primaryPhoneme 與所有 segment.phonemeId 存在、
   segments 拼接等於 word、split_start/split_end 的 pairIndex 正確、magicEPair 雙向成對。
3. 每個音素作為 primaryPhoneme 與出現總數統計（目標總字數 >= 300，Magic e 對照組 >= 15）。
4. audio/phonemes/ 與 audio/words/ 缺檔報表。
"""

from __future__ import annotations

import json
import re
import sys
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"
AUDIO_PHONEMES_DIR = ROOT / "audio" / "phonemes"
AUDIO_WORDS_DIR = ROOT / "audio" / "words"

VALID_CATEGORIES = {"short_vowel", "long_vowel", "consonant", "digraph", "r_controlled"}
VALID_MARKS = {"dot", "underline", "split_start", "split_end"}
ASCII_ID_RE = re.compile(r"^[a-z0-9_]+$")


def load_json(path: Path):
    with path.open("r", encoding="utf-8") as f:
        return json.load(f)


def main() -> int:
    errors: list[str] = []
    warnings: list[str] = []

    phonemes_path = DATA_DIR / "phonemes.json"
    words_path = DATA_DIR / "words.json"

    if not phonemes_path.exists():
        print(f"[ERROR] 找不到 {phonemes_path}")
        return 1
    if not words_path.exists():
        print(f"[ERROR] 找不到 {words_path}")
        return 1

    phonemes = load_json(phonemes_path)
    words = load_json(words_path)

    # 1. 驗證 phonemes.json
    if len(phonemes) != 44:
        errors.append(f"phonemes.json 應為 44 個音素，目前為 {len(phonemes)} 個。")

    phoneme_map: dict[str, dict] = {}
    for p in phonemes:
        pid = p.get("id", "")
        if not ASCII_ID_RE.match(pid):
            errors.append(f"音素 ID 非純 ASCII 小寫/底線：{pid!r}")
        if pid in phoneme_map:
            errors.append(f"重複的音素 ID：{pid}")
        phoneme_map[pid] = p

        cat = p.get("category")
        if cat not in VALID_CATEGORIES:
            errors.append(f"音素 {pid} 的 category 無效：{cat!r}")
        if p.get("voicing") not in {"voiced", "voiceless"}:
            errors.append(f"音素 {pid} 的 voicing 無效：{p.get('voicing')!r}")
        expected_audio = f"./audio/phonemes/{pid}.mp3"
        if p.get("audio") != expected_audio:
            errors.append(f"音素 {pid} 的 audio 路徑應為 {expected_audio}，目前為 {p.get('audio')!r}")

    for pid, p in phoneme_map.items():
        for cid in p.get("confusableIds", []):
            if cid not in phoneme_map:
                errors.append(f"音素 {pid} 的 confusableId {cid!r} 不存在。")

    # 2. 驗證 words.json
    word_map: dict[str, dict] = {}
    primary_counts: Counter[str] = Counter()
    segment_counts: Counter[str] = Counter()

    for w in words:
        wid = w.get("id", "")
        word_text = w.get("word", "")
        if not ASCII_ID_RE.match(wid):
            errors.append(f"單字 ID 非純 ASCII 小寫/底線：{wid!r}")
        if wid in word_map:
            errors.append(f"重複的單字 ID：{wid}")
        word_map[wid] = w

        if not w.get("zh"):
            errors.append(f"單字 {wid} 缺少中文解釋 zh。")

        primary = w.get("primaryPhoneme")
        if primary not in phoneme_map:
            errors.append(f"單字 {wid} 的 primaryPhoneme {primary!r} 不存在。")
        else:
            primary_counts[primary] += 1

        expected_audio = f"./audio/words/{wid}.mp3"
        if w.get("audio") != expected_audio:
            errors.append(f"單字 {wid} 的 audio 路徑應為 {expected_audio}，目前為 {w.get('audio')!r}")

        segs = w.get("segments", [])
        if not segs:
            errors.append(f"單字 {wid} 沒有 segments。")
            continue

        reconstructed = "".join(s.get("text", "") for s in segs)
        if reconstructed.lower() != word_text.lower():
            errors.append(f"單字 {wid} segments 拼接結果 {reconstructed!r} != word {word_text!r}")

        has_primary_in_segs = False
        for idx, s in enumerate(segs):
            pid = s.get("phonemeId")
            stype = s.get("type")
            mark = s.get("mark")
            if mark not in VALID_MARKS:
                errors.append(f"單字 {wid} segment[{idx}] mark 無效：{mark!r}")
            if pid is None:
                if stype != "silent":
                    errors.append(f"單字 {wid} segment[{idx}] phonemeId=null 但 type={stype!r}（應為 'silent'）。")
            else:
                if pid not in phoneme_map:
                    errors.append(f"單字 {wid} segment[{idx}] phonemeId {pid!r} 不存在。")
                else:
                    expected_type = phoneme_map[pid]["category"]
                    if stype != expected_type:
                        errors.append(
                            f"單字 {wid} segment[{idx}] ({s.get('text')}) type={stype!r} 與音素 {pid} 分類 {expected_type!r} 不符。"
                        )
                    segment_counts[pid] += 1
                    if pid == primary:
                        has_primary_in_segs = True

            if mark == "split_start":
                pair_idx = s.get("pairIndex")
                if not isinstance(pair_idx, int) or not (0 <= pair_idx < len(segs)):
                    errors.append(f"單字 {wid} segment[{idx}] split_start 缺少有效 pairIndex：{pair_idx!r}")
                elif segs[pair_idx].get("mark") != "split_end":
                    errors.append(f"單字 {wid} segment[{idx}] pairIndex={pair_idx} 指向的 segment 非 split_end。")

        if primary in phoneme_map and not has_primary_in_segs:
            errors.append(f"單字 {wid} 的 primaryPhoneme={primary!r} 未出現在其 segments 中。")

    # 3. 驗證 magicEPair 雙向成對
    magic_pairs: set[tuple[str, str]] = set()
    for wid, w in word_map.items():
        pair = w.get("magicEPair")
        if pair is None:
            continue
        if pair not in word_map:
            errors.append(f"單字 {wid} 的 magicEPair {pair!r} 不存在。")
        else:
            back = word_map[pair].get("magicEPair")
            if back != wid:
                errors.append(f"Magic e 未雙向配對：{wid} -> {pair}，但 {pair} -> {back!r}")
            else:
                magic_pairs.add(tuple(sorted((wid, pair))))

    # 4. 檢查各音素單字量
    under_target = []
    for p in phonemes:
        pid = p["id"]
        c_primary = primary_counts[pid]
        c_any = sum(1 for w in words if any(s.get("phonemeId") == pid for s in w["segments"]))
        if c_primary < 6:
            under_target.append((pid, c_primary, c_any))

    if len(words) < 300:
        warnings.append(f"單字總數 {len(words)} 低於 300 字目標。")
    if len(magic_pairs) < 15:
        warnings.append(f"Magic e 對照組僅 {len(magic_pairs)} 組，低於 15 組目標。")
    for pid, c_primary, c_any in under_target:
        warnings.append(f"音素 {pid} 作為主音素的單字僅 {c_primary} 個（總出現 {c_any} 字，建議 >= 6）。")

    # 5. 檢查音檔狀態
    missing_phoneme_audio = [
        p["id"] for p in phonemes if not (AUDIO_PHONEMES_DIR / f"{p['id']}.mp3").exists()
    ]
    missing_word_audio = [
        w["id"] for w in words if not (AUDIO_WORDS_DIR / f"{w['id']}.mp3").exists()
    ]

    # 印出報表
    print("=" * 64)
    print("Phonics 音標拼讀教室｜資料與音檔檢核報表")
    print("=" * 64)
    print(f"音素總數：{len(phonemes)} / 44")
    print(f"單字總數：{len(words)} 字")
    print(f"Magic e 對照組：{len(magic_pairs)} 組")
    print("-" * 64)
    print(f"{'ID':<14} {'分類':<13} {'主音素字數':>10} {'總出現字數':>10}")
    for p in phonemes:
        pid = p["id"]
        c_any = sum(1 for w in words if any(s.get("phonemeId") == pid for s in w["segments"]))
        print(f"{pid:<14} {p['category']:<13} {primary_counts[pid]:>10} {c_any:>10}")

    print("-" * 64)
    print(f"音素 MP3 就緒：{len(phonemes) - len(missing_phoneme_audio)} / {len(phonemes)}")
    if missing_phoneme_audio:
        preview = ", ".join(missing_phoneme_audio[:12])
        suffix = f" ...等共 {len(missing_phoneme_audio)} 檔" if len(missing_phoneme_audio) > 12 else ""
        print(f"  尚缺音素檔：{preview}{suffix}")

    print(f"單字 MP3 就緒：{len(words) - len(missing_word_audio)} / {len(words)}")
    if missing_word_audio:
        preview = ", ".join(missing_word_audio[:12])
        suffix = f" ...等共 {len(missing_word_audio)} 檔" if len(missing_word_audio) > 12 else ""
        print(f"  尚缺單字檔：{preview}{suffix}")

    print("-" * 64)
    if warnings:
        print(f"[WARNINGS] 共 {len(warnings)} 項提醒：")
        for msg in warnings:
            print(f"  - {msg}")
    if errors:
        print(f"[ERRORS] 共 {len(errors)} 項錯誤：")
        for msg in errors:
            print(f"  - {msg}")
        return 1

    print("[OK] 資料結構、44 音素 ID、segments 與 Magic e 配對檢核全部通過（0 錯誤）！")
    return 0


if __name__ == "__main__":
    sys.exit(main())
