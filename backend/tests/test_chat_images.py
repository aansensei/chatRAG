"""
Tests for chat image sniffing, caps, vision refusal, and provider payloads.
Run: python tests/test_chat_images.py
"""
import base64
import io
import json
import os
import sys
import tempfile
from pathlib import Path

from PIL import Image

STORAGE = tempfile.mkdtemp()
os.environ.update(JWT_SECRET_KEY="test-only", LOCAL_STORAGE_PATH=STORAGE, RESTRICT_BY_DEPARTMENT="true")
sys.path.insert(0, str(Path(__file__).parent.parent))

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.application.retrieval import ask_question, chat_images
from app.application.retrieval.chat_images import (
    ChatImageError,
    MAX_CHAT_IMAGE_BYTES,
    MAX_CHAT_IMAGES,
    anthropic_user_content,
    gemini_parts,
    model_name_can_see_images,
    ollama_images,
    openai_user_content,
    prepare_chat_images,
    prepare_one_image,
    sniff_image_type,
    strip_persisted_images,
)
from app.infrastructure.storage.local import auth_store
from app.presentation.api import auth, chat

failures = 0
chat_images._OPENROUTER_CACHE = {
    "nvidia/nemotron-3-ultra-550b-a55b:free": False,
    "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free": True,
}
chat_images._OPENROUTER_CACHE_AT = 10**12


def check(name, actual, expected):
    global failures
    ok = actual == expected
    failures += not ok
    print(f"  [{'PASS' if ok else 'FAIL'}] {name}" + ("" if ok else f"  got {actual!r}, want {expected!r}"))


def make_image(fmt: str, size=(32, 24), color=(20, 80, 160)) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", size, color).save(buf, format=fmt)
    return buf.getvalue()


def b64(data: bytes) -> str:
    return base64.b64encode(data).decode("ascii")


PNG = make_image("PNG")
JPEG = make_image("JPEG")
WEBP = make_image("WEBP")
GIF = make_image("GIF")

check("png magic", sniff_image_type(PNG), "png")
check("jpeg magic", sniff_image_type(JPEG), "jpeg")
check("webp magic", sniff_image_type(WEBP), "webp")
check("gif magic is rejected", sniff_image_type(GIF), None)
check("text bytes are rejected", sniff_image_type(b"not an image"), None)

prepared_png = prepare_one_image({"data": b64(PNG), "name": "note.png", "mime_type": "image/gif"})
check("declared mime is ignored", prepared_png.mime_type, "image/png")
check("jpeg prepares", prepare_one_image(b64(JPEG)).mime_type, "image/jpeg")
check("webp prepares", prepare_one_image("data:image/webp;base64," + b64(WEBP)).mime_type, "image/webp")

try:
    prepare_one_image(b64(GIF))
    check("gif payload is rejected", "accepted", "image_type_not_allowed")
except ChatImageError as exc:
    check("gif payload is rejected", exc.code, "image_type_not_allowed")

try:
    prepare_one_image(b64(b"%PDF-1.4 fake"))
    check("pdf payload is rejected", "accepted", "image_type_not_allowed")
except ChatImageError as exc:
    check("pdf payload is rejected", exc.code, "image_type_not_allowed")

oversize = PNG + b"\x00" * (MAX_CHAT_IMAGE_BYTES + 1)
try:
    prepare_one_image(b64(oversize))
    check("oversize image is rejected", "accepted", "image_too_large")
except ChatImageError as exc:
    check("oversize image is rejected", exc.code, "image_too_large")

try:
    prepare_chat_images([{"data": b64(PNG)}] * (MAX_CHAT_IMAGES + 1))
    check("too many images are rejected", "accepted", "image_too_many")
except ChatImageError as exc:
    check("too many images are rejected", exc.code, "image_too_many")

check("four images are allowed", len(prepare_chat_images([{"data": b64(PNG)}] * MAX_CHAT_IMAGES)), 4)

wide = prepare_one_image(b64(make_image("PNG", size=(2000, 400))))
check("long side is downscaled", max(wide.width, wide.height), 1568)
check("short side stays below the long side", wide.height < wide.width, True)

check("gemma3:4b can see images", model_name_can_see_images("gemma3:4b", "gemma3:4b"), True)
check("gemma3:12b can see images", model_name_can_see_images("gemma3:12b", "gemma3:4b"), True)
check("llama3:8b cannot see images", model_name_can_see_images("llama3:8b", "gemma3:4b"), False)
check("gemma2:9b cannot see images", model_name_can_see_images("gemma2:9b", "gemma3:4b"), False)
check("phi3:mini cannot see images", model_name_can_see_images("phi3:mini", "gemma3:4b"), False)
check("qwen2.5-coder:7b cannot see images", model_name_can_see_images("qwen2.5-coder:7b", "gemma3:4b"), False)
check("gpt-4o can see images", model_name_can_see_images("gpt-4o", "gemma3:4b"), True)
check("gpt-4o-mini can see images", model_name_can_see_images("gpt-4o-mini", "gemma3:4b"), True)
check("o1-mini cannot see images", model_name_can_see_images("o1-mini", "gemma3:4b"), False)
check("listed groq model cannot see images", model_name_can_see_images("llama-3.3-70b-versatile", "gemma3:4b"), False)
check("listed cerebras model cannot see images", model_name_can_see_images("gpt-oss-120b", "gemma3:4b"), False)
check("gemini 2.5 flash can see images", model_name_can_see_images("gemini-2.5-flash", "gemma3:4b"), True)
check("gemini 2.0 flash is refused", model_name_can_see_images("gemini-2.0-flash", "gemma3:4b"), False)
check("claude sonnet can see images", model_name_can_see_images("claude-sonnet-5", "gemma3:4b"), True)
check("openrouter text fallback cannot see images", model_name_can_see_images("nvidia/nemotron-3-ultra-550b-a55b:free", "gemma3:4b"), False)
check("openrouter omni fallback can see images", model_name_can_see_images("nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free", "gemma3:4b"), True)

content = openai_user_content("hello", [prepared_png])
check("openai content is a part list", isinstance(content, list), True)
check("openai text part", content[0], {"type": "text", "text": "hello"})
check("openai image part type", content[1]["type"], "image_url")
check("openai image is a data uri", content[1]["image_url"]["url"].startswith("data:image/png;base64,"), True)

gparts = gemini_parts("hello", [prepared_png])
check("gemini text part", gparts[0], {"text": "hello"})
check("gemini inlineData mime", gparts[1]["inlineData"]["mimeType"], "image/png")
check("gemini inlineData has data", bool(gparts[1]["inlineData"]["data"]), True)

aparts = anthropic_user_content("hello", [prepared_png])
check("anthropic image comes first", aparts[0]["type"], "image")
check("anthropic source type", aparts[0]["source"]["type"], "base64")
check("anthropic media type", aparts[0]["source"]["media_type"], "image/png")
check("anthropic text comes last", aparts[1], {"type": "text", "text": "hello"})
check("ollama images are raw base64", ollama_images([prepared_png])[0], prepared_png.data_b64)

stripped = strip_persisted_images([{
    "id": "c1",
    "messages": [{
        "role": "user",
        "content": "see data:image/png;base64,AAAA",
        "images": [{"id": "i1", "name": "a.png", "mime_type": "image/png", "data": b64(PNG)}],
        "thumbnail": "data:image/png;base64,AAAA",
    }],
}])
check("session image bytes are dropped", "data" in stripped[0]["messages"][0]["images"][0], False)
check("session image marker keeps the name", stripped[0]["messages"][0]["images"][0]["name"], "a.png")
check("session thumbnail blob is dropped", stripped[0]["messages"][0]["thumbnail"], "[image]")
check("session data uri in text is dropped", "[image]" in stripped[0]["messages"][0]["content"], True)

# Helper calls stay text only.
check("call_llm_once has no images argument", "images" in ask_question._call_llm_once.__code__.co_varnames, False)


class FakeStream:
    def __init__(self, payload_holder, lines, status_code=200):
        self.payload_holder = payload_holder
        self.lines = lines
        self.status_code = status_code

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False

    def iter_lines(self):
        yield from self.lines

    def read(self):
        return b""

    def json(self):
        return {}


captured = {}


def fake_stream(method, url, json=None, headers=None, timeout=None):
    captured["url"] = url
    captured["json"] = json
    if "ollama" in url or url.endswith("/api/generate"):
        return FakeStream(captured, ['{"response":"ok","done":true}'])
    if "generativelanguage" in url:
        return FakeStream(captured, ['data: {"candidates":[{"content":{"parts":[{"text":"ok"}]}}]}'])
    if "anthropic.com" in url:
        return FakeStream(captured, ["event: content_block_delta", 'data: {"delta":{"text":"ok"}}'])
    return FakeStream(captured, ['data: {"choices":[{"delta":{"content":"ok"}}]}', "data: [DONE]"])


ask_question.httpx.stream = fake_stream

list(ask_question._stream_llm("prompt", "gemma3:4b", None, "gemma3:4b", images=[prepared_png]))
check("ollama payload includes images", captured["json"].get("images"), [prepared_png.data_b64])
check("ollama still uses generate", captured["url"].endswith("/api/generate"), True)

list(ask_question._stream_llm("prompt", "gemma3:4b", "sk-test", "gpt-4o", images=[prepared_png]))
check("openai payload uses content parts", isinstance(captured["json"]["messages"][0]["content"], list), True)
check("openai payload has image_url", captured["json"]["messages"][0]["content"][1]["type"], "image_url")

list(ask_question._stream_llm("prompt", "gemma3:4b", "AIzaSy-test", "gemini-2.5-flash", images=[prepared_png]))
check("gemini payload uses inlineData", "inlineData" in captured["json"]["contents"][0]["parts"][1], True)

list(ask_question._stream_llm("prompt", "gemma3:4b", "sk-ant-test", "claude-sonnet-5", images=[prepared_png]))
check("anthropic payload uses image blocks", captured["json"]["messages"][0]["content"][0]["type"], "image")

tokens = list(ask_question._stream_llm("prompt", "llama3:8b", None, "llama3:8b", images=[prepared_png]))
check("text only model is refused in the stream", any("không đọc được ảnh" in t for t in tokens), True)
check("text only model does not call ollama with the image", captured.get("json", {}).get("model") != "llama3:8b" or "images" not in (captured.get("json") or {}), True)


asked = {}


def fake_ask(question, active, hybrid, model, api_key, history, notes, user_id, can_see, effort, images=None, image_only=False):
    asked.update(question=question, images=images, model=model, image_only=image_only)
    yield 'data: {"type": "done"}\n\n'


chat.stream_ask = fake_ask
app = FastAPI()
app.include_router(auth.router)
app.include_router(chat.router)
client = TestClient(app)
auth_store.create_user("img@test.local", "sample-pass-1", "admin", None, False)
token = client.post("/auth/login", json={"email": "img@test.local", "password": "sample-pass-1"}).json()["access_token"]
headers = {"Authorization": f"Bearer {token}"}


def post_chat(payload):
    asked.clear()
    return client.post("/chat", headers=headers, json=payload)


ok = post_chat({"question": "what is this?", "model": "gemma3:4b", "images": [{"data": b64(PNG), "name": "a.png"}]})
check("vision model accepts a png", ok.status_code, 200)
check("prepared image reaches stream_ask", bool(asked.get("images")), True)

refused = post_chat({"question": "what is this?", "model": "llama3:8b", "images": [{"data": b64(PNG)}]})
check("text only model returns 400", refused.status_code, 400)
check("text only model error code", refused.json()["detail"]["code"], "image_model_cannot_see")
check("text only model does not start the stream", asked, {})

bad_type = post_chat({"question": "what is this?", "model": "gemma3:4b", "images": [{"data": b64(GIF), "name": "a.png"}]})
check("gif named png is rejected", bad_type.status_code, 400)
check("gif error code", bad_type.json()["detail"]["code"], "image_type_not_allowed")

too_many = post_chat({"question": "what is this?", "model": "gemma3:4b", "images": [{"data": b64(PNG)}] * 5})
check("count cap returns 400", too_many.status_code, 400)
check("count cap error code", too_many.json()["detail"]["code"], "image_too_many")

cap = client.get("/chat/vision-capability", headers=headers, params={"model": "gemma3:4b"})
check("capability endpoint sees gemma3:4b", cap.json()["can_see_images"], True)
cap_no = client.get("/chat/vision-capability", headers=headers, params={"model": "llama3:8b"})
check("capability endpoint refuses llama3:8b", cap_no.json()["can_see_images"], False)

saved = client.put("/chat/sessions", headers=headers, json=[{
    "id": "s1",
    "createdAt": 1,
    "messages": [{"role": "user", "content": "hi", "images": [{"name": "a.png", "data": b64(PNG), "mime_type": "image/png"}]}],
}])
check("session save succeeds", saved.status_code, 200)
loaded = client.get("/chat/sessions", headers=headers).json()
check("saved session has no image bytes", "data" in loaded[0]["messages"][0]["images"][0], False)

blank = post_chat({"question": "", "model": "gemma3:4b", "images": [{"data": b64(PNG)}]})
check("an image with no question is accepted", blank.status_code, 200)
check("it is marked as image only", asked.get("image_only"), True)


def no_search(*args, **kwargs):
    raise AssertionError("an image sent without a question must not search the documents")


ask_question.search_chunks = ask_question.embed_text = no_search
events = list(ask_question.stream_ask("Describe the attached image.", model="gemma3:4b", images=[prepared_png], image_only=True))
check("an image-only turn answers without searching", any('"token"' in e for e in events) and '"sources": []' in events[-1], True)
check("the image goes to the model", captured["json"].get("images"), [prepared_png.data_b64])

english = [{"content": "Annual leave is twelve days. " * 40}]
vietnamese = [{"content": "Nhân viên được nghỉ phép mười hai ngày. " * 40}]
check("Vietnamese documents get less room than English ones for an English question",
      ask_question._excerpt_room("en", vietnamese, 0, 0) < ask_question._excerpt_room("en", english, 0, 0), True)
check("attached images take room from the excerpts",
      ask_question._excerpt_room("en", english, 0, 2) < ask_question._excerpt_room("en", english, 0, 0), True)


def unreachable(*args, **kwargs):
    raise ask_question.httpx.ConnectError("down")


ask_question.httpx.stream = unreachable
ask_question._stream_text_gradually = lambda text, delay=0: iter([ask_question._sse({"type": "token", "token": text})])
told = "".join(ask_question._stream_llm("prompt", "gemma3:4b", None, "gemma3:4b", lang="en"))
check("an unreachable model is reported in the question's language", "cannot reach the model" in told, True)

document = "Laptop requests are approved by the Finance team within 3 days."
note = "Meeting room booking\nRoom: Lotus 3B\nFriday, 14:00 to 15:30\nTeam: Finance\nSeats: 12"
source = [{"id": "d1", "source": "equipment.docx"}]
from_image = ask_question._check_answer("Room Lotus 3B is booked for the Finance team on Friday, 14:00 to 15:30 [1].",
                                        source, [document], "Which room is booked?", [note])
check("a fact read from an image is not credited to a document", from_image["sources"], [])
check("no mark is left for it", "[" in from_image["answer"], False)
from_document = ask_question._check_answer("Laptop requests are approved by the Finance team within 3 days.",
                                           source, [document], "Who approves laptop requests?", [note])
check("a fact from a document keeps its source on an image turn", len(from_document["sources"]), 1)

print(f"\n{failures} failed")
sys.exit(1 if failures else 0)
