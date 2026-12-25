"""Calls to the language model providers, streamed or in one piece."""
from __future__ import annotations

import logging
from app.application.retrieval.chat_images import PreparedImage
from app.application.retrieval.chat_images import anthropic_user_content
from app.application.retrieval.chat_images import cerebras_rejects_webp
from app.application.retrieval.chat_images import gemini_parts
from app.application.retrieval.chat_images import model_can_see_images
from app.application.retrieval.chat_images import ollama_images
from app.application.retrieval.chat_images import openai_user_content
from app.application.retrieval.chat_images import resolve_llm_provider
from typing import Generator
import httpx
import json
import os
import re
import time

logger = logging.getLogger(__name__)


_OLLAMA_URL = os.environ.get("OLLAMA_BASE_URL", "http://localhost:11434")

_OLLAMA_MODEL = os.environ.get("OLLAMA_MODEL", "gemma3:4b")

# Ollama drops the start of a prompt that is longer than its window, which is where the
# rules are. Every call uses the same size, because a different one reloads the model.
_OLLAMA_NUM_CTX = int(os.environ.get("OLLAMA_NUM_CTX", 4096))

# No randomness: the same question gets the same answer, and figures are not swapped now and then.
_ANSWER_TEMPERATURE = 0.0

# Tokens of a local model's window kept free for the answer, and a careful estimate of how
# many characters one token holds (Vietnamese needs more tokens than English).
_ANSWER_TOKENS = 700

_UNREACHABLE = {
    "vi": "Hiện tại tôi không thể kết nối model. Vui lòng thử lại hoặc cấu hình API key.",
    "en": "I cannot reach the model right now. Please try again or set an API key.",
    "ja": "現在モデルに接続できません。もう一度お試しいただくか、API キーを設定してください。",
    "zh": "目前无法连接模型。请重试，或设置 API 密钥。",
}

def _sse(event: dict) -> str:
    return f"data: {json.dumps(event, ensure_ascii=False)}\n\n"

def _stream_text_gradually(text: str, delay: float = 0.008) -> Generator[str, None, None]:
    """Yield text word-by-word. Long responses skip the delay so heavy tasks don't drag."""
    tokens = re.findall(r"\S+\s*", text)
    effective_delay = 0.0 if len(tokens) > 60 else delay
    for tok in tokens:
        yield _sse({"type": "token", "token": tok})
        if effective_delay:
            time.sleep(effective_delay)

def _call_llm_once(prompt: str, model: str | None, api_key: str | None, max_tokens: int = 200) -> str:
    """Non-streaming LLM call for quick tasks (filter, follow-ups). Routes same providers as _stream_llm."""
    if not api_key:
        return ""
    key = str(api_key).strip()
    mod = str(model or "").strip()
    mod_lower = mod.lower()
    headers = {"Authorization": f"Bearer {key}", "Content-Type": "application/json"}
    t = httpx.Timeout(connect=10.0, read=30.0, write=5.0, pool=5.0)
    try:
        # Route by key prefix first — prevents Groq "/" models from being misrouted to OpenRouter
        if key.startswith("gsk_"):
            r = httpx.post("https://api.groq.com/openai/v1/chat/completions", headers=headers,
                           json={"model": mod or "llama-3.1-8b-instant", "messages": [{"role": "user", "content": prompt}], "max_tokens": max_tokens},
                           timeout=httpx.Timeout(connect=8.0, read=20.0, write=4.0, pool=4.0))
            if r.status_code == 200:
                return (r.json()["choices"][0]["message"]["content"] or "").strip()
            logger.warning("Groq filter call %s: %s", r.status_code, r.text[:200])
            return ""
        if key.startswith("csk-"):
            r = httpx.post("https://api.cerebras.ai/v1/chat/completions", headers=headers,
                           json={"model": mod or "llama-3.3-70b", "messages": [{"role": "user", "content": prompt}], "max_tokens": max_tokens},
                           timeout=httpx.Timeout(connect=8.0, read=20.0, write=4.0, pool=4.0))
            if r.status_code == 200:
                return (r.json()["choices"][0]["message"]["content"] or "").strip()
            logger.warning("Cerebras filter call %s: %s", r.status_code, r.text[:200])
            return ""
        if key.startswith("sk-or-") or (":free" in mod_lower and "/" in mod_lower):
            headers["HTTP-Referer"] = "https://github.com/aansensei/chatRAG"
            headers["X-Title"] = "chatRAG"
            r = httpx.post("https://openrouter.ai/api/v1/chat/completions", headers=headers,
                           json={"model": mod, "messages": [{"role": "user", "content": prompt}], "max_tokens": max_tokens}, timeout=t)
            if r.status_code == 200:
                return (r.json()["choices"][0]["message"]["content"] or "").strip()
            logger.warning("OpenRouter filter call %s: %s", r.status_code, r.text[:200])
            return ""
        if "gemini" in mod_lower or key.startswith("AIzaSy"):
            fast = (mod or "gemini-2.0-flash").replace("models/", "")
            api_ver = "v1beta" if any(x in fast for x in ["2.5", "preview", "exp", "latest"]) else "v1"
            url = f"https://generativelanguage.googleapis.com/{api_ver}/models/{fast}:generateContent?key={key}"
            r = httpx.post(url, headers={"Content-Type": "application/json"},
                           json={"contents": [{"parts": [{"text": prompt}]}], "generationConfig": {"maxOutputTokens": max_tokens}}, timeout=t)
            if r.status_code == 200:
                parts = r.json().get("candidates", [{}])[0].get("content", {}).get("parts", [])
                return "".join(p.get("text", "") for p in parts).strip()
            logger.warning("Gemini filter call %s: %s", r.status_code, r.text[:200])
            return ""
        if key.startswith("sk-ant-"):
            r = httpx.post("https://api.anthropic.com/v1/messages",
                           headers={"x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json"},
                           json={"model": mod or "claude-sonnet-5", "max_tokens": max_tokens, "messages": [{"role": "user", "content": prompt}]}, timeout=t)
            if r.status_code == 200:
                blocks = r.json().get("content", [])
                return "".join(b.get("text", "") for b in blocks if b.get("type") == "text").strip()
            logger.warning("Anthropic filter call %s: %s", r.status_code, r.text[:200])
            return ""
        if "gpt-" in mod_lower or "o1-" in mod_lower or key.startswith("sk-proj-") or key.startswith("sk-"):
            r = httpx.post("https://api.openai.com/v1/chat/completions", headers=headers,
                           json={"model": mod or "gpt-4o-mini", "messages": [{"role": "user", "content": prompt}], "max_tokens": max_tokens}, timeout=t)
            if r.status_code == 200:
                return (r.json()["choices"][0]["message"]["content"] or "").strip()
    except Exception as exc:
        logger.warning("_call_llm_once failed: %s", exc)
    return ""

_CEREBRAS_MODEL_IDS = {"gpt-oss-120b", "gemma-4-31b", "zai-glm-4.7", "llama-3.3-70b", "llama3.1-70b", "llama3.1-8b"}

def _resolve_env_key(model: str) -> str:
    """Pick the right env API key based on the model name when no key was supplied by the client."""
    m = model.lower()
    # Ollama tags look like "name:tag" (gemma3:4b, qwen2.5-coder:7b) and never contain "/" —
    # OpenRouter's ":free" suffix always comes with a "/" first, so this doesn't collide with
    # that case below. Without this check, a server-side GROQ_API_KEY silently hijacked every
    # Ollama-selected request (no client key) by handing back a Groq key for a model name Groq
    # has never heard of, turning "use my local model" into a 404 from Groq's API instead.
    if ":" in m and "/" not in m:
        return ""
    if "gemini" in m:
        return os.environ.get("GEMINI_API_KEY", "")
    if "claude" in m:
        return os.environ.get("ANTHROPIC_API_KEY", "")
    if model in _CEREBRAS_MODEL_IDS:
        return os.environ.get("CEREBRAS_API_KEY", "")
    if any(p in m for p in ("gpt-", "o1-", "o3-", "o4-")):
        return os.environ.get("OPENAI_API_KEY", "")
    if "/" in m:
        return os.environ.get("OPENROUTER_API_KEY", "")
    return os.environ.get("GROQ_API_KEY", "")

def _vision_refusal_token() -> str:
    return _sse({
        "type": "token",
        "token": "Model đang chọn không đọc được ảnh. Chọn model khác hoặc bỏ ảnh rồi gửi lại.",
    })

def _stream_llm(
    prompt: str,
    ollama_model: str,
    api_key: str | None,
    groq_model: str | None,
    lang: str = "vi",
    images: list[PreparedImage] | None = None,
) -> Generator[str, None, None]:
    """Stream a prompt through Cloud API (Groq, OpenAI, Gemini, OpenRouter, Cerebras) or Ollama."""
    model_str = str(groq_model or "").strip()
    resolved_key = str(api_key).strip() if api_key else _resolve_env_key(model_str)
    if images:
        if not model_can_see_images(model_str or ollama_model, api_key, _resolve_env_key, ollama_model):
            yield _vision_refusal_token()
            return
        provider = resolve_llm_provider(model_str or ollama_model, api_key, _resolve_env_key)
        if cerebras_rejects_webp(provider, images):
            yield _sse({
                "type": "token",
                "token": "Model đang chọn không nhận ảnh WebP. Gửi PNG hoặc JPEG, hoặc chọn model khác.",
            })
            return
    if resolved_key:
        api_key_str = resolved_key
        model_lower = model_str.lower()

        # Cerebras-only model IDs (e.g. "gemma-4-31b") must route to Cerebras even if a
        # Groq key is what's attached to the request — a key-prefix-only check would send
        # them to Groq's API instead, where the model doesn't exist (404).
        if model_str in _CEREBRAS_MODEL_IDS:
            yield from _stream_openai_compatible(
                prompt,
                model_str,
                api_key_str,
                "https://api.cerebras.ai/v1",
                images=images,
            )
            return

        # Route by API key prefix first — most reliable signal
        # 1. Groq (gsk_ prefix — must come before "/" check since Groq has models with "/" in ID)
        if api_key_str.startswith("gsk_"):
            yield from _stream_openai_compatible(
                prompt,
                model_str or "llama-3.3-70b-versatile",
                api_key_str,
                "https://api.groq.com/openai/v1",
                images=images,
            )
            return

        # 2. Cerebras
        if api_key_str.startswith("csk-"):
            yield from _stream_openai_compatible(
                prompt,
                model_str or "llama-3.3-70b",
                api_key_str,
                "https://api.cerebras.ai/v1",
                images=images,
            )
            return

        # 3. OpenRouter
        if api_key_str.startswith("sk-or-") or "/" in model_lower:
            yield from _stream_openai_compatible(
                prompt,
                model_str or "meta-llama/llama-3.3-70b-instruct:free",
                api_key_str,
                "https://openrouter.ai/api/v1",
                images=images,
            )
            return

        # 4. Gemini
        if "gemini" in model_lower or api_key_str.startswith("AIzaSy"):
            yield from _stream_gemini_native(
                prompt,
                model_str or "gemini-2.0-flash",
                api_key_str,
                images=images,
            )
            return

        # 5. Anthropic (sk-ant- prefix — must come before generic OpenAI "sk-" check)
        if "claude" in model_lower or api_key_str.startswith("sk-ant-"):
            yield from _stream_anthropic_native(
                prompt,
                model_str or "claude-sonnet-5",
                api_key_str,
                images=images,
            )
            return

        # 6. OpenAI
        if "gpt-" in model_lower or "o1-" in model_lower or api_key_str.startswith("sk-proj-") or api_key_str.startswith("sk-"):
            yield from _stream_openai_compatible(
                prompt,
                model_str or "gpt-4o-mini",
                api_key_str,
                "https://api.openai.com/v1",
                images=images,
            )
            return

        # 7. Groq fallback by model name (no key prefix match above)
        if "llama" in model_lower or "gemma2" in model_lower or "qwen" in model_lower:
            yield from _stream_openai_compatible(
                prompt,
                model_str or "llama-3.3-70b-versatile",
                api_key_str,
                "https://api.groq.com/openai/v1",
                images=images,
            )
            return

    ollama_body = {
        "model": ollama_model, "prompt": prompt, "stream": True,
        "options": {"temperature": _ANSWER_TEMPERATURE, "num_ctx": _OLLAMA_NUM_CTX},
    }
    packed = ollama_images(images)
    if packed:
        ollama_body["images"] = packed
    try:
        with httpx.stream(
            "POST",
            f"{_OLLAMA_URL}/api/generate",
            json=ollama_body,
            timeout=httpx.Timeout(connect=15.0, read=120.0, write=10.0, pool=10.0),
        ) as response:
            for line in response.iter_lines():
                if not line:
                    continue
                data = json.loads(line)
                if "error" in data:
                    break
                token = data.get("response", "")
                if token:
                    yield _sse({"type": "token", "token": token})
                if data.get("done"):
                    return
    except (httpx.ReadTimeout, httpx.ConnectError, httpx.RemoteProtocolError) as e:
        logger.warning("Ollama stream %s: %s", type(e).__name__, e)
    except Exception as e:
        logger.warning("Ollama stream unexpected error: %s", e)
    # Fallback when LLM is unreachable
    yield from _stream_text_gradually(_UNREACHABLE.get(lang, _UNREACHABLE["en"]), delay=0.018)

def _sanitize_provider_error(provider_label: str, status_code: int) -> str:
    """User-facing message for a failed provider API call — status code only, no
    raw response body. Providers' error text can include account-identifying
    details (e.g. Groq embeds the caller's organization id in every error
    message: "...in organization org_xxxxx...") that shouldn't be echoed back to
    whoever is looking at the chat. The full raw error is still logged
    server-side (see the `logger.warning` call right before each of these)."""
    if status_code in (401, 403):
        detail = "API key không hợp lệ hoặc không có quyền truy cập."
    elif status_code == 404:
        detail = "Không tìm thấy model này ở provider hiện tại."
    elif status_code == 413:
        detail = "Nội dung quá dài cho giới hạn của model này."
    elif status_code == 429:
        detail = "Đã hết hạn mức (rate limit/quota). Thử lại sau hoặc đổi model/provider khác."
    elif status_code >= 500:
        detail = "Provider đang gặp sự cố phía họ. Thử lại sau."
    else:
        detail = "Vui lòng thử lại hoặc đổi model/provider khác."
    label = f"{provider_label} " if provider_label else ""
    return f"Lỗi {label}API ({status_code}): {detail}"

def _stream_gemini_native(
    prompt: str, model: str, api_key: str, images: list[PreparedImage] | None = None,
) -> Generator[str, None, None]:
    model_clean = model.replace("models/", "")
    is_25 = "2.5" in model_clean
    api_ver = "v1beta" if is_25 or any(x in model_clean for x in ["preview", "exp", "latest"]) else "v1"
    url = f"https://generativelanguage.googleapis.com/{api_ver}/models/{model_clean}:streamGenerateContent?alt=sse&key={api_key}"
    headers = {"Content-Type": "application/json"}
    gen_cfg: dict = {"maxOutputTokens": 4096}
    if is_25:
        gen_cfg["thinkingConfig"] = {"thinkingBudget": 0}
    json_data = {
        "contents": [{"parts": gemini_parts(prompt, images)}],
        "generationConfig": gen_cfg,
    }
    token_count = 0
    try:
        with httpx.stream(
            "POST",
            url,
            headers=headers,
            json=json_data,
            timeout=httpx.Timeout(connect=15.0, read=180.0, write=10.0, pool=10.0),
        ) as resp:
            if resp.status_code != 200:
                resp.read()
                try:
                    err = resp.json()
                    msg = err.get("error", {}).get("message", resp.text)
                except Exception:
                    msg = resp.text
                logger.warning("Gemini %s error %s: %s", model_clean, resp.status_code, msg[:300])
                yield _sse({"type": "token", "token": _sanitize_provider_error("Gemini", resp.status_code)})
                return
            for line in resp.iter_lines():
                if not line:
                    continue
                if line.startswith("data: "):
                    try:
                        data = json.loads(line[6:])
                        candidates = data.get("candidates") or []
                        if not candidates:
                            continue
                        parts = candidates[0].get("content", {}).get("parts", [])
                        token = "".join(p.get("text", "") for p in parts if not p.get("thought", False))
                        if token:
                            token_count += 1
                            yield _sse({"type": "token", "token": token})
                    except Exception:
                        pass
    except Exception as e:
        logger.warning("Gemini stream error: %s", e)
        yield _sse({"type": "token", "token": f"Lỗi kết nối Gemini API: {e}"})
        return
    if token_count == 0:
        logger.warning("Gemini %s returned no tokens", model_clean)
        yield _sse({"type": "token", "token": f"⚠️ Gemini **{model_clean}** không phản hồi. Kiểm tra API key hoặc thử lại."})

def _stream_anthropic_native(
    prompt: str, model: str, api_key: str, images: list[PreparedImage] | None = None,
) -> Generator[str, None, None]:
    headers = {
        "x-api-key": api_key,
        "anthropic-version": "2023-06-01",
        "content-type": "application/json",
    }
    json_data = {
        "model": model,
        "max_tokens": 4096,
        "stream": True,
        "messages": [{"role": "user", "content": anthropic_user_content(prompt, images)}],
    }
    token_count = 0
    try:
        with httpx.stream(
            "POST",
            "https://api.anthropic.com/v1/messages",
            headers=headers,
            json=json_data,
            timeout=httpx.Timeout(connect=15.0, read=180.0, write=10.0, pool=10.0),
        ) as resp:
            if resp.status_code != 200:
                resp.read()
                try:
                    err = resp.json()
                    msg = err.get("error", {}).get("message", resp.text)
                except Exception:
                    msg = resp.text
                logger.warning("Anthropic %s error %s: %s", model, resp.status_code, msg[:300])
                yield _sse({"type": "token", "token": _sanitize_provider_error("Anthropic", resp.status_code)})
                return
            event_type = None
            for line in resp.iter_lines():
                if not line:
                    continue
                if line.startswith("event: "):
                    event_type = line[7:].strip()
                    continue
                if line.startswith("data: "):
                    try:
                        data = json.loads(line[6:])
                    except Exception:
                        continue
                    if event_type == "content_block_delta":
                        token = data.get("delta", {}).get("text") or ""
                        if token:
                            token_count += 1
                            yield _sse({"type": "token", "token": token})
    except Exception as e:
        logger.warning("Anthropic stream error: %s", e)
        yield _sse({"type": "token", "token": f"Lỗi kết nối Anthropic API: {e}"})
        return
    if token_count == 0:
        logger.warning("Anthropic %s returned no tokens", model)
        yield _sse({"type": "token", "token": f"⚠️ Model **{model}** không phản hồi. Kiểm tra API key hoặc thử lại."})

def _stream_openai_compatible(
    prompt: str, model: str, api_key: str, base_url: str, images: list[PreparedImage] | None = None,
) -> Generator[str, None, None]:
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json"
    }
    if "openrouter.ai" in base_url:
        headers["HTTP-Referer"] = "https://github.com/aansensei/chatRAG"
        headers["X-Title"] = "chatRAG"
        
    json_data = {
        "model": model,
        "messages": [{"role": "user", "content": openai_user_content(prompt, images)}],
        "stream": True,
        "max_tokens": 4096,
    }
    
    token_count = 0
    try:
        with httpx.stream(
            "POST",
            f"{base_url}/chat/completions",
            headers=headers,
            json=json_data,
            timeout=httpx.Timeout(connect=15.0, read=180.0, write=10.0, pool=10.0),
        ) as resp:
            if resp.status_code != 200:
                resp.read()
                try:
                    err = resp.json()
                    msg = err.get("error", {}).get("message", resp.text)
                except Exception:
                    msg = resp.text
                logger.warning("API %s error %s: %s", base_url, resp.status_code, msg[:300])
                _provider_label = next(
                    (label for host, label in (
                        ("groq.com", "Groq"), ("cerebras.ai", "Cerebras"),
                        ("openrouter.ai", "OpenRouter"), ("openai.com", "OpenAI"),
                    ) if host in base_url),
                    "",
                )
                yield _sse({"type": "token", "token": _sanitize_provider_error(_provider_label, resp.status_code)})
                return
            for line in resp.iter_lines():
                if not line or line == "data: [DONE]":
                    continue
                if line.startswith("data: "):
                    try:
                        data = json.loads(line[6:])
                        choices = data.get("choices") or []
                        if not choices:
                            continue
                        delta = choices[0].get("delta", {})
                        token = delta.get("content") or ""
                        if token:
                            token_count += 1
                            yield _sse({"type": "token", "token": token})
                    except Exception:
                        pass
    except Exception as e:
        logger.warning("API stream error (%s): %s", base_url, e)
        yield _sse({"type": "token", "token": f"Lỗi kết nối API: {e}"})
        return
    if token_count == 0:
        logger.warning("API stream (%s) returned no tokens for model %s", base_url, model)
        yield _sse({"type": "token", "token": f"⚠️ Model **{model}** không phản hồi. Thử đổi sang model khác (Gemini Flash, Llama 3.3...)."})

def _token_of(event: str) -> str:
    try:
        data = json.loads(event[len("data: "):])
        return data.get("token", "") if data.get("type") == "token" else ""
    except Exception:
        return ""
