"""Validate article content and report dictionary coverage."""
import json
import re
import sys
import unicodedata
from collections import Counter
from pathlib import Path

from vn_tokenizer import find_phrase, lexicon_lower, normalize, tokenize

ROOT = Path(__file__).resolve().parent.parent
ARTICLES = json.loads((ROOT / "content" / "articles.json").read_text(encoding="utf-8"))
LEXICON = lexicon_lower(json.loads((ROOT / "content" / "lexicon.json").read_text(encoding="utf-8")))


def find_duplicate_keys(path):
    raw = path.read_text(encoding="utf-8")
    body = raw[raw.find("{") + 1 : raw.rfind("}")]
    keys = re.findall(r'^  "([^"]+)"\s*:', body, flags=re.M)
    return [k for k, n in Counter(keys).items() if n > 1]


def main():
    missing = Counter()
    missing_examples = {}
    all_terms = Counter()
    phrase_errors = []
    noun_errors = []
    total_sentences = 0

    for art in ARTICLES:
        total_sentences += len(art["sentences"])
        for si, sent in enumerate(art["sentences"]):
            toks = tokenize(sent["vi"], LEXICON)
            for t in toks:
                all_terms[t["term"]] += 1
                if t["term"] not in LEXICON:
                    missing[t["term"]] += 1
                    missing_examples.setdefault(t["term"], (art["id"], si, sent["vi"]))
            for ph in sent.get("phrases", []):
                if find_phrase(toks, ph["vi"], LEXICON) is None:
                    phrase_errors.append((art["id"], si, ph["vi"], [t["term"] for t in toks]))
        for n in art.get("nouns", []):
            key = normalize(n["vi"])
            if key not in LEXICON:
                noun_errors.append((art["id"], n["vi"]))

    print(f"articles={len(ARTICLES)} sentences={total_sentences} lexicon={len(LEXICON)} unique_terms={len(all_terms)}")
    dupes = find_duplicate_keys(ROOT / "content" / "lexicon.json")
    if dupes:
        print(f"duplicate lexicon keys: {dupes}")
    print(f"missing terms: {len(missing)} (occurrences {sum(missing.values())})")
    for term, count in missing.most_common():
        art, si, vi = missing_examples[term]
        print(f"  {term!r} x{count}  [{art} #{si}] {vi}")
    if noun_errors:
        print(f"nouns missing from lexicon: {len(noun_errors)}")
        for x in noun_errors:
            print("  ", x)
    if phrase_errors:
        print(f"phrase alignment errors: {len(phrase_errors)}")
        for x in phrase_errors[:20]:
            print("  ", x)

    used = sorted(all_terms)
    (ROOT / "content" / "used_terms.json").write_text(
        json.dumps(used, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print(f"wrote used_terms.json ({len(used)} terms)")

    return 1 if (missing or phrase_errors or noun_errors or dupes) else 0


if __name__ == "__main__":
    sys.exit(main())
