"""Vietnamese tokenizer shared by content checks, build and audio generation.

Whitespace syllables are stripped of punctuation, then matched greedily
against the lexicon (longest entry up to five syllables).
"""
import re
import unicodedata

CORE_RE = re.compile(r"^([^\w]*)([\wÀ-ỹĐđ]+(?:['’][\wÀ-ỹĐđ]+)?)([^\w]*)$", re.UNICODE)


def normalize(text):
    return unicodedata.normalize("NFC", text.strip().lower())


def lexicon_lower(lexicon):
    return {normalize(k): v for k, v in lexicon.items()}


def units(sentence):
    out = []
    for raw in sentence.split():
        m = CORE_RE.match(raw)
        if not m:
            out.append({"core": raw, "prefix": "", "suffix": "", "raw": raw})
        else:
            out.append({"core": m.group(2), "prefix": m.group(1), "suffix": m.group(3), "raw": raw})
    return out


def tokenize(sentence, lex):
    """Return tokens: text, term, prefix, suffix.

    `lex` must be keyed by normalized lowercase terms.
    """
    us = units(sentence)
    tokens = []
    i = 0
    while i < len(us):
        matched = None
        for n in range(5, 0, -1):
            if i + n > len(us):
                continue
            if any(us[j]["prefix"] or us[j]["suffix"] for j in range(i, i + n - 1)):
                continue
            key = normalize(" ".join(us[j]["core"] for j in range(i, i + n)))
            if key in lex:
                matched = (n, key)
                break
        if matched:
            n, key = matched
            tokens.append(
                {
                    "text": " ".join(us[j]["core"] for j in range(i, i + n)),
                    "term": key,
                    "prefix": us[i]["prefix"],
                    "suffix": us[i + n - 1]["suffix"],
                }
            )
            i += n
        else:
            u = us[i]
            tokens.append(
                {
                    "text": u["core"],
                    "term": normalize(u["core"]),
                    "prefix": u["prefix"],
                    "suffix": u["suffix"],
                }
            )
            i += 1
    return tokens


def find_phrase(tokens, phrase_vi, lex):
    """Return (start, end) token indices for a phrase, or None."""
    target = [t["term"] for t in tokenize(phrase_vi, lex)]
    if not target:
        return None
    terms = [t["term"] for t in tokens]
    for i in range(len(terms) - len(target) + 1):
        if terms[i : i + len(target)] == target:
            return (i, i + len(target) - 1)
    return None
