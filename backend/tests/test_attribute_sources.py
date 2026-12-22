"""
Tests for matching an answer to the excerpts it really came from.
Run: python tests/test_attribute_sources.py
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent.parent))

from app.application.retrieval.attribute_sources import attribute

LEAVE = ("Full-time employees receive twelve days of paid annual leave each year, plus one extra day for every five years "
         "of service. Up to five unused days can be carried over to the next year.")
HOTEL = "Hotel stays are reimbursed up to 90 USD per night in the country and 200 USD per night abroad. Claims are submitted within 14 days."
BUDGET = "Project  |  Owner  |  Budget\n\nAtlas data platform  |  Engineering  |  180000\n\nMeridian analytics  |  Finance  |  60000"
EXCERPTS = [LEAVE, HOTEL, BUDGET]
TABLE = "| Project | Owner | Budget |\n|---|---|---|\n| Atlas data platform | Engineering | 180,000 |\n| Meridian analytics | Finance | 60,000 |"
failures = 0


def check(name, answer, sources, text=None, confidence=None, contents=None, exact=None):
    global failures
    r = attribute(answer, EXCERPTS if contents is None else contents)
    ok = [i + 1 for i in r["sources"]] == sources and (text is None or text in r["answer"])
    ok = ok and (confidence is None or confidence(r["confidence"]))
    ok = ok and (exact is None or r["answer"] == exact)
    failures += not ok
    print(f"  [{'PASS' if ok else 'FAIL'}] {name}" + ("" if ok else f"  got {r!r}".encode("ascii", "replace").decode()))


check("a missing mark is added", "You get 12 days of paid annual leave each year.", [1], "each year [1].", lambda c: c > 0.8)
check("a wrong mark is corrected", "You get 12 days of paid annual leave each year [2].", [1], "each year [1].")
check("a right mark stays", "Hotels abroad are reimbursed up to 200 USD per night [2].", [2], "night [2].")
check("two facts get two sources", "You get twelve days of paid annual leave. Hotels abroad are reimbursed up to 200 USD per night.", [1, 2])
check("a table is one block", f"Here it is:\n\n{TABLE}\n\n[1]", [3], "60,000 |\n\n[3]", lambda c: c > 0.9)
check("a not found answer has no source", "The document does not contain information about a project named Orion [3].", [], None, lambda c: c is None)
check("the same in Vietnamese", "Tài liệu không nêu mức thưởng Tết [1].", [], None, lambda c: c is None)
check("the same in Japanese", "文書に記載がありません。", [], None, lambda c: c is None)
check("documents that do not mention a name have no source", "The documents do not mention a project named Orion.", [], None, lambda c: c is None)
check("documents that do not state a figure have no source", "The documents do not state the bonus amount.", [], None, lambda c: c is None)
check("Vietnamese documents that do not mention a name have no source", "Tài liệu không đề cập đến dự án Orion.", [], None, lambda c: c is None)
check("Japanese excerpts that do not mention a name have no source", "抜粋には Orion の記載がありません。", [], None, lambda c: c is None)

# A prohibition in a policy is a claim, even when it uses words such as files, information or not.
POLICY = "Confidential files must not be emailed outside the company. Confidential information must not be shared outside the company."
POLICY_VI = "Tài liệu mật không được gửi ra ngoài công ty. Thông tin mật không được chia sẻ ra ngoài công ty."
POLICY_JA = "機密情報を90日以内に社外へ送ってはならない。機密ファイルは90日以内に社外へ送ってはならない。"
POLICY_EXCERPTS = [POLICY, HOTEL]
POLICY_VI_EXCERPTS = [POLICY_VI, HOTEL]
POLICY_JA_EXCERPTS = [POLICY_JA, HOTEL]

check("a prohibition about confidential files is cited",
      "Confidential files must not be emailed outside the company.",
      [1], "company [1].", contents=POLICY_EXCERPTS)
check("a prohibition about confidential information is cited",
      "Confidential information must not be shared outside the company.",
      [1], "company [1].", contents=POLICY_EXCERPTS)
check("a do not prohibition about files is cited",
      "Employees do not email confidential files outside the company.",
      [1], "company [1].", contents=["Employees do not email confidential files outside the company.", HOTEL])
check("the same prohibition in Vietnamese is cited",
      "Tài liệu mật không được gửi ra ngoài công ty.",
      [1], "[1]", contents=POLICY_VI_EXCERPTS)
check("a Vietnamese prohibition about confidential information is cited",
      "Thông tin mật không được chia sẻ ra ngoài công ty.",
      [1], "[1]", contents=POLICY_VI_EXCERPTS)
check("the same prohibition in Japanese is cited",
      "機密情報を90日以内に社外へ送ってはならない。",
      [1], "[1]", contents=POLICY_JA_EXCERPTS)
check("a Japanese prohibition about confidential files is cited",
      "機密ファイルは90日以内に社外へ送ってはならない。",
      [1], "[1]", contents=POLICY_JA_EXCERPTS)
check("a Vietnamese answer matches English documents", "Bạn được nghỉ 12 ngày phép mỗi năm.", [1], "[1]")
check("Vietnamese number words count", "Bạn được nghỉ mười hai ngày phép.", [1], "[1]")
check("'according to [1]' does not lose its object", "Theo [2], khách sạn nước ngoài tối đa 200 USD.", [2], "Khách sạn nước ngoài tối đa 200 USD [2].")
check("an invented answer has no source", "The CEO is Jane Doe and revenue was 9 million in 2031.", [], None, lambda c: c < 0.3)
check("a mark out of range is dropped", "You get 12 days of paid annual leave each year [9].", [1], "[1]")
check("code stays as it is", "```\nx = a[1]\n```", [], "x = a[1]")
check("an empty list of excerpts is fine", "", [])

# A numbered list marker is not a claim. The digit in "2." can match a different excerpt
# from the sentence that follows it.
LOCKOUT = "Two factor login is required. Accounts lock after 2 failed attempts."
SCREENS = "Screens lock after 10 minutes. Passwords change every 90 days."
LIST_EXCERPTS = [LOCKOUT, SCREENS]
ARCHIVE = "The archive is kept for 10 years."
LOCK5 = "Screens lock after 5 minutes. Passwords change every 90 days."
TEN_EXCERPTS = [ARCHIVE, LOCK5]
HALF = "Half of the staff, written 1/2, may work remotely up to two days per week."
RATIO = "The overtime ratio is 3.5 times the weekday rate."

check("a dotted list marker stays untouched",
      "1. Screens lock after 10 minutes.\n2. Passwords change every 90 days.",
      [2], contents=LIST_EXCERPTS,
      exact="1. Screens lock after 10 minutes [2].\n2. Passwords change every 90 days [2].")
check("a paren list marker stays untouched",
      "1) Screens lock after 10 minutes.\n2) Passwords change every 90 days.",
      [2], contents=LIST_EXCERPTS,
      exact="1) Screens lock after 10 minutes [2].\n2) Passwords change every 90 days [2].")
check("a slash list marker stays untouched",
      "1/ Screens lock after 10 minutes.\n2/ Passwords change every 90 days.",
      [2], contents=LIST_EXCERPTS,
      exact="1/ Screens lock after 10 minutes [2].\n2/ Passwords change every 90 days [2].")
check("a multi digit list marker stays untouched",
      "10. Screens lock after 5 minutes.\n11. Passwords change every 90 days.",
      [2], contents=TEN_EXCERPTS,
      exact="10. Screens lock after 5 minutes [2].\n11. Passwords change every 90 days [2].")
check("an indented list marker stays untouched",
      "Rules:\n  1. Screens lock after 10 minutes.\n  2. Passwords change every 90 days.",
      [2], contents=LIST_EXCERPTS,
      exact="Rules:\n  1. Screens lock after 10 minutes [2].\n  2. Passwords change every 90 days [2].")
check("two sentences on one list line are both checked",
      "1. Screens lock after 10 minutes. Passwords change every 90 days.",
      [2], contents=LIST_EXCERPTS,
      exact="1. Screens lock after 10 minutes. Passwords change every 90 days [2].")
check("a sentence that ends in a year still splits",
      "The policy took effect in 2024. Screens lock after 10 minutes.",
      [2], "2024. Screens lock after 10 minutes [2].", contents=LIST_EXCERPTS)
check("a decimal point is not a list marker",
      "The overtime ratio is 3.5 times the weekday rate.",
      [1], "3.5 times the weekday rate [1].", contents=[RATIO, SCREENS])
check("a fraction is not a list marker",
      "The fraction 1/2 of staff may work remotely.",
      [1], "1/2 of staff may work remotely [1].", contents=[HALF, SCREENS])
check("a date with slashes is not a list marker",
      "The review is on 1/2/2026. Screens lock after 10 minutes.",
      [1, 2], contents=["The review is on 1/2/2026.", SCREENS],
      exact="The review is on 1/2/2026 [1]. Screens lock after 10 minutes [2].")
check("a mid sentence number can still end a sentence",
      "See item 2. Passwords change every 90 days.",
      [1, 2], contents=LIST_EXCERPTS,
      exact="See item 2 [1]. Passwords change every 90 days [2].")

# Both excerpts hold a "two". Only the question tells which one was used.
SECURITY = "Accounts need two factor login. Lost laptops are reported within one day."
REMOTE = "Office staff may work remotely up to two days per week with approval from their direct manager."
for mark in ("", " [1]", " [2]"):
    r = attribute(f"Bạn được làm việc từ xa tối đa hai ngày một tuần{mark}.", [SECURITY, REMOTE],
                  "một tuần được làm việc từ xa mấy ngày, ai duyệt? How many days a week can I work remotely, and who approves it?")
    ok = list(r["sources"]) == [1] and "[2]" in r["answer"]
    failures += not ok
    print(f"  [{'PASS' if ok else 'FAIL'}] the question decides between equal figures, written mark {mark or 'none'}")

print(f"\n{failures} failed")
sys.exit(1 if failures else 0)
