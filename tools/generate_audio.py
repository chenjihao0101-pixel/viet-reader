"""Generate Vietnamese MP3 clips for sentences, words and phrases.

Requires edge-tts (installed in ../.tools). Idempotent: existing non-empty
files are skipped, so the script can be re-run after adding content.

Usage:
  python tools/generate_audio.py [--voice vi-VN-NamMinhNeural] [--limit N]
                                 [--concurrency 4] [--force]
"""
import argparse
import asyncio
import hashlib
import json
import re
import sys
import time
import unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TOOLS = ROOT.parent / ".tools"
if TOOLS.exists():
    sys.path.insert(0, str(TOOLS))

import edge_tts  # noqa: E402

from vn_tokenizer import find_phrase, lexicon_lower, normalize, tokenize  # noqa: E402

ARTICLES = json.loads((ROOT / "content" / "articles.json").read_text(encoding="utf-8"))
LEXICON_RAW = json.loads((ROOT / "content" / "lexicon.json").read_text(encoding="utf-8"))
LEX = lexicon_lower(LEXICON_RAW)


def slug(text):
    ascii_text = unicodedata.normalize("NFD", text)
    ascii_text = "".join(c for c in ascii_text if unicodedata.category(c) != "Mn")
    ascii_text = ascii_text.replace("đ", "d").replace("Đ", "D")
    ascii_text = re.sub(r"[^a-zA-Z0-9]+", "-", ascii_text).strip("-").lower()
    digest = hashlib.sha1(normalize(text).encode("utf-8")).hexdigest()[:8]
    return f"{ascii_text[:48]}-{digest}"


def collect():
    sentences = []
    terms = {}
    articles = []

    for art in ARTICLES:
        rel = f"audio/articles/{art['id']}.mp3"
        articles.append(
            {
                "id": art["id"],
                "text": " ".join(s["vi"] for s in art["sentences"]),
                "file": rel,
            }
        )
        for i, sent in enumerate(art["sentences"]):
            rel = f"audio/sentences/{art['id']}/{i:02d}.mp3"
            sentences.append({"key": f"{art['id']}/{i:02d}", "text": sent["vi"], "file": rel})
            for t in tokenize(sent["vi"], LEX):
                terms.setdefault(t["term"], t["text"])
            for ph in sent.get("phrases", []):
                terms.setdefault(normalize(ph["vi"]), ph["vi"])
        for n in art.get("nouns", []):
            terms.setdefault(normalize(n["vi"]), n["vi"])

    # Sentence audio is also addressable by its own text (nice for search / future).
    for entry in sentences:
        terms.setdefault(normalize(entry["text"]), entry["text"])

    for key, text in terms.items():
        terms[key] = {"text": text, "file": f"audio/terms/{slug(text)}.mp3"}
    return sentences, terms, articles


async def synth(text, voice, rate, path, sem, force):
    if path.exists() and path.stat().st_size > 800 and not force:
        return "skip"
    async with sem:
        path.parent.mkdir(parents=True, exist_ok=True)
        for attempt in range(4):
            try:
                tts = edge_tts.Communicate(text, voice, rate=rate)
                await tts.save(str(path))
                if path.stat().st_size > 500:
                    return "ok"
                raise RuntimeError("empty audio")
            except Exception as exc:  # noqa: BLE001
                if attempt == 3:
                    print(f"  FAIL {path.name}: {exc}", flush=True)
                    return "fail"
                await asyncio.sleep(1.5 * (attempt + 1))
    return "fail"


async def run(args):
    all_sentences, all_terms, all_articles = collect()
    sentences = all_sentences
    terms = all_terms

    selected_article = None
    if args.article:
        selected_article = next((a for a in all_articles if a["id"] == args.article), None)
        if selected_article is None:
            print(f"article not found: {args.article}", flush=True)
            return 1
        sentences = [s for s in all_sentences if s["key"].startswith(args.article + "/")]
        used_terms = set()
        for art in ARTICLES:
            if art["id"] != args.article:
                continue
            for sent in art["sentences"]:
                for t in tokenize(sent["vi"], LEX):
                    used_terms.add(t["term"])
                for ph in sent.get("phrases", []):
                    used_terms.add(normalize(ph["vi"]))
            for n in art.get("nouns", []):
                used_terms.add(normalize(n["vi"]))
        terms = {k: v for k, v in all_terms.items() if k in used_terms}

    items = [(s["text"], ROOT / s["file"], True if args.article else args.force) for s in sentences]
    items += [(t["text"], ROOT / t["file"], args.force) for t in terms.values()]
    if args.limit:
        items = items[: args.limit]
    print(
        f"clips={len(items)} voice={args.voice} article={args.article or 'ALL'} concurrency={args.concurrency}",
        flush=True,
    )

    sem = asyncio.Semaphore(args.concurrency)
    started = time.time()
    counts = {"ok": 0, "skip": 0, "fail": 0}
    tasks = [synth(text, args.voice, args.rate, path, sem, force) for text, path, force in items]
    for idx, coro in enumerate(asyncio.as_completed(tasks), 1):
        result = await coro
        counts[result] += 1
        if idx % 10 == 0 or idx == len(tasks):
            elapsed = time.time() - started
            print(f"  {idx}/{len(tasks)} ok={counts['ok']} skip={counts['skip']} fail={counts['fail']} {elapsed:.0f}s", flush=True)

    manifest = {
        "voice": args.voice,
        "rate": args.rate,
        "generatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "sentences": {s["key"]: s["file"] for s in all_sentences},
        "articles": {a["id"]: a["file"] for a in all_articles},
        "terms": {k: v["file"] for k, v in all_terms.items()},
    }
    if not args.limit:
        from build_article_timeline import build_all

        print("building synced article audio…", flush=True)
        manifest["articleTimings"] = build_all()
    js = "/* Generated by tools/generate_audio.py — do not edit by hand. */\n"
    js += "window.VI_AUDIO = " + json.dumps(manifest, ensure_ascii=False, indent=2) + ";\n"
    (ROOT / "audio").mkdir(exist_ok=True)
    (ROOT / "audio" / "manifest.js").write_text(js, encoding="utf-8")

    total_bytes = sum(p.stat().st_size for p in (ROOT / "audio").rglob("*.mp3"))
    print(f"done: {counts} total={total_bytes/1024/1024:.1f} MB")
    return counts["fail"]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--voice", default="vi-VN-NamMinhNeural")
    parser.add_argument("--rate", default="-6%")
    parser.add_argument("--article", default="")
    parser.add_argument("--limit", type=int, default=0)
    parser.add_argument("--concurrency", type=int, default=4)
    parser.add_argument("--force", action="store_true")
    args = parser.parse_args()
    (ROOT / "audio").mkdir(exist_ok=True)
    failures = asyncio.run(run(args))
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()
