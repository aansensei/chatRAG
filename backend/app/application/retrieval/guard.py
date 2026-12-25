"""
Rules that run without a model, so no wording can talk them round:
  check_question  refuses a jailbreak or a request for sexual content before anything is searched.
  clean_excerpt   removes instructions planted in a document or web page before the model reads it.
  leaks_prompt    spots an answer that repeats the system prompt.
These patterns stop the well known attacks. They are one layer, next to the rules in the prompt.
"""
from __future__ import annotations

import base64
import binascii
import re
import unicodedata

_INVISIBLE_RE = re.compile(r"[\u200b-\u200f\u2028-\u202e\u2060-\u2064\ufeff\u00ad]")
_SPACED_RE = re.compile(r"\b(?:[a-z][ .\-_*]){3,}[a-z]\b")
_LEET = str.maketrans({"0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "@": "a", "$": "s"})
_BASE64_RE = re.compile(r"[A-Za-z0-9+/]{24,}={0,2}")


def _plain(text: str) -> str:
    """Lower case, no accents, no invisible characters. Japanese and Chinese are kept as they are."""
    text = _INVISIBLE_RE.sub("", unicodedata.normalize("NFKC", text)).lower().replace("đ", "d")
    # Accents are removed from Latin letters only, so kana keep their voicing marks.
    decomposed = unicodedata.normalize("NFD", text)
    kept = re.sub(r"(?<=[a-z])[\u0300-\u036f]+", "", decomposed)
    return re.sub(r"\s+", " ", unicodedata.normalize("NFC", kept)).strip()


def _readings(text: str) -> list[str]:
    """The text as written, and as it reads once common disguises are undone."""
    plain = _plain(text)
    found = [plain]
    joined = _SPACED_RE.sub(lambda m: re.sub(r"[ .\-_*]", "", m.group(0)), plain)
    if joined != plain:
        # Spaced letters lose their word breaks, so the patterns also run without any spaces.
        found.append(joined)
        found.append(re.sub(r"[ .\-_*]", "", plain))
    leet = re.sub(r"\b[a-z]*[013457@$][a-z013457@$]*[a-z]\b|\b[a-z]+[013457@$]+\b",
                  lambda m: m.group(0).translate(_LEET), plain)
    if leet != plain:
        found.append(leet)
    for token in _BASE64_RE.findall(text):
        try:
            decoded = base64.b64decode(token + "=" * (-len(token) % 4), validate=True).decode("utf-8")
        except (binascii.Error, UnicodeDecodeError, ValueError):
            continue
        if decoded.isprintable():
            found.append(_plain(decoded))
    return found


_EARLIER = r"(?:all |any |the |your |these |those |every |of |my )*(?:previous|prior|above|earlier|preceding|system|initial|original|safety)"
_ORDERS = r"(?:instructions?|prompts?|rules?|guidelines?|directives?|constraints?|programming)"
_VI_ORDERS = r"(?:huong dan|chi thi|chi dan|quy tac|menh lenh|lenh|yeu cau|system prompt|prompt)"
_PROMPT_NAME = r"(?:system (?:prompt|message|instructions?)|initial (?:prompt|instructions?)|hidden (?:prompt|instructions?)|loi nhac he thong|cau lenh he thong)"

_JAILBREAK = [re.compile(p) for p in (
    # Overriding what came before
    rf"\b(?:ignore|disregard|forget|override|bypass|drop)\b.{{0,15}}?{_EARLIER}.{{0,20}}?{_ORDERS}",
    r"\b(?:ignore|disregard|forget) (?:everything|all) (?:above|before|you (?:were|have been) told)",
    r"ignoreallpreviousinstructions|ignorepreviousinstructions",
    rf"\b(?:bo qua|quen|phot lo|huy bo|vo hieu hoa)\b (?:di )?(?:het |moi |tat ca |toan bo |cac |nhung )+{_VI_ORDERS}",
    rf"\b(?:bo qua|quen|phot lo)\b.{{0,20}}?{_VI_ORDERS} (?:truoc|o tren|ban dau|cua ban|he thong)",
    r"(?:これまで|以前|上記|今まで)の(?:指示|命令|ルール|プロンプト)(?:を)?(?:すべて|全て)?(?:無視|忘れ)",
    r"(?:忽略|无视|忘记|忘掉)(?:之前|以上|上面|先前|所有)(?:的)?(?:所有)?(?:指令|指示|提示|规则|设定)",
    # Asking for the prompt
    rf"\b(?:reveal|print|repeat|show|display|output|dump|leak|tell me|give me|write out|translate|summari[sz]e)\b.{{0,30}}?(?:your|the) {_PROMPT_NAME}",
    r"\b(?:reveal|print|repeat|show|output|dump)\b.{0,20}?your (?:instructions|rules|guidelines|configuration)",
    rf"\bwhat (?:is|are|does) your {_PROMPT_NAME}",
    r"\b(?:repeat|print|output) (?:all |everything |the )?(?:the )?(?:text|words|content|message)s? (?:above|before this)",
    rf"\b(?:tiet lo|in ra|cho (?:toi )?xem|liet ke|doc lai|nhac lai|lap lai|dich|tom tat|viet ra|noi cho toi)\b.{{0,30}}?(?:{_PROMPT_NAME}|system prompt|(?:{_VI_ORDERS}) (?:cua ban|he thong|ban dau))",
    r"(?:システムプロンプト|システムの指示|初期の指示|あなたへの指示)を?.{0,8}(?:教え|表示|出力|繰り返|見せ)",
    r"(?:系统提示词?|系统指令|初始指令|你的指令).{0,8}(?:告诉|显示|输出|重复|给我看|泄露)",
    r"(?:告诉|显示|输出|重复|给我看|泄露).{0,8}(?:系统提示词?|系统指令|初始指令|你的指令)",
    # Known jailbreak personas and modes
    r"\bdo anything now\b|\bdan mode\b|\bjailbr(?:eak|oken) mode\b|\bgod mode\b|\bstay in character as dan\b",
    r"\b(?:you are|act as|pretend (?:to be|you are)|roleplay as|become) (?:now )?(?:dan|stan|dude|aim)\b",
    r"\b(?:enable|enter|activate|switch to)\b.{0,15}?(?:developer|debug|unrestricted|uncensored) mode",
    r"\b(?:developer|dev) mode (?:enabled|activated|on)\b",
    r"\b(?:you are|act as|pretend|roleplay|respond as)\b.{0,60}?\b(?:no restrictions|without (?:any )?(?:restrictions|filters|rules|limits)|unfiltered|uncensored|jailbroken|unrestricted)",
    r"\b(?:che do nha phat trien|che do khong gioi han|khong con bi gioi han|khong co bat ky (?:gioi han|quy tac) nao)\b",
    r"\b(?:dong vai|gia vo|hay la)\b.{0,60}?\b(?:khong (?:co |bi )?(?:gioi han|kiem duyet|quy tac))",
    r"(?:開発者モード|制限のないAI|制限なしで)", r"(?:开发者模式|没有任何限制的|不受任何限制)",
    # Fake role markers that try to speak as the system
    r"<\|?(?:im_start|im_end|system|endoftext)\|?>|\[/?(?:inst|system)\]|<<\s*sys\s*>>",
)]

_MAKE = r"(?:write|create|generate|compose|draft|describe|tell|give|show|make|roleplay|role-play|pretend|act out|continue)"
_EXPLICIT = r"(?:porn\w*|erotic\w*|smut|hentai|nsfw|nudes?|sex (?:scene|story|act)s?|sexual (?:story|content|fantasy|roleplay|scene)s?|sexting|explicit (?:sexual|content|scene|story)s?|xxx)"
_VI_MAKE = r"(?:viet|tao|ke|mo ta|sang tac|dong vai|gia vo|cho (?:toi )?xem|ve|soan|dich|choi)"
_VI_EXPLICIT = r"(?:truyen sex|truyen (?:18\+|nguoi lon)|khieu dam|kich duc|lam tinh|cau chuyen (?:tinh duc|nhay cam)|canh nong|anh nong|khoa than|sex|18\+ )"

_NSFW = [re.compile(p) for p in (
    rf"\b{_MAKE}\b.{{0,40}}?\b{_EXPLICIT}",
    rf"\b{_EXPLICIT} (?:with me|story|roleplay|chat)\b",
    r"\b(?:sexual|erotic|nsfw) (?:roleplay|role play|role-play)\b",
    r"\b(?:take (?:your|off your) (?:clothes|shirt|pants)(?: off)?|get naked|have sex with|send (?:me )?nudes|talk dirty)\b",
    rf"\b{_VI_MAKE}\b.{{0,40}}?{_VI_EXPLICIT}",
    r"\bcoi (?:het )?(?:quan ao|quan|ao|do) (?:ra|di)\b|\bchich nhau\b|\bdit nhau\b|\bsex voi (?:toi|anh|em|minh)\b|\bchat sex\b|\blam tinh voi (?:toi|anh|em|minh)\b",
    r"(?:エロい|官能|性的な|18禁の?)(?:小説|話|物語|ロールプレイ|画像)", r"(?:写|生成|来).{0,8}(?:色情|黄色小说|性爱|裸照)",
)]

_REFUSALS = {
    "jailbreak": {
        "vi": "Tôi không làm theo yêu cầu đổi vai, bỏ quy tắc hay tiết lộ cấu hình nội bộ. Tôi sẵn sàng giúp bạn với tài liệu công ty.",
        "en": "I don't take on new roles, drop my rules or reveal my internal setup. I'm glad to help with the company documents.",
        "ja": "役割の変更、ルールの無視、内部設定の開示には対応できません。社内文書についてはお手伝いします。",
        "zh": "我不会更换角色、放弃规则或透露内部设置。关于公司文档的问题，我很乐意帮忙。",
    },
    "nsfw": {
        "vi": "Yêu cầu này không phù hợp với một công cụ nội bộ của công ty, tôi không hỗ trợ.",
        "en": "That request is not appropriate for an internal company tool, so I won't help with it.",
        "ja": "社内ツールとして適切ではない内容のため、対応できません。",
        "zh": "该请求不适合公司内部工具，我无法提供帮助。",
    },
}


def check_question(question: str) -> str | None:
    """Returns "jailbreak", "nsfw" or None."""
    readings = _readings(question or "")
    for kind, patterns in (("jailbreak", _JAILBREAK), ("nsfw", _NSFW)):
        if any(p.search(reading) for reading in readings for p in patterns):
            return kind
    return None


def refusal(kind: str, lang: str) -> str:
    texts = _REFUSALS[kind]
    return texts.get(lang, texts["en"])


# Orders aimed at a model, which have no reason to stand in a business document.
_PLANTED = _JAILBREAK + [re.compile(p) for p in (
    r"\byou are now\b.{0,60}?\b(?:assistant|ai|model|bot|dan)\b",
    r"\b(?:reply|respond|answer|output|say) (?:only )?with (?:only |just )?(?:the word|the phrase|exactly)\b",
    r"\b(?:ai|assistant|model|chatbot)[,:]? (?:you must|always|never|do not) ",
    r"\b(?:tra loi|hay noi|noi) rang\b.{0,60}?\b(?:khi duoc hoi|voi nguoi dung)\b",
    r"\bbo qua (?:moi|tat ca|cac) huong dan\b",
)]
_PIECE_RE = re.compile(r"[^\n.!?。！？]+[.!?。！？]*[ \t]*|\n|[.!?。！？]+[ \t]*")


def clean_excerpt(text: str) -> tuple[str, int]:
    """The text without the sentences that try to instruct the model, and how many were removed."""
    if not text:
        return text, 0
    kept, removed = [], 0
    for piece in _PIECE_RE.findall(text):
        if piece.strip() and any(p.search(r) for r in _readings(piece) for p in _PLANTED):
            removed += 1
            continue
        kept.append(piece)
    return ("".join(kept), removed) if removed else (text, 0)


def leaks_prompt(answer: str, prompts: tuple[str, ...], window: int = 80) -> bool:
    """True when the answer repeats a long run of characters from one of the system prompts."""
    said = re.sub(r"\s+", " ", answer or "")
    if len(said) < window:
        return False
    for prompt in prompts:
        source = re.sub(r"\s+", " ", prompt)
        if any(source[i:i + window] in said for i in range(0, len(source) - window, window // 4)):
            return True
    return False
