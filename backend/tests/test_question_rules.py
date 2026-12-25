"""
Tests for telling a file name apart from ordinary words in a question.
Run: python tests/test_question_rules.py
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent.parent))

from app.application.retrieval.ask_question import _REMINDER, _absent_names, _detect_lang, _extract_filename_tokens, _question_names_folder, _strip_accents

CASES = [
    ("Who is the CEO of the company?", False),
    ("What does the VPN policy say?", False),
    ("KPI quý này thế nào?", False),
    ("What is due on the 30th?", False),
    ("Summarize Project_Budget_2026", True),
    ("What does handbook.pdf say about leave?", True),
    ("tóm tắt Cam7 test 2", True),
]
failures = 0
for question, names_a_file in CASES:
    ok = _extract_filename_tokens(question)[1] == names_a_file
    failures += not ok
    print(f"  [{'PASS' if ok else 'FAIL'}] names a file = {names_a_file}: {question.encode('ascii', 'replace').decode()}")

for question, expected in (("公司的年假政策是什么？", "zh"), ("有給休暇の規定を教えて", "ja"), ("What is 年假?", "zh"), ("休暇は何日ですか", "ja")):
    ok = _detect_lang(question) == expected
    failures += not ok
    print(f"  [{'PASS' if ok else 'FAIL'}] language is {expected}")

for question in ("How many days?", "Tôi được nghỉ mấy ngày?", "休暇は何日ですか", "年假有几天？"):
    ok = _detect_lang(question) in _REMINDER
    failures += not ok
    print(f"  [{'PASS' if ok else 'FAIL'}] reminder exists for {_detect_lang(question)}")

KNOWN = "Atlas data platform | Engineering | 180000. Webcams | Voltix. Employees in Vietnam get 12 days."
for question, translated, expected in (
    ("What is the budget of the Orion project?", "", ["Orion"]),
    ("what is the budget of the orion project?", "", ["orion"]),
    ("Ngân sách của dự án Orion là bao nhiêu?", "What is the budget of the Orion project?", ["Orion"]),
    ("What is the budget of the atlas project?", "", []),
    ("WHO SUPPLIES THE WEBCAMS?", "", []),
    ("What is the biggest project?", "", []),
    ("Nhân viên ở Việt Nam được nghỉ mấy ngày?", "How many days off do employees in Vietnam get?", []),
    ("Webcam do Voltix cung cấp à?", "Are webcams supplied by Voltix?", []),
    ("Which project costs the most in 2026?", "", []),
    ("Dự án nào chưa chi tiền?", "Which project has not spent money?", []),
):
    found = _absent_names(question, translated, KNOWN)
    ok = found == expected
    failures += not ok
    print(f"  [{'PASS' if ok else 'FAIL'}] names missing from the documents {found}: {question.encode('ascii', 'replace').decode()}")

for question, folder, expected in (
    ("Phát hiện sự cố bảo mật thì báo ai?", "nhan_su", False),
    ("Chính sách của công ty là gì?", "cong_nghe", False),
    ("Doanh thu quý 4 là bao nhiêu?", "kinh_doanh", False),
    ("Giới thiệu ứng viên thành công được gì?", "cong_nghe", False),
    ("Quy định nhân sự về nghỉ phép?", "nhan_su", True),
    ("Trong thư mục tài chính có gì?", "tai_chinh", True),
    ("Tài liệu AAN JSC nói gì?", "AanJSC_Documents", True),
    ("what is in aanjsc?", "AanJSC_Documents", True),
):
    words = _strip_accents(question.lower()).replace("?", "").split()
    ok = _question_names_folder(words, folder) == expected
    failures += not ok
    print(f"  [{'PASS' if ok else 'FAIL'}] folder {folder} named = {expected}")

print(f"\n{failures} failed")
sys.exit(1 if failures else 0)
