#!/usr/bin/env python3
"""
掃描 audio/phonemes/ 內的 .wav / .webm / .ogg / .m4a / .mp3 檔案，
自動裁切頭尾靜音、統一標準化音量，並輸出乾淨的 audio/phonemes/{id}.mp3。

需事先安裝 pydub 與系統 ffmpeg：
  pip install -r scripts/requirements.txt

用法範例：
  python scripts/normalize_phonemes.py
  python scripts/normalize_phonemes.py --threshold -38 --target-dbfs -16 --remove-source
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

try:
    from pydub import AudioSegment
    from pydub.silence import detect_leading_silence
except ImportError:
    print("[ERROR] 尚未安裝 pydub，請先執行：pip install -r scripts/requirements.txt")
    sys.exit(1)

ROOT = Path(__file__).resolve().parent.parent
PHONEMES_JSON = ROOT / "data" / "phonemes.json"
PHONEMES_DIR = ROOT / "audio" / "phonemes"
SUPPORTED_EXTS = (".wav", ".webm", ".ogg", ".m4a", ".mp3")


def trim_silence(seg: AudioSegment, silence_thresh: float, chunk_size: int = 5, pad_ms: int = 18) -> AudioSegment:
    start_trim = detect_leading_silence(seg, silence_threshold=silence_thresh, chunk_size=chunk_size)
    end_trim = detect_leading_silence(seg.reverse(), silence_threshold=silence_thresh, chunk_size=chunk_size)
    duration = len(seg)
    if start_trim + end_trim >= duration:
        return seg
    start_pos = max(0, start_trim - pad_ms)
    end_pos = min(duration, duration - end_trim + pad_ms)
    return seg[start_pos:end_pos]


def match_target_dbfs(seg: AudioSegment, target_dbfs: float) -> AudioSegment:
    if seg.dBFS == float("-inf"):
        return seg
    change = target_dbfs - seg.dBFS
    # 避免過度放大純底噪，上限 +24 dB
    change = max(-24.0, min(24.0, change))
    normalized = seg.apply_gain(change)
    # 防止破音削波（保留 -1 dBFS 餘裕）
    if normalized.max_dBFS > -1.0:
        normalized = normalized.apply_gain(-1.0 - normalized.max_dBFS)
    return normalized


def main() -> int:
    parser = argparse.ArgumentParser(description="批次修剪 phonemes 音素檔靜音並統一音量輸出 MP3")
    parser.add_argument("--threshold", type=float, default=-40.0, help="靜音偵測門檻 dBFS（預設 -40.0）")
    parser.add_argument("--target-dbfs", type=float, default=-16.0, help="目標音量 dBFS（預設 -16.0）")
    parser.add_argument("--pad-ms", type=int, default=18, help="頭尾保留緩衝毫秒（預設 18ms，避免切到爆破音）")
    parser.add_argument("--remove-source", action="store_true", help="轉成 MP3 後刪除原始 .wav/.webm 檔")
    args = parser.parse_args()

    PHONEMES_DIR.mkdir(parents=True, exist_ok=True)
    valid_ids = {p["id"] for p in json.loads(PHONEMES_JSON.read_text(encoding="utf-8"))}

    # 依音素 stem 分組；若同 stem 同時有 .wav/.webm 與 .mp3，優先以無損來源重新輸出
    candidates: dict[str, Path] = {}
    priority = {".wav": 0, ".webm": 1, ".m4a": 2, ".ogg": 3, ".mp3": 4}
    for f in PHONEMES_DIR.iterdir():
        if not f.is_file() or f.suffix.lower() not in SUPPORTED_EXTS:
            continue
        stem = f.stem
        if stem not in candidates or priority[f.suffix.lower()] < priority[candidates[stem].suffix.lower()]:
            candidates[stem] = f

    if not candidates:
        print(f"在 {PHONEMES_DIR} 找不到任何音檔（支援：{', '.join(SUPPORTED_EXTS)}）。")
        return 0

    processed = 0
    for stem, src_path in sorted(candidates.items()):
        if stem not in valid_ids:
            print(f"  [WARN] 檔名 '{stem}' 不在 44 音素標準 ID 中，仍會處理。")
        try:
            audio = AudioSegment.from_file(src_path)
            orig_ms = len(audio)
            trimmed = trim_silence(audio, silence_thresh=args.threshold, pad_ms=args.pad_ms)
            normalized = match_target_dbfs(trimmed, target_dbfs=args.target_dbfs)
            normalized = normalized.fade_in(6).fade_out(10).set_channels(1).set_frame_rate(44100)

            out_path = PHONEMES_DIR / f"{stem}.mp3"
            tmp_path = PHONEMES_DIR / f".{stem}.tmp.mp3"
            normalized.export(tmp_path, format="mp3", bitrate="128k")
            tmp_path.replace(out_path)

            print(f"  [OK] {src_path.name:<20} -> {out_path.name:<18} ({orig_ms}ms -> {len(normalized)}ms, {normalized.dBFS:.1f} dBFS)")
            processed += 1

            if args.remove_source and src_path.resolve() != out_path.resolve():
                src_path.unlink(missing_ok=True)
        except Exception as exc:
            print(f"  [FAIL] {src_path.name}: {exc}")

    print("-" * 60)
    print(f"處理完成：共標準化 {processed} 個音素檔。")
    return 0


if __name__ == "__main__":
    sys.exit(main())
