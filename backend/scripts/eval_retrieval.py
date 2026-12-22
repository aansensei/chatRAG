"""Retrieval regression check: a small golden Q&A set grounded in the real
AanJSC_Documents KB content, run against the live /chat endpoint.

Checks retrieval quality specifically (does the right document surface in
"sources"), not answer-generation quality. The LLM phrasing is nondeterministic
and provider-dependent, but which document gets retrieved for a given question
should be stable, so that is the signal worth catching regressions on.

Usage (server must be running on localhost:8000):
  python scripts/eval_retrieval.py

The script logs in through POST /auth/login, the same path the app uses, so
the token includes a session id. The account comes from EVAL_EMAIL and
EVAL_PASSWORD. Exit code is non-zero if any case
fails. Runs nightly + on manual trigger via .github/workflows/retrieval-eval.yml
against the real Supabase KB (needs SUPABASE_URL/SUPABASE_SERVICE_KEY secrets
configured on the repo).
"""
import json
import os
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from dotenv import load_dotenv
load_dotenv(str(Path(__file__).resolve().parents[1] / ".env"))

import httpx

BASE = os.environ.get("EVAL_BASE_URL", "http://localhost:8000")
# Retrieval waits on rewrite, HyDE, translation, search, and rerank before
# sources arrive. Recorded golden questions on this server have taken up to
# about 128 seconds, and several exceeded 60 seconds, so each /chat call is
# allowed 180 seconds.
CHAT_TIMEOUT_SECONDS = 180
LOGIN_TIMEOUT_SECONDS = 30

# Each case: a question an employee might realistically ask, and a filename
# substring that MUST appear among the retrieved sources for the case to pass.
# Grounded in real documents already in the KB. Update this list if those
# documents are renamed or removed.
GOLDEN_SET = [
    {"question": "Công ty đã ký hợp đồng hợp tác gì với NASA?", "expect_filename": "NASA_PhaseII"},
    {"question": "Ngân sách R&D giai đoạn 2024-2029 là bao nhiêu?", "expect_filename": "NganSach_RnD"},
    {"question": "Chính sách phúc lợi nhân viên năm 2026 gồm những gì?", "expect_filename": "ChinhSach_PhucLoi_NhanVien"},
    {"question": "Báo cáo tài chính quý 4 năm 2025 của công ty thế nào?", "expect_filename": "BaoCao_TaiChinh_QuyIV"},
    {"question": "Kế hoạch marketing năm 2026 có những mục tiêu gì?", "expect_filename": "KeHoach_Marketing_2026"},
    {"question": "KPI theo quý năm 2025 của phòng kinh doanh là gì?", "expect_filename": "KPI_TheoQuy"},
    {"question": "Chính sách bảo mật thông tin của công ty quy định gì?", "expect_filename": "ChinhSach_BaoMat_ThongTin"},
    {"question": "Sơ đồ tổ chức công ty năm 2026 ra sao?", "expect_filename": "SoDoToChuc_CongTy"},
    {"question": "Quy trình tuyển dụng nhân sự của công ty diễn ra thế nào?", "expect_filename": "QuyTrinh_TuyenDung"},
    {"question": "Công ty có kế hoạch mở rộng thị trường quốc tế không?", "expect_filename": "MoRong_ThiTruongQuocTe"},
]


def _login() -> str:
    email = os.environ.get("EVAL_EMAIL")
    password = os.environ.get("EVAL_PASSWORD")
    if not email or not password:
        print("Set EVAL_EMAIL and EVAL_PASSWORD (an account on the running server).")
        sys.exit(1)
    try:
        response = httpx.post(
            f"{BASE}/auth/login",
            json={"email": email, "password": password},
            timeout=LOGIN_TIMEOUT_SECONDS,
        )
    except httpx.HTTPError as exc:
        print(f"Login request failed: {type(exc).__name__}")
        sys.exit(1)
    if response.status_code != 200:
        print(f"Login failed with HTTP {response.status_code}.")
        sys.exit(1)
    try:
        payload = response.json()
    except json.JSONDecodeError:
        print("Login succeeded but the response was not JSON.")
        sys.exit(1)
    token = payload.get("access_token")
    if not token:
        print("Login succeeded but no access token was returned.")
        sys.exit(1)
    return token


def run_case(token: str, case: dict) -> tuple[bool, list[str]]:
    headers = {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}
    filenames: list[str] = []
    # Only care about retrieval, not the LLM final phrasing. Stop reading as
    # soon as a "sources" event arrives instead of waiting for the full answer
    # to finish streaming (which can be slow or blocked independently of retrieval,
    # e.g. by an exhausted LLM provider quota).
    with httpx.stream(
        "POST",
        f"{BASE}/chat",
        headers=headers,
        json={"question": case["question"]},
        timeout=CHAT_TIMEOUT_SECONDS,
    ) as r:
        if r.status_code != 200:
            print(f"       /chat returned HTTP {r.status_code}")
            return False, filenames
        for line in r.iter_lines():
            if not line.startswith("data: "):
                continue
            try:
                ev = json.loads(line[6:])
            except json.JSONDecodeError:
                continue
            if ev.get("type") == "sources" and ev.get("sources"):
                for s in ev["sources"]:
                    fn = s.get("filename", "")
                    if fn and fn not in filenames:
                        filenames.append(fn)
                break
            if ev.get("type") == "done":
                if ev.get("sources"):
                    for s in ev["sources"]:
                        fn = s.get("filename", "")
                        if fn and fn not in filenames:
                            filenames.append(fn)
                break
    passed = any(case["expect_filename"] in fn for fn in filenames)
    return passed, filenames


def main() -> None:
    token = _login()
    results = []
    for case in GOLDEN_SET:
        started = time.time()
        try:
            passed, filenames = run_case(token, case)
        except httpx.TimeoutException:
            passed, filenames = False, []
            print(f"[FAIL] {case['question']}")
            print(f"       timed out after {CHAT_TIMEOUT_SECONDS}s")
            results.append((passed, case, filenames))
            continue
        except httpx.HTTPError as exc:
            passed, filenames = False, []
            print(f"[FAIL] {case['question']}")
            print(f"       request failed: {type(exc).__name__}")
            results.append((passed, case, filenames))
            continue
        elapsed = time.time() - started
        results.append((passed, case, filenames))
        status = "PASS" if passed else "FAIL"
        print(f"[{status}] {case['question']} ({elapsed:.1f}s)")
        if not passed:
            print(f"       expected filename containing: {case['expect_filename']}")
            print(f"       got sources: {filenames}")

    total = len(results)
    passed_count = sum(1 for p, _, _ in results if p)
    print(f"\n{passed_count}/{total} passed")
    sys.exit(0 if passed_count == total else 1)


if __name__ == "__main__":
    main()
