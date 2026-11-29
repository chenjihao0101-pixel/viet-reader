"""Fill in missing / truncated audio files with low concurrency.

The first bulk pass can hit Edge TTS throttling. This repair pass retries
missing clips one or two at a time, falls back to the female Edge voice,
then to Google Translate TTS (still Vietnamese, MP3) if needed.
"""
import argparse
import asyncio
import json
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TOOLS = ROOT.parent / ".tools"
if TOOLS.exists():
    sys.path.insert(0, str(TOOLS))

import edge_tts  # noqa: E402

from vn_tokenizer import lexicon_lower, normalize, tokenize  # noqa: E402

ARTICLES = json.loads((ROOT / "content" / "articles.json").read_text(encoding="utf-8"))
LEXICON = lexicon_lower(json.loads((ROOT / "content" / "lexicon.json").read_text(encoding="utf-8")))
manifest_text = (ROOT / "audio" / "manifest.js").read_text(encoding="utf-8")
MANIFEST = json.loads(manifest_text[manifest_text.index("=") + 1 : manifest_text.rindex(";")])

TEXT_BY_PATH = {}
for art in ARTICLES:
    for i, sent in enumerate(art["sentences"]):
        path = MANIFEST["sentences"][f"{art['id']}/{i:02d}"]
        TEXT_BY_PATH[path] = sent["vi"]
        for t in tokenize(sent["vi"], LEXICON):
            TEXT_BY_PATH.setdefault(MANIFEST["terms"][t["term"]], t["text"])
        for ph in sent.get("phrases", []):
            TEXT_BY_PATH.setdefault(MANIFEST["terms"][normalize(ph["vi"])], ph["vi"])
    for n in art.get("nouns", []):
        TEXT_BY_PATH.setdefault(MANIFEST["terms"][normalize(n["vi"])], n["vi"])
for key, path in MANIFEST["terms"].items():
    if path in TEXT_BY_PATH:
        continue
    # words: exact display text is not stored; use the manifest key (lowercase)
    TEXT_BY_PATH[path] = key


def google_tts(text, path):
    q = urllib.parse.quote(text[:190])
    url = f"https://translate.google.com/translate_tts?ie=UTF-8&q={q}&tl=vi&client=tw-ob"
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=30) as r:
        data = r.read()
    if len(data) < 800:
        raise RuntimeError("google returned no audio")
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)


async def synth_edge(text, path, voice, rate, sem):
    async with sem:
        path.parent.mkdir(parents=True, exist_ok=True)
        tts = edge_tts.Communicate(text, voice, rate=rate)
        await tts.save(str(path))
        if path.exists() and path.stat().st_size > 800:
            return True
        raise RuntimeError("empty")


async def repair_one(text, path, sem, delay, google_first=False):
    await asyncio.sleep(delay)
    if google_first:
        try:
            google_tts(text, path)
            return "google"
        except Exception as exc:  # noqa: BLE001
            print(f"  google failed {path.name}: {exc}", flush=True)
    for voice in ("vi-VN-NamMinhNeural", "vi-VN-NamMinhNeural", "vi-VN-HoaiMyNeural"):
        for attempt in range(2):
            try:
                if await synth_edge(text, path, voice, "-6%", sem):
                    return "edge"
            except Exception as exc:  # noqa: BLE001
                await asyncio.sleep(1.5 + attempt)
                print(f"  retry {path.name} {voice.split('-')[-1]}: {exc}", flush=True)
    try:
        google_tts(text, path)
        return "google"
    except Exception as exc:  # noqa: BLE001
        print(f"  FAIL {path.name}: {exc}", flush=True)
        return "fail"


async def run(limit, concurrency, google_first=False):
    missing = []
    for path in sorted(set(TEXT_BY_PATH)):
        full = ROOT / path
        if not full.exists() or full.stat().st_size <= 800:
            missing.append((TEXT_BY_PATH[path], full))
    if limit:
        missing = missing[:limit]
    print(f"missing={len(missing)} concurrency={concurrency} google_first={google_first}", flush=True)
    sem = asyncio.Semaphore(concurrency)
    counts = {"edge": 0, "google": 0, "fail": 0}
    started = time.time()
    tasks = [
        repair_one(text, path, sem, i * 0.05, google_first)
        for i, (text, path) in enumerate(missing)
    ]
    for i, coro in enumerate(asyncio.as_completed(tasks), 1):
        counts[await coro] += 1
        if i % 5 == 0 or i == len(tasks):
            print(f"  {i}/{len(tasks)} edge={counts['edge']} google={counts['google']} fail={counts['fail']} {time.time()-started:.0f}s", flush=True)
    return counts


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--limit", type=int, default=0)
    parser.add_argument("--concurrency", type=int, default=2)
    parser.add_argument("--google", action="store_true", help="use Google TTS first (new articles)")
    args = parser.parse_args()
    counts = asyncio.run(run(args.limit, args.concurrency, args.google))
    print(counts)
    sys.exit(1 if counts["fail"] else 0)
