#!/usr/bin/env python3
"""
讀取 data/words.json，使用 Microsoft Edge TTS 批次產出單字 MP3（audio/words/{id}.mp3）。

用法範例：
  python scripts/generate_words_audio.py
  python scripts/generate_words_audio.py --voice en-US-JennyNeural
  python scripts/generate_words_audio.py --voice en-US-GuyNeural --overwrite
  python scripts/generate_words_audio.py --only cake,cap,cape
"""

from __future__ import annotations

import argparse
import asyncio
import json
import sys
from pathlib import Path

try:
    import edge_tts
except ImportError:
    print("[ERROR] 尚未安裝 edge-tts，請先執行：pip install -r scripts/requirements.txt")
    sys.exit(1)

ROOT = Path(__file__).resolve().parent.parent
WORDS_JSON = ROOT / "data" / "words.json"
OUT_DIR = ROOT / "audio" / "words"


async def synthesize_one(
    sem: asyncio.Semaphore,
    word_id: str,
    word_text: str,
    voice: str,
    rate: str,
    overwrite: bool,
) -> tuple[str, str]:
    out_path = OUT_DIR / f"{word_id}.mp3"
    if out_path.exists() and out_path.stat().st_size > 0 and not overwrite:
        return (word_id, "skipped")

    tmp_path = OUT_DIR / f".{word_id}.tmp.mp3"
    async with sem:
        for attempt in range(1, 4):
            try:
                communicate = edge_tts.Communicate(text=word_text, voice=voice, rate=rate)
                await communicate.save(str(tmp_path))
                if tmp_path.exists() and tmp_path.stat().st_size > 0:
                    tmp_path.replace(out_path)
                    return (word_id, "generated")
            except Exception as exc:
                if tmp_path.exists():
                    tmp_path.unlink(missing_ok=True)
                if attempt == 3:
                    return (word_id, f"error: {exc}")
                await asyncio.sleep(1.2 * attempt)
    return (word_id, "error: unknown")


async def run(args: argparse.Namespace) -> int:
    if not WORDS_JSON.exists():
        print(f"[ERROR] 找不到 {WORDS_JSON}")
        return 1

    words = json.loads(WORDS_JSON.read_text(encoding="utf-8"))
    if args.only:
        allow = {x.strip().lower() for x in args.only.split(",") if x.strip()}
        words = [w for w in words if w["id"] in allow]

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    sem = asyncio.Semaphore(max(1, args.concurrency))

    print(f"開始產出單字音檔：共 {len(words)} 筆 | 語音：{args.voice} | 語速：{args.rate} | 並發：{args.concurrency}")
    tasks = [
        synthesize_one(sem, w["id"], w["word"], args.voice, args.rate, args.overwrite)
        for w in words
    ]

    generated = 0
    skipped = 0
    failed: list[tuple[str, str]] = []

    for idx, coro in enumerate(asyncio.as_completed(tasks), start=1):
        wid, status = await coro
        if status == "generated":
            generated += 1
        elif status == "skipped":
            skipped += 1
        else:
            failed.append((wid, status))
        if idx % 20 == 0 or idx == len(words):
            print(f"  進度：{idx}/{len(words)}（新增 {generated}、略過 {skipped}、失敗 {len(failed)}）")

    print("-" * 56)
    print(f"完成！新增：{generated}，略過：{skipped}，失敗：{len(failed)}")
    if failed:
        for wid, err in failed:
            print(f"  [FAIL] {wid}: {err}")
        return 1
    return 0


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="使用 edge-tts 批次產生 Phonics 單字 MP3")
    parser.add_argument(
        "--voice",
        default="en-US-AriaNeural",
        help="Edge TTS 語音名稱（預設 en-US-AriaNeural，可改 en-US-GuyNeural 或 en-US-JennyNeural）",
    )
    parser.add_argument("--rate", default="+0%", help="語速微調（如 -10%%、+0%%）")
    parser.add_argument("--concurrency", type=int, default=4, help="同時請求上限（預設 4）")
    parser.add_argument("--overwrite", action="store_true", help="覆蓋已存在的 MP3 檔案")
    parser.add_argument("--only", default="", help="僅產生指定單字 ID（以逗號分隔）")
    return parser.parse_args()


if __name__ == "__main__":
    sys.exit(asyncio.run(run(parse_args())))
