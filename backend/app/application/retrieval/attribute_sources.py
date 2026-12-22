"""Checks an answer against the excerpts it was written from.

The model's own [N] marks are often missing or point at the wrong excerpt, and a search
score says how similar a document is to the question, not whether the answer is right.
So both the marks and the shown percentage are worked out here from the answer itself:
which excerpt really contains the figures, names and words of each line.
"""
import re
import unicodedata

_MARK_RE = re.compile(r"\s*\[(\d{1,2}(?:\s*,\s*\d{1,2})*)\]")
_NUMBER_RE = re.compile(r"\d+(?:[.,]\d+)*")
_WORD_RE = re.compile(r"[^\W\d_]+(?:['’][^\W\d_]+)?")
_TABLE_LINE_RE = re.compile(r"^\s*\|")
_TABLE_RULE_RE = re.compile(r"^\s*\|[\s:|-]+\|?\s*$")
_SENTENCE_RE = re.compile(r"(?<=[.!?。])\s+(?=\S)")

_NUMBER_WORDS = {w: str(n) for n, w in enumerate(
    "one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen".split(), 1)}
# "một" also means "a" and "năm" also means "year", so alone they are not counted as figures.
_VI_DIGITS = {"một": 1, "mốt": 1, "hai": 2, "ba": 3, "bốn": 4, "tư": 4, "năm": 5, "lăm": 5, "sáu": 6, "bảy": 7, "tám": 8, "chín": 9}
_VI_NUMBER_RE = re.compile(r"\bmười(?:\s+(một|hai|ba|bốn|lăm|sáu|bảy|tám|chín))?\b|\b(hai|ba|bốn|sáu|bảy|tám|chín)\b")
# "According to [1], ..." reads broken once the mark moves to the end of the sentence.
_MARK_OPENER_RE = re.compile(r"^(\s*(?:[-*]\s+)?)(?:theo|according to|as stated in|based on|per)\s*\[\d{1,2}\]\s*,?\s*(\S)", re.IGNORECASE)
_COMMON_WORDS = set(
    "the a an and or of to in on at for from by with is are was were be been has have had it its this that these those "
    "as if not no you your they their we our can may must will would should per each every any all also than then there "
    "here which who what when where how plus more most less into up about document documents company "
    "là và của các những cho với một có không được trong khi thì này đó từ đến theo tại về hoặc bạn tôi mỗi cũng như sẽ "
    "đã đang phải bị ra vào trên dưới người tài liệu công ty".split())

# A sentence that says the documents do not hold the answer has no source.
_NOT_FOUND_RE = re.compile(
    r"\b(?:documents?|excerpts?|context|sources?|files?|information|materials?)\b[^.\n]{0,80}?\b(?:not|no|n[o']t|neither|doesn['’]?t|don['’]?t|isn['’]?t)\b"
    r"|\b(?:no|not any)\s+(?:relevant\s+|specific\s+)?(?:information|mention|details?|documents?)\b"
    r"|\bnot\s+(?:mentioned|stated|specified|provided|listed|found|included|available)\b"
    r"|(?:tài liệu|dữ liệu|đoạn trích|ngữ cảnh|nguồn)[^.\n]{0,80}?không\s+(?:có|chứa|nêu|đề cập|cung cấp|nhắc|ghi|liệt kê)"
    r"|không\s+(?:có|tìm thấy|tìm được)\s+(?:thông tin|tài liệu|dữ liệu)"
    r"|(?:記載|情報|言及)[^。\n]{0,20}(?:ありません|ない|見つかりません)",
    re.IGNORECASE,
)

_NUMBER_WEIGHT = 3.0
_NAME_WEIGHT = 2.0
# An excerpt must hold at least this share of a line to be shown as its source.
_MIN_SUPPORT = 0.45
# A mark written by the model stays if its excerpt is nearly as good as the best one.
_KEEP_MARK = 0.75
# Across languages only figures and names can be compared, and one small figure fits many
# documents. There the words of the question decide, and a mark has to fit nearly as well.
_KEEP_MARK_ACROSS = 0.9
_TOPIC_WEIGHT = 0.1
_TOPIC_WEIGHT_ACROSS = 0.5


def _normal(text: str) -> str:
    return unicodedata.normalize("NFC", text or "")


def _number(text: str) -> str:
    """One spelling per value: 60,000 and 60.000 and 60000 are equal, 4.5 and 4,5 too."""
    if re.fullmatch(r"\d{1,3}(?:[.,]\d{3})+", text):
        return re.sub(r"[.,]", "", text)
    value = text.replace(",", ".")
    return re.sub(r"\.0+$", "", value) if value.count(".") == 1 else value


def _numbers(text: str) -> set[str]:
    found = {_number(n) for n in _NUMBER_RE.findall(text)}
    found |= {_NUMBER_WORDS[w] for w in _WORD_RE.findall(text.casefold()) if w in _NUMBER_WORDS}
    for m in _VI_NUMBER_RE.finditer(text.casefold()):
        found.add(str(_VI_DIGITS[m[2]] if m[2] else 10 + _VI_DIGITS.get(m[1], 0)))
    return found


def _words(text: str) -> set[str]:
    return {w for w in _WORD_RE.findall(text.casefold()) if len(w) > 1 and w not in _COMMON_WORDS and w not in _NUMBER_WORDS}


def _names(text: str) -> set[str]:
    """Capitalised words that do not open the sentence. They survive translation."""
    names = set()
    for sentence in _SENTENCE_RE.split(text):
        names |= {w.casefold() for w in _WORD_RE.findall(sentence)[1:] if w[0].isupper() and len(w) > 2}
    return names - _COMMON_WORDS


def _stems(text: str) -> set[str]:
    """Word beginnings, so that 'approve' meets 'approval' and 'remote' meets 'remotely'."""
    return {w[:5] for w in _words(_normal(text)) if len(w) > 2}


class _Excerpt:
    def __init__(self, text: str):
        text = _normal(text)
        self.numbers, self.words = _numbers(text), _words(text)
        self.lines = [(_numbers(line) | _words(line), _stems(line)) for line in re.split(r"[\n.!?。]+\s*", text) if line.strip()]

    def topic_fit(self, facts: set[str], topic: set[str]) -> float:
        """How well the line that holds one of the facts matches the question (0..1)."""
        if not topic:
            return 0.0
        return max((len(topic & stems) for held, stems in self.lines if not facts or facts & held), default=0) / len(topic)


def _is_vietnamese(words: set[str]) -> bool:
    marked = sum(1 for w in words if any(unicodedata.decomposition(c) or c == "đ" for c in w))
    return bool(words) and marked / len(words) > 0.3


def _support(text: str, excerpt: _Excerpt) -> float | None:
    """The share of the figures, names and words of text that the excerpt holds. None if
    the text has nothing to check, as in 'Here is the table:'."""
    text = _normal(_MARK_RE.sub("", text))
    words, names, numbers = _words(text), _names(text), _numbers(text)
    # Words cannot be compared across languages, figures and names can.
    if _is_vietnamese(words) != _is_vietnamese(excerpt.words):
        words = set()
    words -= names
    total = _NUMBER_WEIGHT * len(numbers) + _NAME_WEIGHT * len(names) + len(words)
    if not numbers and not names and len(words) < 3:
        return None
    held = (_NUMBER_WEIGHT * len(numbers & excerpt.numbers) + _NAME_WEIGHT * len(names & excerpt.words)
            + len(words & excerpt.words))
    return held / total


def says_not_found(text: str) -> bool:
    return bool(_NOT_FOUND_RE.search(text))


def _blocks(answer: str) -> list[tuple[str, bool]]:
    """Lines of the answer, with a whole table as one block."""
    blocks: list[tuple[str, bool]] = []
    for line in answer.split("\n"):
        is_table = bool(_TABLE_LINE_RE.match(line))
        if is_table and blocks and blocks[-1][1]:
            blocks[-1] = (blocks[-1][0] + "\n" + line, True)
        else:
            blocks.append((line, is_table))
    return blocks


def _pick(text: str, excerpts: list[_Excerpt], marked: list[int], topic: set[str]) -> tuple[int, float] | None:
    """The excerpt that backs this text, and how much of the text it holds."""
    scores = [_support(text, e) for e in excerpts]
    if not scores or scores[0] is None and all(s is None for s in scores):
        return None
    values = [s or 0.0 for s in scores]
    plain = _normal(text)
    facts = _numbers(plain) | _names(plain)
    vietnamese = _is_vietnamese(_words(plain))
    fits = []
    for i, e in enumerate(excerpts):
        across = vietnamese != _is_vietnamese(e.words)
        fit = e.topic_fit(facts, topic)
        if across and topic and not fit:
            values[i] = 0.0
        fits.append(values[i] and values[i] + (_TOPIC_WEIGHT_ACROSS if across else _TOPIC_WEIGHT) * fit)
    best = max(range(len(fits)), key=lambda i: fits[i])
    keep = _KEEP_MARK if vietnamese == _is_vietnamese(excerpts[best].words) else _KEEP_MARK_ACROSS
    for i in marked:
        if 0 <= i < len(fits) and fits[i] and fits[i] >= keep * fits[best]:
            best = i
            break
    return best, values[best]


def attribute(answer: str, contents: list[str], question: str = "") -> dict:
    """Returns the answer with corrected [N] marks, the support of each source that is
    really used ({index: 0..1}) and the support of the whole answer (None if there is
    nothing to check). The question, with its translation if there is one, decides between
    excerpts that hold the same figures."""
    excerpts = [_Excerpt(c) for c in contents]
    known = set().union(*(stems for e in excerpts for _, stems in e.lines))
    topic = _stems(question) & known
    used: dict[int, list[tuple[float, int]]] = {}
    checked: list[tuple[float, int]] = []
    output: list[str] = []
    in_code = False

    def judge(text: str) -> str:
        """The marks that belong behind this text."""
        marked = [int(n) - 1 for group in _MARK_RE.findall(text) for n in group.split(",")]
        plain = _MARK_RE.sub("", text)
        if not plain.strip() or says_not_found(plain):
            return ""
        picked = _pick(plain, excerpts, marked, topic)
        if picked is None:
            return ""
        index, score = picked
        size = max(1, len(plain))
        checked.append((score, size))
        if score < _MIN_SUPPORT:
            return ""
        used.setdefault(index, []).append((score, size))
        return f"[{index + 1}]"

    for block, is_table in _blocks(answer):
        if block.lstrip().startswith("```"):
            in_code = not in_code
        if in_code or block.lstrip().startswith(("#", "```")):
            output.append(block)
        elif is_table:
            rows = [r for r in block.split("\n") if not _TABLE_RULE_RE.match(r)]
            mark = judge("\n".join(rows[1:]) or block)
            output.append(_MARK_RE.sub("", block) + (f"\n\n{mark}" if mark else ""))
        elif not _MARK_RE.sub("", block).strip():
            # A line that held nothing but marks: the table above already has its own.
            output.append("" if _MARK_RE.search(block) else block)
        else:
            sentences = _SENTENCE_RE.split(block)
            marks = [judge(s) for s in sentences]
            sentences = [_MARK_OPENER_RE.sub(lambda m: m[1] + m[2].upper(), s) for s in sentences]
            text = []
            for i, sentence in enumerate(sentences):
                plain = _MARK_RE.sub("", sentence).rstrip()
                # One mark is enough for neighbours that share a source.
                mark = "" if i + 1 < len(marks) and marks[i + 1] == marks[i] else marks[i]
                if mark:
                    end = re.search(r"[.!?。:]*$", plain).start()
                    plain = f"{plain[:end]} {mark}{plain[end:]}"
                text.append(plain)
            output.append(" ".join(text))

    def average(pairs: list[tuple[float, int]]) -> float:
        return sum(s * n for s, n in pairs) / sum(n for _, n in pairs)

    return {
        "answer": re.sub(r"\n{3,}", "\n\n", "\n".join(output)).strip(),
        "sources": {i: round(average(p), 2) for i, p in sorted(used.items())},
        "confidence": round(average(checked), 2) if checked else None,
    }
