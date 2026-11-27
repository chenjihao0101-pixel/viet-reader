"""Verify that every sentence, word, phrase and noun has a usable MP3."""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))
from vn_tokenizer import lexicon_lower, normalize, tokenize  # noqa: E402

ARTICLES = json.loads((ROOT / "content" / "articles.json").read_text(encoding="utf-8"))
LEXICON = lexicon_lower(json.loads((ROOT / "content" / "lexicon.json").read_text(encoding="utf-8")))

manifest_text = (ROOT / "audio" / "manifest.js").read_text(encoding="utf-8")
manifest = json.loads(manifest_text[manifest_text.index("=") + 1 : manifest_text.rindex(";")])

expected = {}
timing_errors = []


def add(path, label, key):
    expected.setdefault(path, (label, key))


for art in ARTICLES:
    path = manifest.get("articles", {}).get(art["id"])
    if not path:
        expected[f"missing-article::{art['id']}"] = ("article-manifest", art["id"])
    else:
        add(path, "article", art["id"])
    timing = manifest.get("articleTimings", {}).get(art["id"])
    if not timing or not timing.get("sentences"):
        timing_errors.append((art["id"], "missing timings"))
    elif len(timing["sentences"]) != len(art["sentences"]):
        timing_errors.append((art["id"], f"timing count {len(timing['sentences'])} != {len(art['sentences'])}"))
    else:
        prev = 0.0
        for i, t in enumerate(timing["sentences"]):
            if abs(t["start"] - prev) > 0.002 or t["end"] <= t["start"]:
                timing_errors.append((art["id"], f"bad timing at sentence {i}: {t}"))
                break
            prev = t["end"]
    for i, sent in enumerate(art["sentences"]):
        key = f"{art['id']}/{i:02d}"
        path = manifest.get("sentences", {}).get(key)
        if not path:
            expected[f"missing-sentence::{key}"] = ("sentence-manifest", key)
        else:
            add(path, "sentence", key)
        for t in tokenize(sent["vi"], LEXICON):
            path = manifest.get("terms", {}).get(t["term"])
            if not path:
                expected[f"missing-term::{t['term']}"] = ("term-manifest", t["term"])
            else:
                add(path, "term", t["term"])
        for ph in sent.get("phrases", []):
            key = normalize(ph["vi"])
            path = manifest.get("terms", {}).get(key)
            if not path:
                expected[f"missing-phrase::{key}"] = ("phrase-manifest", key)
            else:
                add(path, "phrase", key)
    for n in art.get("nouns", []):
        key = normalize(n["vi"])
        path = manifest.get("terms", {}).get(key)
        if not path:
            expected[f"missing-noun::{key}"] = ("noun-manifest", key)
        else:
            add(path, "noun", key)

missing = []
small = []
for path, (label, key) in expected.items():
    full = ROOT / path
    if not full.exists():
        missing.append((label, key, path))
    elif full.stat().st_size < 800:
        small.append((label, key, path, full.stat().st_size))

total_bytes = sum(p.stat().st_size for p in (ROOT / "audio").rglob("*.mp3"))
print(f"expected paths={len(expected)} total={total_bytes/1024/1024:.2f} MB")
print(f"missing={len(missing)} small={len(small)} timing_errors={len(timing_errors)}")
for row in (missing + small)[:60]:
    print(" ", row)
for row in timing_errors[:20]:
    print(" timing", row)
if len(missing) + len(small) > 60:
    print(f" ... {len(missing)+len(small)-60} more")
sys.exit(1 if missing or small or timing_errors else 0)
