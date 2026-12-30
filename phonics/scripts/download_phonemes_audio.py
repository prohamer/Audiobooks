#!/usr/bin/env python3
"""
從開源專案 Orenda-Project/phonics-studio（MIT 授權）下載美式英語（US）44 個標準純音素 MP3，
統一採用 Apache-2.0 授權之美式英語模型 Kokoro（af_* 美式女聲），並針對每個音素人工精選
最純正的 IPA 單音檔（避開非英文底層模型與帶多餘母音/子音之樣本），儲存至 audio/phonemes/{id}.mp3。

用法：
  python scripts/download_phonemes_audio.py
  python scripts/download_phonemes_audio.py --overwrite
"""

from __future__ import annotations

import argparse
import concurrent.futures
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "audio" / "phonemes"

REPO_RAW = "https://raw.githubusercontent.com/Orenda-Project/phonics-studio/main"
USER_AGENT = "Phonics-Classroom-Downloader/2.0"

# 人工核對後之 44 個 Kokoro (Apache-2.0) 美式英語純音素最佳檔：(slug, take_number, description)
CURATED_KOKORO_US: dict[str, tuple[str, int, str]] = {
    # A. 短母音 (5)
    "ae": ("short-a", 1, "Kokoro af_heart /ææ/"),
    "eh": ("short-e", 2, "Kokoro af_river /ɛ/"),
    "ih": ("short-i", 1, "Kokoro af_nicole /ɪ/"),
    "aa": ("short-o", 1, "Kokoro af_river /ɑ/"),
    "uh": ("short-u", 2, "Kokoro af_sarah uh"),
    # B. 長母音與雙母音 (10)
    "ei": ("long-a", 1, "Kokoro af_sarah /eɪ/"),
    "ii": ("long-e", 1, "Kokoro af_heart /iː/"),
    "ai": ("long-i", 2, "Kokoro af_river eye (/aɪ/)"),
    "ou": ("long-o", 2, "Kokoro af_river oh (/oʊ/)"),
    "uu": ("long-oo", 1, "Kokoro af_heart oo (/uː/)"),
    "oo_short": ("short-oo", 2, "Kokoro af_nicole /ʊ/"),
    "aw": ("aw-au", 2, "Kokoro af_river aw (/ɔ/)"),
    "au": ("ow-ou", 1, "Kokoro af_river ow (/aʊ/)"),
    "oi": ("oi-oy", 1, "Kokoro af_river oy (/ɔɪ/)"),
    "schwa": ("schwa", 2, "Kokoro af_river /ə/"),
    # C. 單一子音 (18)
    "p": ("stop-p", 2, "Kokoro af_nicole /pə/"),
    "b": ("stop-b", 1, "Kokoro af_river /bə/"),
    "t": ("stop-t", 1, "Kokoro af_sarah /tə/"),
    "d": ("stop-d", 1, "Kokoro af_heart /də/"),
    "k": ("stop-ck", 1, "Kokoro af_river /kə/"),
    "g": ("stop-g", 1, "Kokoro af_river /ɡə/"),
    "f": ("cons-f", 2, "Kokoro af_nicole /ffff/"),
    "v": ("cons-v", 1, "Kokoro af_river /vvv/"),
    "s": ("cons-s", 2, "Kokoro af_river /ssss/"),
    "z": ("cons-z", 1, "Kokoro af_nicole /zzz/"),
    "h": ("cons-h", 2, "Kokoro af_heart /hə/"),
    "m": ("cons-m", 2, "Kokoro af_river /mmm/"),
    "n": ("cons-n", 1, "Kokoro af_river /nnn/"),
    "l": ("cons-l", 1, "Kokoro af_nicole ull (/l/)"),
    "r": ("cons-r", 2, "Kokoro af_sarah /ɹɹɹ/"),
    "w": ("cons-w", 1, "Kokoro af_river /wə/"),
    "y": ("cons-y", 1, "Kokoro af_bella /jə/"),
    "j": ("stop-j", 1, "Kokoro af_bella juh (/dʒ/)"),
    # D. 複合子音 (6)
    "sh": ("digraph-sh", 1, "Kokoro af_nicole /ʃʃʃʃ/"),
    "zh": ("digraph-zh", 2, "Kokoro af_nicole /ʒʒʒ/"),
    "ch": ("digraph-ch", 2, "Kokoro af_heart /tʃə/"),
    "th_voiceless": ("digraph-th-quiet", 1, "Kokoro af_sarah /θθ/"),
    "th_voiced": ("digraph-th-voiced", 1, "Kokoro af_sarah /ððð/"),
    "ng": ("digraph-ng", 2, "Kokoro af_sarah /ŋŋ/"),
    # E. R 控制母音 (5)
    "ar": ("r-ar", 2, "Kokoro af_sarah ar (/ɑr/)"),
    "er": ("r-er", 1, "Kokoro af_sarah err (/ɝ/)"),
    "or": ("r-or", 2, "Kokoro af_river /ɔɹ/"),
    "air": ("r-air", 2, "Kokoro af_heart air (/ɛr/)"),
    "ear": ("r-ear", 2, "Kokoro af_heart ear (/ɪr/)"),
}


def fetch_bytes(url: str) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=20) as resp:
        return resp.read()


def download_one(pid: str, slug: str, take_num: int, desc: str, overwrite: bool) -> tuple[str, str]:
    out_path = OUT_DIR / f"{pid}.mp3"
    if out_path.exists() and out_path.stat().st_size > 0 and not overwrite:
        return (pid, "skipped")

    url = f"{REPO_RAW}/public/voices/us/{slug}/{take_num}.mp3"
    tmp_path = OUT_DIR / f".{pid}.tmp.mp3"
    for attempt in range(1, 4):
        try:
            data = fetch_bytes(url)
            if len(data) < 500:
                raise RuntimeError(f"檔案過小 ({len(data)} bytes)")
            tmp_path.write_bytes(data)
            tmp_path.replace(out_path)
            return (pid, f"ok ({desc}, #{take_num}, {len(data) // 1024}KB)")
        except Exception as exc:
            tmp_path.unlink(missing_ok=True)
            if attempt == 3:
                return (pid, f"error: {exc}")
    return (pid, "error: unknown")


def main() -> int:
    parser = argparse.ArgumentParser(description="下載開源 Kokoro 美式英語 44 音素 MP3 至 audio/phonemes/")
    parser.add_argument("--overwrite", action="store_true", help="覆蓋已存在的音素 MP3")
    args = parser.parse_args()

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    print(f"開始下載 {len(CURATED_KOKORO_US)} 個 Kokoro (Apache-2.0) 美式英語音素 MP3 至 {OUT_DIR} ...")

    downloaded = 0
    skipped = 0
    failed = []

    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
        futs = [
            pool.submit(download_one, pid, slug, num, desc, args.overwrite)
            for pid, (slug, num, desc) in CURATED_KOKORO_US.items()
        ]
        for fut in concurrent.futures.as_completed(futs):
            pid, status = fut.result()
            if status == "skipped":
                skipped += 1
            elif status.startswith("ok"):
                downloaded += 1
                print(f"  [OK] {pid:<14} -> {status}")
            else:
                failed.append((pid, status))
                print(f"  [FAIL] {pid:<14} -> {status}")

    print("-" * 60)
    print(f"完成！新增/更新：{downloaded}，略過：{skipped}，失敗：{len(failed)}")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
