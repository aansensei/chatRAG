

export const GROQ_MODELS = [
  { id: "llama-3.3-70b-versatile",                   label: "Llama 3.3 · 70B",    note: "280 t/s" },
  { id: "openai/gpt-oss-20b",                        label: "GPT-OSS · 20B",       note: "1000 t/s" },
  { id: "meta-llama/llama-4-scout-17b-16e-instruct", label: "Llama 4 Scout · 17B", note: "New" },
  { id: "qwen/qwen3-32b",                            label: "Qwen3 · 32B",          note: "60 RPM" },
  { id: "llama-3.1-8b-instant",                      label: "Llama 3.1 · 8B",       note: "560 t/s" },
];

export const OPENAI_MODELS = [
  { id: "gpt-4o",                  label: "GPT-4o",          note: "Omni" },
  { id: "gpt-4o-mini",             label: "GPT-4o Mini",     note: "Fast" },
  { id: "o1-mini",                 label: "o1-Mini",         note: "Reason" },
];

export const GEMINI_MODELS = [
  { id: "gemini-2.5-flash",     label: "Gemini 2.5 Flash",  note: "Latest" },
  { id: "gemini-2.0-flash",     label: "Gemini 2.0 Flash",  note: "Stable" },
  { id: "gemini-2.0-flash-lite",label: "Gemini 2.0 Lite",   note: "Fast"   },
];

export const OPENROUTER_MODELS_FALLBACK = [
  { id: "nvidia/nemotron-3-ultra-550b-a55b:free",           label: "Nemotron Ultra 550B", note: "1M ctx" },
  { id: "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free", label: "Nemotron Nano 30B",   note: "Reason" },
  { id: "poolside/laguna-m.1:free",                          label: "Laguna M.1",           note: "262K" },
  { id: "cohere/north-mini-code:free",                       label: "North Mini Code",       note: "Code" },
];

export const OPENROUTER_MODELS = OPENROUTER_MODELS_FALLBACK;

export const CEREBRAS_MODELS = [
  { id: "gpt-oss-120b", label: "GPT-OSS 120B", note: "3000 t/s" },
  { id: "gemma-4-31b",  label: "Gemma 4 31B",  note: "1850 t/s" },
  { id: "zai-glm-4.7",  label: "Z.ai GLM 4.7", note: "355B"     },
];

export const ANTHROPIC_MODELS = [
  { id: "claude-opus-4-8",                label: "Claude Opus 4.8",   note: "Best"     },
  { id: "claude-sonnet-5",                label: "Claude Sonnet 5",   note: "Fast"     },
  { id: "claude-haiku-4-5-20251001",      label: "Claude Haiku 4.5",  note: "Cheapest" },
];

export const MODEL_MIGRATIONS: Record<string, string> = {
  "llama3-8b-8192":                     "llama-3.1-8b-instant",
  "mixtral-8x7b-32768":                 "llama-3.3-70b-versatile",
  "llama3-70b-8192":                    "llama-3.3-70b-versatile",
  "gemini-2.5-flash-preview-05-20":     "gemini-2.5-flash",
  "gemini-2.5-flash-preview-04-17":     "gemini-2.5-flash",
  "gemini-2.5-pro-preview-06-05":       "gemini-2.5-flash",
  "gemini-1.5-flash":                   "gemini-2.0-flash",
  "gemini-1.5-pro":                     "gemini-2.0-flash",
  "qwen/qwen-2.5-72b-instruct:free":    "nvidia/nemotron-3-ultra-550b-a55b:free",
  "microsoft/phi-4-reasoning:free":     "nvidia/nemotron-3-ultra-550b-a55b:free",
  "google/gemma-3-27b-it:free":         "nvidia/nemotron-3-ultra-550b-a55b:free",
  "llama3.1-8b":                        "gpt-oss-120b",
  "llama3.1-70b":                       "gpt-oss-120b",
  "llama-3.3-70b":                      "gpt-oss-120b",
};

export function migrateModel(id: string): string {
  return MODEL_MIGRATIONS[id] ?? id;
}

export const LOCAL_MODELS = [
  { id: "gemma3:4b",        label: "Gemma 3 · 4B",    note: "Fast"   },
  { id: "gemma2:9b",        label: "Gemma 2 · 9B",    note: "Logic"  },
  { id: "llama3:8b",        label: "Llama 3 · 8B",    note: "8K ctx" },
  { id: "phi3:mini",        label: "Phi-3 Mini · 3.8B", note: "128K" },
  { id: "qwen2.5-coder:7b", label: "Qwen 2.5 · 7B",  note: "Code"   },
  { id: "gemma3:12b",       label: "Gemma 3 · 12B",   note: "OOM ⚠" },
];

export const MODELS = [
  ...LOCAL_MODELS,
  ...GROQ_MODELS,
  ...OPENAI_MODELS,
  ...GEMINI_MODELS,
  ...OPENROUTER_MODELS,
  ...CEREBRAS_MODELS,
  ...ANTHROPIC_MODELS,
];

export function isGroqModel(id: string) {
  return GROQ_MODELS.some((m) => m.id === id);
}

export function isOpenAIModel(id: string) {
  return OPENAI_MODELS.some((m) => m.id === id);
}

export function isGeminiModel(id: string) {
  return GEMINI_MODELS.some((m) => m.id === id);
}

export function isOpenRouterModel(id: string) {
  return id.includes("/") && !GROQ_MODELS.some((m) => m.id === id) && !CEREBRAS_MODELS.some((m) => m.id === id);
}

export function isCerebrasModel(id: string) {
  return CEREBRAS_MODELS.some((m) => m.id === id);
}

export function isAnthropicModel(id: string) {
  return ANTHROPIC_MODELS.some((m) => m.id === id);
}

export const getActiveApiKey = (modelId: string) => {
  if (isGroqModel(modelId)) return localStorage.getItem("chatrag_api_key_groq") || localStorage.getItem("chatrag_api_key") || "";
  if (isOpenAIModel(modelId)) return localStorage.getItem("chatrag_api_key_openai") || "";
  if (isGeminiModel(modelId)) return localStorage.getItem("chatrag_api_key_gemini") || "";
  if (isOpenRouterModel(modelId)) return localStorage.getItem("chatrag_api_key_openrouter") || "";
  if (isCerebrasModel(modelId)) return localStorage.getItem("chatrag_api_key_cerebras") || "";
  if (isAnthropicModel(modelId)) return localStorage.getItem("chatrag_api_key_anthropic") || "";
  return "";
};

export const getProviderOfModel = (modelId: string) => {
  if (isGroqModel(modelId)) return "groq";
  if (isOpenAIModel(modelId)) return "openai";
  if (isGeminiModel(modelId)) return "gemini";
  if (isOpenRouterModel(modelId)) return "openrouter";
  if (isCerebrasModel(modelId)) return "cerebras";
  if (isAnthropicModel(modelId)) return "anthropic";
  return "ollama";
};
