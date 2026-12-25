import { useState, useRef, useEffect, useCallback, useMemo } from "react";
import { flushSync } from "react-dom";
import { Paperclip, Image as ImageIcon, KeyRound, Monitor, ArrowUp, ArrowRight, ArrowDown, Plus, Search, X, ChevronRight, ChevronDown, Database, BarChart3, Upload, FolderOpen, CheckCircle, Loader, RefreshCw, Check, Trash2, FileType2, Cpu, Pencil, Square, Settings, Eye, EyeOff, X as XIcon, Globe, LayoutTemplate, Star, LogOut, Users, ListChecks, Clock, Send, Inbox, Languages, MessageSquare, Menu, Bookmark } from "lucide-react";
import { Logo } from "./components/Logo";

import { ChatImageStrip } from "./components/ChatImageStrip";
import { ChangePasswordScreen } from "./components/ChangePasswordScreen";
import { SessionsPanel } from "./components/SessionsPanel";
import { AdminAccountTools, ResetCodeDialog } from "./components/AdminAccountTools";

import { filesFromClipboard, imageErrorText, imageFilesFromList, parseChatErrorDetail, payloadImages, persistImageMarkers, readFileAsChatImage, stripChatImagesForStorage, visionBlocksSend, type ChatImageDraft, type VisionCapability } from "./chatImages";
import { AUTH_TOKEN_KEY as SESSION_TOKEN_KEY, isPasswordConfirmRequest, shouldForceRelogin } from "./authSession";
import { ANTHROPIC_MODELS, CEREBRAS_MODELS, GEMINI_MODELS, GROQ_MODELS, LOCAL_MODELS, MODELS, MODEL_MIGRATIONS, OPENAI_MODELS, OPENROUTER_MODELS, OPENROUTER_MODELS_FALLBACK, getActiveApiKey, getProviderOfModel, migrateModel } from "./models";
import { type AuthUser, DEPARTMENT_OPTIONS, LoginScreen, departmentLabel } from "./components/LoginScreen";
import { type Chat, type ChatScope, type Collection, type KBDocument, type KbRequest, type Message, type Source, type Suggestion, type Toast, type UploadJob, type WebSource } from "./types";
import { ChatMessage, RAGProcessing } from "./components/ChatMessage";
import { ContextBar, fileIcon } from "./components/ContextBar";
import { EmptyState } from "./components/EmptyState";
import { IMAGE_ERROR_LABELS, draftsFromMarkers, rememberImagePreviews } from "./chatImageMemory";
import { JobBadge, SyncPanel } from "./components/SyncPanel";
import { type Lang, UI_STRINGS } from "./uiStrings";
import { SourcePanel } from "./components/SourcePanel";
import { ToastContainer } from "./components/Toasts";
import { TranslatorPanel } from "./components/TranslatorPanel";
import { tryConvertListToTable } from "./components/Markdown";

export { UI_STRINGS } from "./uiStrings";
export { migrateModel, GROQ_MODELS, CEREBRAS_MODELS, isGroqModel, isOpenAIModel, isGeminiModel, isOpenRouterModel, isCerebrasModel, isAnthropicModel } from "./models";
export { INLINE_SPLIT_RE } from "./components/Markdown";
export { groupFilesByFolderPath } from "./components/SyncPanel";
export { countResidualCJK } from "./components/TranslatorPanel";

const AUTH_TOKEN_KEY = SESSION_TOKEN_KEY;
const AUTH_USER_KEY = "chatrag_auth_user";
const AUTH_EXPIRED_EVENT = "chatrag:auth-expired";

// All backend API calls in this app hit relative paths under these prefixes, patching
// fetch once here means every existing and future call site automatically gets the
// Authorization header, instead of threading it through ~20 scattered call sites.
// Guarded so importing this module outside a browser (e.g. the vitest unit tests) doesn't crash.
if (typeof window !== "undefined") {
  const _rawFetch = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const isProtectedApi = /^\/(chat|ingest|memory|metrics|auth)(\/|$|\?)/.test(url);
    if (!isProtectedApi) return _rawFetch(input, init);
    const method = (init.method || (typeof Request !== "undefined" && input instanceof Request ? input.method : "GET")).toUpperCase();
    const token = localStorage.getItem(AUTH_TOKEN_KEY);
    const headers = new Headers(init.headers);
    if (token) headers.set("Authorization", `Bearer ${token}`);
    return _rawFetch(input, { ...init, headers }).then(async (res) => {
      if (res.status !== 401) return res;
      let detail: unknown;
      if (isPasswordConfirmRequest(url, method)) {
        try { detail = (await res.clone().json())?.detail; } catch { detail = undefined; }
      }
      if (shouldForceRelogin(url, res.status, method, detail)) {
        localStorage.removeItem(AUTH_TOKEN_KEY);
        localStorage.removeItem(AUTH_USER_KEY);
        window.dispatchEvent(new Event(AUTH_EXPIRED_EVENT));
      }
      return res;
    });
  };
}

const STORAGE_KEY = "chatrag_sessions";

// Scoped per user so switching accounts on the same browser never shows the
// previous account's cached chats before the server round-trip completes.
function chatsStorageKey(userId: string | null | undefined): string {
  return userId ? `${STORAGE_KEY}_${userId}` : STORAGE_KEY;
}

function loadChatsFromStorage(userId: string | null | undefined): Chat[] {
  try {
    const raw = localStorage.getItem(chatsStorageKey(userId));
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? stripChatImagesForStorage(parsed) : [];
  } catch {
    return [];
  }
}

function saveChatsToStorage(chats: Chat[], userId: string | null | undefined) {
  localStorage.setItem(chatsStorageKey(userId), JSON.stringify(stripChatImagesForStorage(chats)));
}

type PromptTemplate = { id: string; name: string; prompt: string; pinned?: boolean };

const DEFAULT_PROMPT_TEMPLATES: Record<Lang, PromptTemplate[]> = {
  vi: [
    { id: "d1", name: "Tóm tắt báo cáo", prompt: "Tóm tắt [tài liệu] thành các gạch đầu dòng ngắn gọn, nêu rõ số liệu quan trọng." },
    { id: "d2", name: "Dịch sang tiếng Anh", prompt: "Dịch [đoạn văn sau] sang tiếng Anh, giữ nguyên văn phong." },
    { id: "d3", name: "Hỏi đáp chính sách", prompt: "Câu hỏi thường gặp về [chủ đề]." },
    { id: "d4", name: "So sánh chi tiết", prompt: "So sánh chi tiết [các phương án/tài liệu], trình bày dạng bảng." },
    { id: "d5", name: "Giải thích đơn giản", prompt: "Giải thích [nội dung] như đang nói với người mới bắt đầu, tránh thuật ngữ chuyên môn." },
  ],
  en: [
    { id: "d1", name: "Summarize report", prompt: "Summarize [the document] into concise bullet points, highlighting key figures." },
    { id: "d2", name: "Translate to English", prompt: "Translate [the passage] into English, keeping the original tone." },
    { id: "d3", name: "Policy FAQ", prompt: "Frequently asked questions about [the topic]." },
    { id: "d4", name: "Detailed comparison", prompt: "Compare [the options/documents] in detail, presented as a table." },
    { id: "d5", name: "Explain simply", prompt: "Explain [the content] as if talking to a beginner, avoiding jargon." },
  ],
  zh: [
    { id: "d1", name: "总结报告", prompt: "将[文档]总结为简明的要点，突出重要数据。" },
    { id: "d2", name: "翻译成英文", prompt: "将[段落]翻译成英文，保持原有风格。" },
    { id: "d3", name: "政策问答", prompt: "关于[主题]的常见问题。" },
    { id: "d4", name: "详细对比", prompt: "详细比较[方案/文档]，以表格形式呈现。" },
    { id: "d5", name: "简单解释", prompt: "像对初学者解释一样说明[内容]，避免专业术语。" },
  ],
  ja: [
    { id: "d1", name: "レポート要約", prompt: "[文書]を簡潔な箇条書きにまとめ、重要な数値を明記してください。" },
    { id: "d2", name: "英語に翻訳", prompt: "[文章]を元の文体を保ったまま英語に翻訳してください。" },
    { id: "d3", name: "よくある質問", prompt: "[トピック]についてのよくある質問。" },
    { id: "d4", name: "詳細比較", prompt: "[選択肢・資料]を表形式で詳しく比較してください。" },
    { id: "d5", name: "簡単に説明", prompt: "専門用語を避け、初心者に説明するように[内容]を説明してください。" },
  ],
};

const PROMPT_TEMPLATES_KEY = "chatrag_prompt_templates";

function loadPromptTemplates(): PromptTemplate[] {
  try {
    const raw = localStorage.getItem(PROMPT_TEMPLATES_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    // fall through to defaults
  }
  const lang = (localStorage.getItem("ui_lang") as Lang) || "vi";
  return DEFAULT_PROMPT_TEMPLATES[lang] || DEFAULT_PROMPT_TEMPLATES.vi;
}

function savePromptTemplates(templates: PromptTemplate[]) {
  localStorage.setItem(PROMPT_TEMPLATES_KEY, JSON.stringify(templates));
}

function chatGroup(createdAt: number): "today" | "week" | "older" {
  const diff = Date.now() - createdAt;
  if (diff < 86_400_000) return "today";
  if (diff < 7 * 86_400_000) return "week";
  return "older";
}

function crc32(bytes: Uint8Array): number {
  let c = ~0;
  for (let i = 0; i < bytes.length; i++) {
    c ^= bytes[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

function zipStore(files: { name: string; data: Uint8Array }[]): Blob {
  const enc = new TextEncoder();
  const u16 = (n: number) => [n & 0xff, (n >>> 8) & 0xff];
  const u32 = (n: number) => [n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff];
  const parts: (Uint8Array | number[])[] = [];
  const central: (Uint8Array | number[])[] = [];
  let offset = 0;
  for (const f of files) {
    const nameBytes = enc.encode(f.name);
    const crc = crc32(f.data);
    const size = f.data.length;
    const header = [
      0x50, 0x4b, 0x03, 0x04, ...u16(20), ...u16(0), ...u16(0), ...u16(0), ...u16(0),
      ...u32(crc), ...u32(size), ...u32(size), ...u16(nameBytes.length), ...u16(0),
    ];
    parts.push(header, nameBytes, f.data);
    central.push([
      0x50, 0x4b, 0x01, 0x02, ...u16(20), ...u16(20), ...u16(0), ...u16(0), ...u16(0), ...u16(0),
      ...u32(crc), ...u32(size), ...u32(size), ...u16(nameBytes.length),
      ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(offset),
    ], nameBytes);
    offset += header.length + nameBytes.length + size;
  }
  const centralSize = central.reduce((a, c) => a + c.length, 0);
  const end = [
    0x50, 0x4b, 0x05, 0x06, ...u16(0), ...u16(0), ...u16(files.length), ...u16(files.length),
    ...u32(centralSize), ...u32(offset), ...u16(0),
  ];
  const toBytes = (x: Uint8Array | number[]) => (x instanceof Uint8Array ? x : new Uint8Array(x));
  const blobParts = [...parts, ...central, end].map(toBytes);
  return new Blob(blobParts as BlobPart[], {
    type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  });
}

function formatSourceLines(m: Message): string[] {
  const lines: string[] = [];
  if (m.sources && m.sources.length) {
    lines.push(...m.sources.map((s) => s.filename || s.title));
  }
  if (m.webSources && m.webSources.length) {
    lines.push(...m.webSources.map((s) => `${s.title} (${s.href})`));
  }
  return lines;
}

function buildDocx(title: string, messages: { role: string; content: string; sourceLines?: string[] }[], labels: { you: string; sources: string }): Blob {
  const enc = new TextEncoder();
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const para = (text: string, bold = false) => {
    const runs = esc(text).split("\n").map((ln, i) => (i > 0 ? "<w:br/>" : "") + `<w:t xml:space="preserve">${ln}</w:t>`).join("");
    return `<w:p><w:r>${bold ? "<w:rPr><w:b/></w:rPr>" : ""}${runs}</w:r></w:p>`;
  };
  const body = [para(title, true)];
  for (const m of messages) {
    body.push(para(m.role === "user" ? `${labels.you}:` : "Ciel:", true));
    body.push(para(m.content.trim()));
    if (m.sourceLines && m.sourceLines.length) {
      body.push(para(`${labels.sources}: ` + m.sourceLines.join(", ")));
    }
  }
  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body.join("")}<w:sectPr/></w:body></w:document>`;
  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`;
  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`;
  return zipStore([
    { name: "[Content_Types].xml", data: enc.encode(contentTypes) },
    { name: "_rels/.rels", data: enc.encode(rels) },
    { name: "word/document.xml", data: enc.encode(documentXml) },
  ]);
}

declare global {
  interface Window {
    katex?: { renderToString: (tex: string, opts: object) => string };
  }
}

// ── Main App ───────────────────────────────────────────────────────────────

export default function App() {
  const [authToken, setAuthToken] = useState<string | null>(() => localStorage.getItem(AUTH_TOKEN_KEY));
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(() => {
    try { return JSON.parse(localStorage.getItem(AUTH_USER_KEY) || "null"); } catch { return null; }
  });
  const [authUiLang, setAuthUiLang] = useState<Lang>(() => (localStorage.getItem("ui_lang") as Lang) || "vi");
  const handleSetAuthUiLang = (lang: Lang) => {
    localStorage.setItem("ui_lang", lang);
    setAuthUiLang(lang);
  };

  useEffect(() => {
    const onExpired = () => { setAuthToken(null); setCurrentUser(null); };
    window.addEventListener(AUTH_EXPIRED_EVENT, onExpired);
    return () => window.removeEventListener(AUTH_EXPIRED_EVENT, onExpired);
  }, []);

  useEffect(() => {
    if (!authToken) return;
    let cancelled = false;
    fetch("/auth/me")
      .then(async (res) => {
        if (cancelled) return;
        if (res.status === 401) {
          setAuthToken(null);
          setCurrentUser(null);
          return;
        }
        if (!res.ok) return;
        const user = await res.json();
        const next: AuthUser = {
          id: user.id,
          email: user.email,
          role: user.role,
          created_at: user.created_at,
          department: user.department,
          is_department_head: user.is_department_head,
          expires_at: user.expires_at,
          must_change_password: !!user.must_change_password,
        };
        localStorage.setItem(AUTH_USER_KEY, JSON.stringify(next));
        setCurrentUser(next);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [authToken]);

  const handleLogin = (token: string, user: AuthUser) => {
    localStorage.setItem(AUTH_TOKEN_KEY, token);
    localStorage.setItem(AUTH_USER_KEY, JSON.stringify(user));
    setAuthToken(token);
    setCurrentUser(user);
  };

  const handleLogout = () => {
    const token = localStorage.getItem(AUTH_TOKEN_KEY);
    if (token) {
      fetch("/auth/logout", { method: "POST" }).catch(() => {});
    }
    localStorage.removeItem(AUTH_TOKEN_KEY);
    localStorage.removeItem(AUTH_USER_KEY);
    setAuthToken(null);
    setCurrentUser(null);
  };

  const handlePasswordChanged = (token: string, user: Record<string, unknown>) => {
    if (token) {
      localStorage.setItem(AUTH_TOKEN_KEY, token);
      setAuthToken(token);
    }
    const next: AuthUser = {
      id: String(user.id || currentUser?.id || ""),
      email: String(user.email || currentUser?.email || ""),
      role: String(user.role || currentUser?.role || "user"),
      created_at: Number(user.created_at || currentUser?.created_at || 0),
      department: (user.department as string | null | undefined) ?? currentUser?.department,
      is_department_head: Boolean(user.is_department_head ?? currentUser?.is_department_head),
      expires_at: (user.expires_at as number | null | undefined) ?? currentUser?.expires_at,
      must_change_password: false,
    };
    localStorage.setItem(AUTH_USER_KEY, JSON.stringify(next));
    setCurrentUser(next);
  };

  if (!authToken) {
    return <LoginScreen uiLang={authUiLang} onSetUiLang={handleSetAuthUiLang} onLogin={handleLogin} />;
  }

  if (currentUser?.must_change_password) {
    const S = UI_STRINGS[authUiLang];
    return (
      <ChangePasswordScreen
        labels={S}
        forced
        onChanged={handlePasswordChanged}
        onCancel={handleLogout}
      />
    );
  }

  // Keying on the user id forces a full remount on every login/logout, otherwise
  // React reuses the same AuthedApp instance across accounts in the same tab and
  // in-memory state (chats, KB filters, etc.) from the previous user leaks through
  // until a hard page reload happens to wipe it.
  return <AuthedApp key={currentUser?.id ?? "anon"} currentUser={currentUser} onLogout={handleLogout} onPasswordChanged={handlePasswordChanged} />;
}

function AuthedApp({ currentUser, onLogout, onPasswordChanged }: { currentUser: AuthUser | null; onLogout: () => void; onPasswordChanged: (token: string, user: Record<string, unknown>) => void }) {
  // Renaming a shared KB folder is restricted to admins and Ban Giám đốc, everyone
  // else needs to go through the (not yet built) approval workflow instead of
  // renaming freely.
  const canRenameFolders = currentUser?.role === "admin" || currentUser?.department === "Ban Giám đốc";
  // Mirrors has_write_authority in the backend's permissions.py, which decides in the end:
  // admins and Ban Giám đốc can add/delete anywhere, a department head only in their own
  // department's folder and its subfolders. Everyone else has to file a request instead.
  const canActOnCollection = (collection: string) => {
    if (currentUser?.role === "admin" || currentUser?.department === "Ban Giám đốc") return true;
    const departments = DEPARTMENT_OPTIONS.map((d) => d.value.toLowerCase());
    const owner = collection.toLowerCase().split("/").map((part) => part.trim()).reverse().find((part) => departments.includes(part));
    return !!currentUser?.is_department_head && !!owner && currentUser?.department?.toLowerCase() === owner;
  };
  const [chats, setChats] = useState<Chat[]>(() => loadChatsFromStorage(currentUser?.id));
  const [chatsSynced, setChatsSynced] = useState(false);
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [mode, setMode] = useState<"chat" | "translate">("chat");
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const getProviderKeyInfo = (provider: string) => {
    switch (provider) {
      case "groq":
        return {
          key: apiKeyGroq,
          setKey: setApiKeyGroq,
          localKey: "chatrag_api_key_groq",
          label: "Groq",
          placeholder: "gsk_...",
          models: GROQ_MODELS,
          link: "console.groq.com",
        };
      case "openai":
        return {
          key: apiKeyOpenAI,
          setKey: setApiKeyOpenAI,
          localKey: "chatrag_api_key_openai",
          label: "OpenAI",
          placeholder: "sk-...",
          models: OPENAI_MODELS,
          link: "platform.openai.com",
        };
      case "gemini":
        return {
          key: apiKeyGemini,
          setKey: setApiKeyGemini,
          localKey: "chatrag_api_key_gemini",
          label: "Gemini",
          placeholder: "AIzaSy...",
          models: GEMINI_MODELS,
          link: "aistudio.google.com",
        };
      case "openrouter":
        return {
          key: apiKeyOpenRouter,
          setKey: setApiKeyOpenRouter,
          localKey: "chatrag_api_key_openrouter",
          label: "OpenRouter",
          placeholder: "sk-or-...",
          models: OPENROUTER_MODELS,
          link: "openrouter.ai/keys",
        };
      case "cerebras":
        return {
          key: apiKeyCerebras,
          setKey: setApiKeyCerebras,
          localKey: "chatrag_api_key_cerebras",
          label: "Cerebras",
          placeholder: "csk-...",
          models: CEREBRAS_MODELS,
          link: "cloud.cerebras.ai",
        };
      case "anthropic":
        return {
          key: apiKeyAnthropic,
          setKey: setApiKeyAnthropic,
          localKey: "chatrag_api_key_anthropic",
          label: "Anthropic",
          placeholder: "sk-ant-...",
          models: ANTHROPIC_MODELS,
          link: "console.anthropic.com",
        };
      default:
        return null;
    }
  };

  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [pendingImages, setPendingImages] = useState<ChatImageDraft[]>([]);
  const [composerDragOver, setComposerDragOver] = useState(false);
  const [visionCapability, setVisionCapability] = useState<VisionCapability | null>(null);
  const [visionWarning, setVisionWarning] = useState("");
  const [imageError, setImageError] = useState("");
  const chatImageInputRef = useRef<HTMLInputElement>(null);
  const pendingImagesRef = useRef<ChatImageDraft[]>([]);
  pendingImagesRef.current = pendingImages;
  const [inputFocused, setInputFocused] = useState(false);
  const [showScrollBtn, setShowScrollBtn] = useState(false);
  const [browsePreview, setBrowsePreview] = useState<{ url: string; domain: string } | null>(null);
  const [isBrowsing, setIsBrowsing] = useState(false);
  const [webSearchMode, setWebSearchMode] = useState(false);
  const [isWebSearching, setIsWebSearching] = useState(false);
  const webSearchResultsRef = useRef<WebSource[]>([]);
  const isWebSearchActiveRef = useRef(false);
  const activeChat = chats.find((c) => c.id === activeChatId) ?? null;
  const [activeSource, setActiveSource] = useState<Source | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isStreaming, setIsStreaming] = useState(false);
  const streamingChatIdRef = useRef<string | null>(null);
  const activeChatIdRef = useRef<string | null>(null);
  const chatsRef = useRef<Chat[]>(chats);
  const [processingStep, setProcessingStep] = useState("embedding");
  const [processingLabel, setProcessingLabel] = useState("");
  const [readingSources, setReadingSources] = useState<string[]>([]);

  const getContextualLabel = (step: string, question: string): string => {
    const q = question.length > 36 ? question.slice(0, 36) + "…" : question;
    const map: Record<string, string> = {
      "web-search": S.stepWebSearch(q),
      embedding: S.stepEmbedding(q),
      searching: S.stepSearching(q),
      filtering: S.stepFiltering,
      generating: S.stepGenerating,
    };
    return map[step] ?? step;
  };
  const [activeSourceId, setActiveSourceId] = useState<string | null>(null);
  const [uploadJobs, setUploadJobs] = useState<UploadJob[]>([]);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const [kbDocs, setKbDocs] = useState<KBDocument[]>([]);
  const [kbOpen, setKbOpen] = useState(false);
  const [kbLoading, setKbLoading] = useState(false);
  const [kbFilter, setKbFilter] = useState<string | null>(null);
  const [pendingFolders, setPendingFolders] = useState<string[]>([]);
  const [addingFolder, setAddingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [chatScope, setChatScope] = useState<ChatScope>({ type: "all" });
  const [collections, setCollections] = useState<Collection[]>([]);
  const [hybridMode, setHybridMode] = useState(() => localStorage.getItem("chatrag_hybrid") === "true");
  const [effortMode, setEffortMode] = useState<"fast" | "balanced" | "reasoning">(() => {
    const stored = localStorage.getItem("chatrag_effort");
    return stored === "fast" || stored === "reasoning" ? stored : "balanced";
  });
  const [activeModel, setActiveModel] = useState(() => {
    const stored = localStorage.getItem("chatrag_model") || "gemma3:4b";
    const migrated = MODEL_MIGRATIONS[stored];
    if (migrated) {
      localStorage.setItem("chatrag_model", migrated);
      return migrated;
    }
    return stored;
  });
  const [ollamaModels, setOllamaModels] = useState<string[]>([]);
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const exportMenuRef = useRef<HTMLDivElement>(null);
  const [promptTemplates, setPromptTemplates] = useState<PromptTemplate[]>(loadPromptTemplates);
  const [templateMenuOpen, setTemplateMenuOpen] = useState(false);
  const [addingTemplate, setAddingTemplate] = useState(false);
  const [editingTemplateId, setEditingTemplateId] = useState<string | null>(null);
  const [newTemplateName, setNewTemplateName] = useState("");
  const [newTemplatePrompt, setNewTemplatePrompt] = useState("");
  const [templateSearch, setTemplateSearch] = useState("");
  const templateMenuRef = useRef<HTMLDivElement>(null);
  const [deletingChatId, setDeletingChatId] = useState<string | null>(null);
  // Bulk multi-select delete for chat history, separate from the single-chat
  // delete above so that flow stays untouched.
  const [chatSelectMode, setChatSelectMode] = useState(false);
  const [selectedChatIds, setSelectedChatIds] = useState<Set<string>>(new Set());
  const [bulkDeletingChats, setBulkDeletingChats] = useState(false);
  const [clearDataConfirmOpen, setClearDataConfirmOpen] = useState(false);
  const [clearDataPassword, setClearDataPassword] = useState("");
  const [clearDataError, setClearDataError] = useState("");
  const [clearDataVerifying, setClearDataVerifying] = useState(false);
  // Destructive KB actions (delete folder/group/document) require re-entering the
  // admin password, same idea as clearData above, but generic over any delete action.
  const [kbDeleteAction, setKbDeleteAction] = useState<(() => void | Promise<void>) | null>(null);
  const [kbDeletePassword, setKbDeletePassword] = useState("");
  const [kbDeleteError, setKbDeleteError] = useState("");
  const [kbDeleteVerifying, setKbDeleteVerifying] = useState(false);
  // Multi-select for bulk-deleting several KB collections at once (admin only,
  // inside the Knowledge Base browser modal).
  const [selectedKbFolders, setSelectedKbFolders] = useState<Set<string>>(new Set());
  // Rename-approval workflow: non-privileged users submit a request instead of
  // renaming directly; admins/Ban Giám đốc review and approve or reject it.
  const [renameRequestTarget, setRenameRequestTarget] = useState<{ name: string; displayName: string } | null>(null);
  const [renameRequestNewName, setRenameRequestNewName] = useState("");
  const [renameRequestSubmitting, setRenameRequestSubmitting] = useState(false);
  const [renameRequestsOpen, setRenameRequestsOpen] = useState(false);
  const [renameRequests, setRenameRequests] = useState<KbRequest[]>([]);
  const [renameRequestsLoading, setRenameRequestsLoading] = useState(false);
  const [rejectingRequestId, setRejectingRequestId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  // Approving a "delete entire folder" request is far more destructive than any
  // other request type here, it wipes every document in that folder at once,
  // with no undo if the source files aren't preserved elsewhere. Everything else
  // (rename, single-document delete, add-confirmation) approves in one click.
  const [confirmingApproveId, setConfirmingApproveId] = useState<string | null>(null);
  const [auditOpen, setAuditOpen] = useState(false);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditSummary, setAuditSummary] = useState<{
    total_queries: number; avg_latency_ms: number; error_count: number;
    by_model: Record<string, { count: number; avg_latency_ms: number; errors: number }>;
    by_user: Record<string, number>;
  } | null>(null);
  const [auditRows, setAuditRows] = useState<{
    ts: number; user_email: string | null; question: string | null; model: string;
    collections: string[]; document_ids: string[]; latency_ms: number; success: boolean;
  }[]>([]);
  const [auditFilterUser, setAuditFilterUser] = useState("");
  const loadAudit = useCallback(async (filterUser?: string) => {
    setAuditLoading(true);
    try {
      const [summaryRes, auditRes] = await Promise.all([
        fetch("/metrics/summary"),
        fetch(`/metrics/audit${filterUser ? `?user_email=${encodeURIComponent(filterUser)}` : ""}`),
      ]);
      if (summaryRes.ok) setAuditSummary(await summaryRes.json());
      if (auditRes.ok) setAuditRows((await auditRes.json()).rows);
    } finally {
      setAuditLoading(false);
    }
  }, []);
  const [userMgmtOpen, setUserMgmtOpen] = useState(false);
  const [userList, setUserList] = useState<AuthUser[]>([]);
  const [userListLoading, setUserListLoading] = useState(false);
  const [newUserEmail, setNewUserEmail] = useState("");
  const [newUserPassword, setNewUserPassword] = useState("");
  const [newUserRole, setNewUserRole] = useState<"user" | "admin">("user");
  const [newUserDepartment, setNewUserDepartment] = useState("");
  const [newUserIsDeptHead, setNewUserIsDeptHead] = useState(false);
  const [newUserExpiry, setNewUserExpiry] = useState("");
  const [userMgmtError, setUserMgmtError] = useState("");
  const [creatingUser, setCreatingUser] = useState(false);
  const [deletingUserId, setDeletingUserId] = useState<string | null>(null);

  const refreshUserList = useCallback(async () => {
    setUserListLoading(true);
    try {
      const res = await fetch("/auth/users");
      if (res.ok) setUserList(await res.json());
    } finally {
      setUserListLoading(false);
    }
  }, []);

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newUserEmail.trim() || !newUserPassword || creatingUser) return;
    setCreatingUser(true);
    setUserMgmtError("");
    try {
      const res = await fetch("/auth/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: newUserEmail.trim(), password: newUserPassword, role: newUserRole, department: newUserDepartment || null,
          is_department_head: newUserRole === "user" && !!newUserDepartment && newUserIsDeptHead,
          expires_at: newUserExpiry ? Math.floor(new Date(newUserExpiry + "T23:59:59").getTime() / 1000) : null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setUserMgmtError(data?.detail || S.userMgmtGenericError);
        return;
      }
      setNewUserEmail("");
      setNewUserPassword("");
      setNewUserRole("user");
      setNewUserDepartment("");
      setNewUserIsDeptHead(false);
      setNewUserExpiry("");
      refreshUserList();
    } catch {
      setUserMgmtError(S.userMgmtGenericError);
    } finally {
      setCreatingUser(false);
    }
  };

  const handleDeleteUser = async (id: string) => {
    await fetch(`/auth/users/${id}`, { method: "DELETE" });
    setDeletingUserId(null);
    refreshUserList();
  };

  const handleUpdateUserDepartment = async (id: string, department: string) => {
    await fetch(`/auth/users/${id}/department`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ department: department || null }),
    });
    refreshUserList();
  };

  const handleToggleDeptHead = async (id: string, isDepartmentHead: boolean) => {
    await fetch(`/auth/users/${id}/department-head`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ is_department_head: isDepartmentHead }),
    });
    refreshUserList();
  };

  const handleUpdateUserExpiry = async (id: string, dateStr: string) => {
    const expires_at = dateStr ? Math.floor(new Date(dateStr + "T23:59:59").getTime() / 1000) : null;
    await fetch(`/auth/users/${id}/expiry`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ expires_at }),
    });
    refreshUserList();
  };
  const [uiLang, setUiLang] = useState<Lang>(() => (localStorage.getItem("ui_lang") as Lang) || "vi");
  const [langMenuOpen, setLangMenuOpen] = useState(false);
  const S = UI_STRINGS[uiLang];
  const SENSITIVITY_BADGE: Record<string, { label: string; color: string; bg: string }> = {
    public: { label: S.sensitivityPublic, color: "#86efac", bg: "rgba(34,197,94,0.12)" },
    confidential: { label: S.sensitivityConfidential, color: "#fcd34d", bg: "rgba(245,158,11,0.15)" },
    secret: { label: S.sensitivitySecret, color: "#f87171", bg: "rgba(239,68,68,0.15)" },
  };
  const updateDocSensitivity = async (documentId: string, value: string) => {
    const r = await fetch(`/ingest/documents/${documentId}/sensitivity`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sensitivity: value }),
    });
    if (r.ok) loadKbDocs(); else addToast(S.sensitivityUpdateFailed, "error");
  };
  const handleSetLang = (lang: Lang) => { localStorage.setItem("ui_lang", lang); setUiLang(lang); };
  useEffect(() => {
    // Re-derive default template names when the UI language changes (or on first
    // mount, to self-heal a language cached from before this per-language default
    // existed), but only if the user never actually customized the defaults
    // (added/removed any), so real user edits are never overwritten.
    const defaultIds = new Set(["d1", "d2", "d3", "d4", "d5"]);
    const currentIds = promptTemplates.map((t) => t.id);
    // A pinned template is real user customization even though its id is still
    // one of the defaults, without this check, pinning one and later touching
    // this effect again (e.g. a page reload) would silently wipe the pin, since
    // the id-set check alone can't tell "untouched" apart from "same 5 ids, but
    // the user changed something about them."
    const isUntouchedDefaults = currentIds.length === defaultIds.size
      && currentIds.every((id) => defaultIds.has(id))
      && !promptTemplates.some((t) => t.pinned);
    if (isUntouchedDefaults) {
      const fresh = DEFAULT_PROMPT_TEMPLATES[uiLang] || DEFAULT_PROMPT_TEMPLATES.vi;
      setPromptTemplates(fresh);
      savePromptTemplates(fresh);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uiLang]);
  const modelMenuRef = useRef<HTMLDivElement>(null);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [loadingSuggestions, setLoadingSuggestions] = useState(true);
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(new Set(["default"]));
  const [renamingFolder, setRenamingFolder] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [movingDoc, setMovingDoc] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState<string | null>(null);
  const [showSearch, setShowSearch] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [modelSettingsOpen, setModelSettingsOpen] = useState(false);
  const [apiKey, setApiKey] = useState(() => localStorage.getItem("chatrag_api_key") || "");
  const [apiKeyGroq, setApiKeyGroq] = useState(() => localStorage.getItem("chatrag_api_key_groq") || localStorage.getItem("chatrag_api_key") || "");
  const [apiKeyOpenAI, setApiKeyOpenAI] = useState(() => localStorage.getItem("chatrag_api_key_openai") || "");
  const [apiKeyGemini, setApiKeyGemini] = useState(() => localStorage.getItem("chatrag_api_key_gemini") || "");
  const [apiKeyOpenRouter, setApiKeyOpenRouter] = useState(() => localStorage.getItem("chatrag_api_key_openrouter") || "");
  const [apiKeyCerebras, setApiKeyCerebras] = useState(() => localStorage.getItem("chatrag_api_key_cerebras") || "");
  const [apiKeyAnthropic, setApiKeyAnthropic] = useState(() => localStorage.getItem("chatrag_api_key_anthropic") || "");
  const [serverProviders, setServerProviders] = useState<Record<string, boolean>>({});
  const [orModels, setOrModels] = useState<{id:string,label:string,note:string}[]>(OPENROUTER_MODELS_FALLBACK);
  const [orLoading, setOrLoading] = useState(false);

  // Models available for "regenerate with a different model", only providers with
  // a configured key (local or server .env), since offering a model that will just
  // fail on click isn't useful. Ollama is always available (no key needed).
  const availableModelsForRegenerate = useMemo(() => {
    const list: { id: string; label: string; providerLabel: string }[] = LOCAL_MODELS.map((m) => ({
      id: m.id, label: m.label, providerLabel: "Ollama",
    }));
    const providerDefs: { id: string; label: string; key: string; models: { id: string; label: string }[] }[] = [
      { id: "groq", label: "Groq", key: apiKeyGroq, models: GROQ_MODELS },
      { id: "cerebras", label: "Cerebras", key: apiKeyCerebras, models: CEREBRAS_MODELS },
      { id: "openai", label: "OpenAI", key: apiKeyOpenAI, models: OPENAI_MODELS },
      { id: "gemini", label: "Gemini", key: apiKeyGemini, models: GEMINI_MODELS },
      { id: "openrouter", label: "OpenRouter", key: apiKeyOpenRouter, models: orModels },
      { id: "anthropic", label: "Anthropic", key: apiKeyAnthropic, models: ANTHROPIC_MODELS },
    ];
    for (const p of providerDefs) {
      if (p.key.trim() || serverProviders[p.id]) {
        list.push(...p.models.map((m) => ({ id: m.id, label: m.label, providerLabel: p.label })));
      }
    }
    return list;
  }, [apiKeyGroq, apiKeyCerebras, apiKeyOpenAI, apiKeyGemini, apiKeyOpenRouter, apiKeyAnthropic, orModels, serverProviders]);

  const [modelMenuView, setModelMenuView] = useState<"providers" | "ollama" | "groq" | "openai" | "gemini" | "openrouter" | "cerebras" | "anthropic">("providers");
  const [editingProviderKey, setEditingProviderKey] = useState<string | null>(null);
  const [showApiKey, setShowApiKey] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [changePasswordOpen, setChangePasswordOpen] = useState(false);
  const [sessionsOpen, setSessionsOpen] = useState(false);
  const [resetCodeInfo, setResetCodeInfo] = useState<{ email: string; code: string; expiresAt: number } | null>(null);
  const [memoryPanelOpen, setMemoryPanelOpen] = useState(false);
  const [memoryTab, setMemoryTab] = useState<"global" | "chat">("global");
  const [chatNoteInputs, setChatNoteInputs] = useState<Record<string, string>>({});
  const [expandedChatNotes, setExpandedChatNotes] = useState<Set<string>>(new Set());
  const [kbBrowserOpen, setKbBrowserOpen] = useState(false);
  const [kbBrowserFolder, setKbBrowserFolder] = useState<string | null>(null);
  const [kbBrowserSearch, setKbBrowserSearch] = useState("");
  const [kbViewerDoc, setKbViewerDoc] = useState<KBDocument | null>(null);
  const [kbViewerContent, setKbViewerContent] = useState<
    | { kind: "pdf" | "image"; url: string }
    | { kind: "html"; html: string }
    | { kind: "text"; text: string }
    | { kind: "loading" }
    | { kind: "error" }
    | null
  >(null);
  const [kbBrowserConfirmDeleteDoc, setKbBrowserConfirmDeleteDoc] = useState<string | null>(null);
  const [memories, setMemories] = useState<{ id: string; content: string; created_at: number }[]>([]);
  const [newMemory, setNewMemory] = useState("");
  const [memParticles, setMemParticles] = useState<string[]>([]);
  const avatarBtnRef = useRef<HTMLButtonElement>(null);

  const refreshMemories = async () => {
    try {
      const r = await fetch("/memory");
      if (r.ok) setMemories(await r.json());
    } catch {}
  };
  const addMemory = async () => {
    const c = newMemory.trim();
    if (!c) return;
    const r = await fetch("/memory", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ content: c }) });
    if (r.ok) { setNewMemory(""); refreshMemories(); }
    else { const err = await r.json().catch(() => ({})); addToast(err?.detail || S.memorySaveFailed, "error"); }
  };
  const deleteMemory = async (id: string) => {
    const r = await fetch(`/memory/${id}`, { method: "DELETE" });
    if (r.ok) refreshMemories();
  };
  const addChatNote = (chatId: string, text: string) => {
    const t = text.trim();
    if (!chatId || !t) return;
    setChats((prev) => {
      const updated = prev.map((c) => {
        if (c.id !== chatId) return c;
        const existing = Array.isArray(c.notes) ? c.notes : c.notes ? [c.notes as unknown as string] : [];
        return { ...c, notes: [...existing, t] };
      });
      saveChatsToStorage(updated, currentUser?.id);
      return updated;
    });
    setChatNoteInputs((prev) => ({ ...prev, [chatId]: "" }));
  };
  const deleteChatNote = (chatId: string, idx: number) => {
    if (!chatId) return;
    setChats((prev) => {
      const updated = prev.map((c) => {
        if (c.id !== chatId) return c;
        const existing = Array.isArray(c.notes) ? c.notes : c.notes ? [c.notes as unknown as string] : [];
        return { ...c, notes: existing.filter((_, i) => i !== idx) };
      });
      saveChatsToStorage(updated, currentUser?.id);
      return updated;
    });
  };
  const clearChatNotes = (chatId: string) => {
    if (!chatId) return;
    setChats((prev) => {
      const updated = prev.map((c) => (c.id === chatId ? { ...c, notes: [] } : c));
      saveChatsToStorage(updated, currentUser?.id);
      return updated;
    });
  };
  const toggleChatNoteExpand = (chatId: string) => {
    setExpandedChatNotes((prev) => {
      const next = new Set(prev);
      if (next.has(chatId)) next.delete(chatId);
      else next.add(chatId);
      return next;
    });
  };
  useEffect(() => { refreshMemories(); }, []);
  useEffect(() => {
    if (!memoryPanelOpen || memoryTab !== "chat") return;
    const id = activeChatId ?? chats[0]?.id;
    if (id) setExpandedChatNotes((prev) => (prev.has(id) ? prev : new Set(prev).add(id)));
  }, [memoryPanelOpen, memoryTab, activeChatId]);

  useEffect(() => {
    fetch("/chat/providers").then(r => r.ok ? r.json() : {}).then(setServerProviders).catch(() => {});
  }, []);

  useEffect(() => {
    sessionStorage.setItem("uploadJobs", JSON.stringify(uploadJobs));
  }, [uploadJobs]);

  useEffect(() => {
    const raw = sessionStorage.getItem("uploadJobs");
    if (!raw) return;
    try {
      const saved: UploadJob[] = JSON.parse(raw);
      if (!saved.length) return;
      setUploadJobs(saved);
      saved
        .filter((j) => !["completed", "failed"].includes(j.status))
        .forEach((j) => pollJob(j.jobId, j.filename));
    } catch {}
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const profileRef = useRef<HTMLDivElement>(null);
  const chatFileInputRef = useRef<HTMLInputElement>(null);
  const kbSectionRef = useRef<HTMLDivElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const sendLockRef = useRef(false);
  const pollIntervalsRef = useRef<Map<string, ReturnType<typeof setInterval>>>(new Map());
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const userScrolledRef = useRef(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const addToast = useCallback((msg: string, type: Toast["type"] = "info") => {
    const id = Date.now().toString();
    setToasts((prev) => [...prev, { id, msg, type }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 3500);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pollJob = useCallback((jobId: string, filename: string) => {
    if (pollIntervalsRef.current.has(jobId)) return;
    const interval = setInterval(async () => {
      try {
        const res = await fetch(`/ingest/jobs/${jobId}`);
        if (!res.ok) return;
        const data = await res.json();
        const status = data.status as UploadJob["status"];
        const progress = data.progress !== undefined ? parseInt(data.progress) : undefined;
        setUploadJobs((prev) => prev.map((j) => {
          if (j.jobId !== jobId) return j;
          const progressChanged = progress !== undefined && progress !== j.progress;
          return { ...j, status, step: data.step, error: data.error, progress, progressAt: progressChanged ? Date.now() : j.progressAt };
        }));
        if (status === "completed") {
          addToast(`"${filename}" is ready to query`, "success");
          clearInterval(interval);
          pollIntervalsRef.current.delete(jobId);
        } else if (status === "failed") {
          const isCancelled = data.error === "Cancelled by user";
          if (!isCancelled) addToast(`"${filename}" failed to process`, "error");
          clearInterval(interval);
          pollIntervalsRef.current.delete(jobId);
        }
      } catch {
        clearInterval(interval);
        pollIntervalsRef.current.delete(jobId);
      }
    }, 2000);
    pollIntervalsRef.current.set(jobId, interval);
  }, [addToast]);

  const cancelJob = useCallback(async (jobId: string) => {
    const iv = pollIntervalsRef.current.get(jobId);
    if (iv) { clearInterval(iv); pollIntervalsRef.current.delete(jobId); }
    await fetch(`/ingest/jobs/${jobId}`, { method: "DELETE" }).catch(() => {});
    setUploadJobs((prev) => prev.map((j) => j.jobId === jobId ? { ...j, status: "failed", error: "Cancelled by user" } : j));
  }, []);

  const loadKbDocs = useCallback(async () => {
    setKbLoading(true);
    try {
      const res = await fetch("/ingest/documents");
      if (res.ok) setKbDocs(await res.json());
    } finally {
      setKbLoading(false);
    }
  }, []);

  const fetchCollections = useCallback(async () => {
    const res = await fetch("/ingest/collections");
    if (res.ok) setCollections(await res.json());
  }, []);

  const fetchSuggestions = useCallback(async (scope: ChatScope, lang?: Lang) => {
    setLoadingSuggestions(true);
    try {
      const params = new URLSearchParams();
      if (scope.type === "selected") params.set("collections", scope.collections.map(encodeURIComponent).join(","));
      params.set("lang", lang || "vi");
      const res = await fetch(`/chat/suggestions?${params}`);
      if (res.ok) setSuggestions(await res.json());
    } finally {
      setLoadingSuggestions(false);
    }
  }, []);

  const stopGeneration = useCallback(() => {
    abortControllerRef.current?.abort();
    setIsProcessing(false);
    setIsStreaming(false);
    setReadingSources([]);
    streamingChatIdRef.current = null;
    sendLockRef.current = false;
  }, []);

  const submitFeedback = useCallback((messageId: string, question: string, answer: string, rating: "up" | "down", model: string | undefined, documentIds: string[]) => {
    setChats((prev) => {
      const updated = prev.map((c) => ({
        ...c,
        messages: c.messages.map((m) => (m.id === messageId ? { ...m, feedback: rating } : m)),
      }));
      saveChatsToStorage(updated, currentUser?.id);
      return updated;
    });
    setMessages((prev) => prev.map((m) => (m.id === messageId ? { ...m, feedback: rating } : m)));
    addToast(rating === "up" ? S.feedbackGoodTitle : S.feedbackBadTitle, "success");
    fetch("/chat/feedback", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question, answer, rating, model, document_ids: documentIds }),
    }).then((r) => { if (!r.ok) addToast(S.feedbackSaveFailed, "error"); }).catch(() => addToast("Feedback lưu thất bại", "error"));
  }, [currentUser?.id, addToast, S]);

  const deleteKbDoc = useCallback(async (docId: string, name: string) => {
    await fetch(`/ingest/documents/${docId}`, { method: "DELETE" });
    setKbDocs((prev) => prev.filter((d) => d.document_id !== docId));
    addToast(`Deleted "${name}"`, "info");
  }, [addToast]);

  const renameFolder = useCallback(async (oldName: string, newName: string) => {
    try {
      const res = await fetch(`/ingest/collections/${encodeURIComponent(oldName)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ new_name: newName }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
    } catch (err) {
      addToast(`Đổi tên thất bại: ${err}`, "error");
      return;
    }
    setKbFilter((f) => (f === oldName ? newName : f));
    setPendingFolders((prev) => prev.map((f) => (f === oldName ? newName : f)));
    setExpandedFolders((prev) => {
      const next = new Set(prev);
      if (next.has(oldName)) { next.delete(oldName); next.add(newName); }
      return next;
    });
    addToast(`Đã đổi tên thành "${newName}"`, "success");
    await fetchCollections();
    await loadKbDocs();
  }, [fetchCollections, loadKbDocs, addToast]);

  const deleteFolder = useCallback(async (name: string) => {
    await fetch(`/ingest/collections/${encodeURIComponent(name)}`, { method: "DELETE" });
    setKbFilter((f) => (f === name ? null : f));
    setPendingFolders((prev) => prev.filter((f) => f !== name));
    setExpandedFolders((prev) => { const next = new Set(prev); next.delete(name); return next; });
    setConfirmingDelete(null);
    await fetchCollections();
    await loadKbDocs();
  }, [fetchCollections, loadKbDocs]);

  // The parent group ("AanJSC_Documents") isn't a real collection, it's just a
  // shared name prefix, so "renaming" it means renaming every child's prefix
  // in one batch (e.g. "AanJSC_Documents/Engineering" -> "NewName/Engineering").
  const renameFolderGroup = useCallback(async (oldPrefix: string, newPrefix: string, childFullNames: string[]) => {
    try {
      await Promise.all(
        childFullNames.map((fullName) => {
          const label = fullName.slice(oldPrefix.length + 1);
          return fetch(`/ingest/collections/${encodeURIComponent(fullName)}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ new_name: `${newPrefix}/${label}` }),
          }).then((res) => { if (!res.ok) throw new Error(`HTTP ${res.status}`); });
        })
      );
      addToast(`Đã đổi tên thành "${newPrefix}"`, "success");
    } catch (err) {
      addToast(`Đổi tên thất bại: ${err}`, "error");
    }
    await fetchCollections();
    await loadKbDocs();
  }, [fetchCollections, loadKbDocs, addToast]);

  // Deletes every child collection under a grouped parent folder (e.g. all of
  // "AanJSC_Documents/Engineering", "AanJSC_Documents/Finance", ...) in one action.
  const deleteFolderGroup = useCallback(async (childNames: string[]) => {
    await Promise.all(childNames.map((n) => fetch(`/ingest/collections/${encodeURIComponent(n)}`, { method: "DELETE" })));
    setKbFilter((f) => (f && childNames.includes(f) ? null : f));
    setPendingFolders((prev) => prev.filter((f) => !childNames.includes(f)));
    setExpandedFolders((prev) => {
      const next = new Set(prev);
      childNames.forEach((n) => next.delete(n));
      return next;
    });
    setConfirmingDelete(null);
    await fetchCollections();
    await loadKbDocs();
  }, [fetchCollections, loadKbDocs]);

  const moveDocument = useCallback(async (docId: string, targetCollection: string) => {
    const res = await fetch(`/ingest/documents/${docId}/collection`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ collection: targetCollection }),
    });
    if (!res.ok) addToast((await res.json().catch(() => null))?.detail || S.moveFailed, "error");
    setMovingDoc(null);
    await fetchCollections();
    await loadKbDocs();
  }, [fetchCollections, loadKbDocs]);

  const folderMap = useMemo(() => {
    const map: Record<string, KBDocument[]> = {};
    for (const doc of kbDocs) {
      const col = doc.collection || "default";
      if (!map[col]) map[col] = [];
      map[col].push(doc);
    }
    for (const col of collections) {
      if (!map[col.name]) map[col.name] = [];
    }
    for (const pf of pendingFolders) {
      if (!map[pf]) map[pf] = [];
    }
    return map;
  }, [kbDocs, collections, pendingFolders]);

  // Collections named "Parent/Child" (e.g. "AanJSC_Documents/Engineering") are
  // grouped under a virtual parent node in the sidebar instead of sitting as flat,
  // unrelated-looking top-level folders next to e.g. "ESL" or "EBooks(PDF)2026".
  const folderGroups = useMemo(() => {
    const flat: [string, KBDocument[]][] = [];
    const groups: Record<string, { fullName: string; label: string; files: KBDocument[] }[]> = {};
    for (const [name, files] of Object.entries(folderMap)) {
      const slashIdx = name.indexOf("/");
      if (slashIdx === -1) {
        flat.push([name, files]);
      } else {
        const parent = name.slice(0, slashIdx);
        const label = name.slice(slashIdx + 1);
        (groups[parent] ??= []).push({ fullName: name, label, files });
      }
    }
    type Entry =
      | { kind: "flat"; name: string; files: KBDocument[] }
      | { kind: "group"; name: string; totalCount: number; children: { fullName: string; label: string; files: KBDocument[] }[] };
    const entries: Entry[] = flat.map(([name, files]) => ({ kind: "flat", name, files }));
    for (const [parent, children] of Object.entries(groups)) {
      children.sort((a, b) => a.label.localeCompare(b.label));
      entries.push({ kind: "group", name: parent, totalCount: children.reduce((sum, c) => sum + c.files.length, 0), children });
    }
    entries.sort((a, b) => (a.name === "default" ? -1 : b.name === "default" ? 1 : a.name.localeCompare(b.name)));
    return entries;
  }, [folderMap]);

  // Renders one folder row + its expanded file list. `folderName` is the real
  // collection name used for all backend calls; `displayName` is what's shown (for
  // grouped children this is just the short label, e.g. "Engineering" instead of
  // "AanJSC_Documents/Engineering").
  const renderFolderRow = (folderName: string, displayName: string, files: KBDocument[], indent = false) => {
    const isExpanded = expandedFolders.has(folderName);
    const isPending = pendingFolders.includes(folderName) && !collections.some(c => c.name === folderName);
    const isKbSelected = kbFilter === folderName;
    return (
      <div key={folderName} className="mb-0.5" style={indent ? { marginLeft: 14 } : undefined}>
        <div
          className="group/folder flex items-center gap-1.5 px-2 py-1.5 rounded-lg"
          style={{ background: isKbSelected ? "rgba(59,130,246,0.1)" : "transparent" }}
         
         
        >
          <button
            onClick={() => setExpandedFolders((prev) => {
              const next = new Set(prev);
              next.has(folderName) ? next.delete(folderName) : next.add(folderName);
              return next;
            })}
            className="flex-shrink-0"
            style={{ color: "#4a9eff" }}
          >
            {isExpanded ? <ChevronDown size={10} /> : <ChevronRight size={10} />}
          </button>
          <FolderOpen size={11} style={{ color: isKbSelected ? "#93c5fd" : "#6b9fd4", flexShrink: 0 }} />
          {renamingFolder === folderName ? (
            <input
              autoFocus
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              onFocus={(e) => e.target.select()}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === "Enter") {
                  const val = renameValue.trim();
                  setRenamingFolder(null);
                  if (val && val !== folderName) renameFolder(folderName, val);
                }
                if (e.key === "Escape") setRenamingFolder(null);
              }}
              onBlur={() => setRenamingFolder(null)}
              className="flex-1 text-[11px] bg-transparent outline-none"
              style={{ border: "0.5px solid rgba(59,130,246,0.4)", borderRadius: 4, padding: "1px 4px", color: "#c7c7cc" }}
              onClick={(e) => e.stopPropagation()}
            />
          ) : (
            <button
              className="flex-1 text-left text-[11px] truncate"
              style={{ color: isKbSelected ? "#93c5fd" : "#c7c7cc" }}
              onClick={() => setKbFilter(kbFilter === folderName ? null : folderName)}
            >
              {displayName}
              {isPending && <span style={{ color: "var(--muted-foreground)", fontSize: 9 }}> ·{S.newFolderBadge}</span>}
            </button>
          )}
          <span className="text-[9px] flex-shrink-0" style={{ color: "var(--muted-foreground)" }}>{files.length}</span>
          {confirmingDelete === folderName ? (
            <div className="flex items-center gap-1 flex-shrink-0">
              <span className="text-[9px]" style={{ color: "#f87171" }}>{S.deleteFolderConfirm}</span>
              <button
                onClick={(e) => { e.stopPropagation(); setConfirmingDelete(null); requestKbDelete(() => deleteFolder(folderName)); }}
                className="px-1.5 py-0.5 rounded text-[9px] font-medium"
                style={{ background: "rgba(239,68,68,0.15)", color: "#f87171", border: "1px solid rgba(239,68,68,0.3)" }}
              >
                {S.yes}
              </button>
              <button
                onClick={(e) => { e.stopPropagation(); setConfirmingDelete(null); }}
                className="px-1.5 py-0.5 rounded text-[9px]"
                style={{ color: "#86868B", border: "1px solid rgba(255,255,255,0.1)" }}
              >
                {S.no}
              </button>
            </div>
          ) : (
            <div className="opacity-0 group-hover/folder:opacity-100 flex gap-0.5 flex-shrink-0">
              {canRenameFolders ? (
                <button
                  onClick={(e) => { e.stopPropagation(); setRenamingFolder(folderName); setRenameValue(folderName); }}
                  className="p-0.5 rounded"
                  style={{ color: "#86868B" }}
                  title={S.renameFolder} aria-label={S.renameFolder}
                 
                 
                >
                  <Pencil size={9} />
                </button>
              ) : (
                <button
                  onClick={(e) => { e.stopPropagation(); setRenameRequestTarget({ name: folderName, displayName }); setRenameRequestNewName(displayName); }}
                  className="p-0.5 rounded"
                  style={{ color: "#86868B" }}
                  title={S.requestRename} aria-label={S.requestRename}
                 
                 
                >
                  <Send size={9} />
                </button>
              )}
              {canActOnCollection(folderName) ? (
                <button
                  onClick={(e) => { e.stopPropagation(); setConfirmingDelete(folderName); }}
                  className="p-0.5 rounded"
                  style={{ color: "#86868B" }}
                  title={S.deleteFolder} aria-label={S.deleteFolder}
                 
                 
                >
                  <Trash2 size={9} />
                </button>
              ) : (
                <button
                  onClick={(e) => { e.stopPropagation(); submitDeleteRequest(folderName, null, null); }}
                  className="p-0.5 rounded"
                  style={{ color: "#86868B" }}
                  title={S.requestDeleteFolder} aria-label={S.requestDeleteFolder}
                 
                 
                >
                  <Trash2 size={9} />
                </button>
              )}
            </div>
          )}
        </div>

        {isExpanded && (
          <div>
            {files.map((doc) => {
              const name = doc.source.split(/[\\/]/).pop() || doc.document_id.slice(0, 12);
              return (
                <div
                  key={doc.document_id}
                  className="group/file flex items-center gap-1.5 pl-6 pr-2 py-1 rounded-lg"
                 
                 
                >
                  {fileIcon(name)}
                  <span className="flex-1 truncate text-[10px]" style={{ color: "var(--muted-foreground)" }} title={name}>{name}</span>
                  {movingDoc === doc.document_id ? (
                    <select
                      autoFocus
                      onChange={(e) => { if (e.target.value) moveDocument(doc.document_id, e.target.value); }}
                      onBlur={() => setMovingDoc(null)}
                      className="text-[10px] rounded"
                      style={{ background: "#1c1c1e", border: "1px solid rgba(59,130,246,0.4)", color: "#c7c7cc", padding: "1px 3px", maxWidth: 80, outline: "none" }}
                    >
                      <option value="">{S.moveToPlaceholder}</option>
                      {Object.keys(folderMap).filter((f) => f !== folderName).map((f) => (
                        <option key={f} value={f}>{f}</option>
                      ))}
                    </select>
                  ) : (
                    <div className="opacity-0 group-hover/file:opacity-100 flex gap-0.5 flex-shrink-0">
                      <button
                        onClick={() => setMovingDoc(doc.document_id)}
                        className="p-0.5 rounded"
                        style={{ color: "#86868B" }}
                        title={S.moveToFolder} aria-label={S.moveToFolder}
                      >
                        <ArrowRight size={9} />
                      </button>
                      {canActOnCollection(folderName) ? (
                        <button
                          onClick={() => requestKbDelete(() => deleteKbDoc(doc.document_id, name))}
                          className="p-0.5 rounded"
                          style={{ color: "#86868B" }}
                          title={S.deleteFile} aria-label={S.deleteFile}
                         
                         
                        >
                          <Trash2 size={9} />
                        </button>
                      ) : (
                        <button
                          onClick={() => submitDeleteRequest(folderName, doc.document_id, name)}
                          className="p-0.5 rounded"
                          style={{ color: "#86868B" }}
                          title={S.requestDeleteFile} aria-label={S.requestDeleteFile}
                         
                         
                        >
                          <Send size={9} />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
            {files.length === 0 && (
              <p className="pl-6 py-1 text-[10px]" style={{ color: "var(--muted-foreground)" }}>{S.emptyFolder}</p>
            )}
          </div>
        )}
      </div>
    );
  };

  // Row for a single collection inside the Knowledge Base browser modal (not the
  // sidebar). `matchCount` is pre-computed by the caller since it depends on the
  // current search text, which differs between a flat folder and a grouped child.
  const renderKbBrowserFolderRow = (name: string, displayName: string, docs: KBDocument[], matchCount: number, indent = false) => (
    <div key={name} className="group/kbf flex items-center gap-2 px-3 py-2.5 rounded-lg hover:bg-white/5" style={indent ? { marginLeft: 20 } : undefined}>
      {currentUser?.role === "admin" && (
        <input
          type="checkbox"
          checked={selectedKbFolders.has(name)}
          onChange={(e) => {
            e.stopPropagation();
            setSelectedKbFolders((prev) => {
              const next = new Set(prev);
              next.has(name) ? next.delete(name) : next.add(name);
              return next;
            });
          }}
          onClick={(e) => e.stopPropagation()}
          className="shrink-0"
          style={{ accentColor: "#3B82F6" }}
        />
      )}
      <FolderOpen size={14} style={{ color: "#fbbf24", flexShrink: 0 }} />
      {renamingFolder === name ? (
        <input
          autoFocus
          value={renameValue}
          onChange={(e) => setRenameValue(e.target.value)}
          onFocus={(e) => e.target.select()}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Enter") { const v = renameValue.trim(); setRenamingFolder(null); if (v && v !== name) renameFolder(name, v); }
            if (e.key === "Escape") setRenamingFolder(null);
          }}
          onBlur={() => setRenamingFolder(null)}
          onClick={(e) => e.stopPropagation()}
          className="flex-1 text-[12px] bg-transparent outline-none"
          style={{ border: "0.5px solid rgba(59,130,246,0.4)", borderRadius: 4, padding: "1px 4px", color: "#f5f5f7" }}
        />
      ) : (
        <button
          className="flex-1 text-left text-[12px] font-medium truncate"
          style={{ color: "#f5f5f7" }}
          onClick={() => setKbBrowserFolder(name)}
        >
          {displayName}
        </button>
      )}
      <span className="text-[10px] shrink-0" style={{ color: "#86868B" }}>{S.filesCount(matchCount)}</span>
      {confirmingDelete === name ? (
        <div className="flex items-center gap-1 shrink-0">
          <span className="text-[10px]" style={{ color: "#f87171" }}>{S.deleteFolderConfirm}</span>
          <button onClick={(e) => { e.stopPropagation(); setConfirmingDelete(null); requestKbDelete(() => deleteFolder(name)); }} className="px-1.5 py-0.5 rounded text-[10px] font-medium" style={{ background: "rgba(239,68,68,0.15)", color: "#f87171", border: "1px solid rgba(239,68,68,0.3)" }}>{S.yes}</button>
          <button onClick={(e) => { e.stopPropagation(); setConfirmingDelete(null); }} className="px-1.5 py-0.5 rounded text-[10px]" style={{ color: "#86868B", border: "1px solid rgba(255,255,255,0.1)" }}>✕</button>
        </div>
      ) : (
        <div className="flex items-center gap-0.5 shrink-0 opacity-0 group-hover/kbf:opacity-100 transition-opacity">
          {canRenameFolders ? (
            <button onClick={(e) => { e.stopPropagation(); setRenamingFolder(name); setRenameValue(name); }} className="p-1 rounded hover:bg-white/10" title={S.renameFolder} aria-label={S.renameFolder}>
              <Pencil size={11} style={{ color: "#86868B" }} />
            </button>
          ) : (
            <button onClick={(e) => { e.stopPropagation(); setRenameRequestTarget({ name, displayName }); setRenameRequestNewName(displayName); }} className="p-1 rounded hover:bg-white/10" title={S.requestRename} aria-label={S.requestRename}>
              <Send size={11} style={{ color: "#86868B" }} />
            </button>
          )}
          {canActOnCollection(name) ? (
            <button onClick={(e) => { e.stopPropagation(); setConfirmingDelete(name); }} className="p-1 rounded hover:bg-white/10" title={S.deleteFolder} aria-label={S.deleteFolder}>
              <Trash2 size={11} style={{ color: "#86868B" }} />
            </button>
          ) : (
            <button onClick={(e) => { e.stopPropagation(); submitDeleteRequest(name, null, null); }} className="p-1 rounded hover:bg-white/10" title={S.requestDeleteFolder} aria-label={S.requestDeleteFolder}>
              <Trash2 size={11} style={{ color: "#86868B" }} />
            </button>
          )}
        </div>
      )}
    </div>
  );

  useEffect(() => { activeChatIdRef.current = activeChatId; }, [activeChatId]);
  useEffect(() => { chatsRef.current = chats; }, [chats]);

  useEffect(() => {
    if (modelMenuOpen) {
      const currentProvider = getProviderOfModel(activeModel);
      setModelMenuView(currentProvider);
      setEditingProviderKey(null);
    }
  }, [modelMenuOpen, activeModel]);

  useEffect(() => {
    if (userScrolledRef.current) return;
    messagesEndRef.current?.scrollIntoView({ behavior: isStreaming ? "auto" : "smooth" });
  }, [messages, isProcessing, isStreaming]);

  useEffect(() => {
    if (!modelMenuOpen) return;
    const close = (e: MouseEvent) => {
      if (modelMenuRef.current?.contains(e.target as Node)) return;
      setModelMenuOpen(false);
      setModelSettingsOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [modelMenuOpen]);

  useEffect(() => {
    if (!exportMenuOpen) return;
    const close = (e: MouseEvent) => {
      if (exportMenuRef.current?.contains(e.target as Node)) return;
      setExportMenuOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [exportMenuOpen]);

  useEffect(() => {
    if (!templateMenuOpen) return;
    const close = (e: MouseEvent) => {
      if (templateMenuRef.current?.contains(e.target as Node)) return;
      setTemplateMenuOpen(false);
      setAddingTemplate(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [templateMenuOpen]);

  useEffect(() => { if (!templateMenuOpen) setTemplateSearch(""); }, [templateMenuOpen]);

  const applyTemplate = (t: PromptTemplate, send = false) => {
    const placeholder = t.prompt.match(/\[[^\]]+\]/);
    let combined: string;
    let selectRange: [number, number] | null = null;
    if (placeholder && input.trim()) {
      // A blank already exists in the template, drop what the user typed
      // into it so the result reads as one sentence instead of two glued
      // together ("Tóm tắt tài liệu: " + "báo cáo Q4" looked clumsier than
      // "Tóm tắt báo cáo Q4 thành...").
      combined = t.prompt.replace(placeholder[0], input.trim());
    } else if (placeholder) {
      combined = t.prompt;
      selectRange = [placeholder.index!, placeholder.index! + placeholder[0].length];
    } else {
      // Legacy/custom templates without a "[...]" blank: old prefix+append behavior.
      combined = input.trim() ? `${t.prompt}${input}` : t.prompt;
    }
    setTemplateMenuOpen(false);
    // Sending a template with its blank still unfilled (empty input, no
    // placeholder to substitute) produces a vague request with no specific
    // document/topic, sending the RAG search off in random directions instead
    // of failing loudly. Only allow one-click send when there's actual content.
    if (send && input.trim()) {
      setInput("");
      sendMessage(combined);
      return;
    }
    setInput(combined);
    setTimeout(() => {
      textareaRef.current?.focus();
      autoResize();
      if (selectRange) textareaRef.current?.setSelectionRange(selectRange[0], selectRange[1]);
    }, 0);
  };

  const addTemplate = () => {
    const name = newTemplateName.trim();
    const prompt = newTemplatePrompt.trim();
    if (!name || !prompt) return;
    const updated = editingTemplateId
      ? promptTemplates.map((t) => (t.id === editingTemplateId ? { ...t, name, prompt } : t))
      : [...promptTemplates, { id: Date.now().toString(36), name, prompt }];
    setPromptTemplates(updated);
    savePromptTemplates(updated);
    setNewTemplateName("");
    setNewTemplatePrompt("");
    setAddingTemplate(false);
    setEditingTemplateId(null);
  };

  const startEditTemplate = (t: PromptTemplate) => {
    setEditingTemplateId(t.id);
    setNewTemplateName(t.name);
    setNewTemplatePrompt(t.prompt);
    setAddingTemplate(true);
  };

  const deleteTemplate = (id: string) => {
    const updated = promptTemplates.filter((t) => t.id !== id);
    setPromptTemplates(updated);
    savePromptTemplates(updated);
  };

  const togglePinTemplate = (id: string) => {
    const updated = promptTemplates.map((t) => (t.id === id ? { ...t, pinned: !t.pinned } : t));
    setPromptTemplates(updated);
    savePromptTemplates(updated);
  };

  // Pinned templates float to the top (stable order within each group); a search
  // box only shows up once the list is long enough that scanning it gets tedious.
  const visibleTemplates = useMemo(() => {
    // Only apply the filter when the search box is actually shown (list > 6) , 
    // otherwise deleting templates down to a short list while a search term was
    // still active hides the (now invisible) search box but leaves its stale
    // filter in effect, stranding the user at an unclearable "no results" state.
    const q = promptTemplates.length > 6 ? templateSearch.trim().toLowerCase() : "";
    const filtered = q
      ? promptTemplates.filter((t) => t.name.toLowerCase().includes(q) || t.prompt.toLowerCase().includes(q))
      : promptTemplates;
    return [...filtered].sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0));
  }, [promptTemplates, templateSearch]);

  useEffect(() => { if (!profileOpen) setLangMenuOpen(false); }, [profileOpen]);
  useEffect(() => {
    if (!profileOpen) return;
    const close = (e: MouseEvent) => {
      if (profileRef.current?.contains(e.target as Node)) return;
      setProfileOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [profileOpen]);

  useEffect(() => {
    fetchCollections();
    fetchSuggestions({ type: "all" }, uiLang);
    loadKbDocs();
    loadRenameRequests();
    fetch("/chat/models")
      .then((r) => r.ok ? r.json() : { models: [] })
      .then((data) => setOllamaModels(data.models ?? []))
      .catch(() => {});
  }, []);

  // Fetches the file through the app's own authenticated fetch (window.fetch is
  // globally patched to attach the Bearer token) instead of pointing an
  // <iframe>/<img> straight at the API URL, a raw resource load can't carry a
  // custom Authorization header, which previously rendered as a raw
  // "Missing or invalid Authorization header" JSON error inside the viewer.
  const kbViewerObjectUrlRef = useRef<string | null>(null);
  useEffect(() => {
    if (kbViewerObjectUrlRef.current) {
      URL.revokeObjectURL(kbViewerObjectUrlRef.current);
      kbViewerObjectUrlRef.current = null;
    }
    if (!kbViewerDoc) { setKbViewerContent(null); return; }
    let cancelled = false;
    setKbViewerContent({ kind: "loading" });
    const filename = kbViewerDoc.source.split("/").pop()?.split("\\").pop() || kbViewerDoc.source;
    const ext = filename.split(".").pop()?.toLowerCase() || "";
    const fileUrl = `/ingest/documents/${kbViewerDoc.document_id}/file`;

    (async () => {
      try {
        const res = await fetch(fileUrl);
        if (!res.ok) { if (!cancelled) setKbViewerContent({ kind: "error" }); return; }
        const blob = await res.blob();
        if (cancelled) return;

        if (ext === "pdf" || ["png", "jpg", "jpeg", "gif", "webp"].includes(ext)) {
          const url = URL.createObjectURL(blob);
          kbViewerObjectUrlRef.current = url;
          setKbViewerContent({ kind: ext === "pdf" ? "pdf" : "image", url });
        } else if (ext === "docx") {
          // Lazy-loaded, most users never open a docx preview in a session,
          // so this ~150KB parser shouldn't bloat the initial page bundle.
          const mammoth = await import("mammoth");
          const buf = await blob.arrayBuffer();
          const { value: html } = await mammoth.convertToHtml({ arrayBuffer: buf });
          if (!cancelled) setKbViewerContent({ kind: "html", html });
        } else if (ext === "xlsx" || ext === "xls") {
          const XLSX = await import("xlsx");
          const buf = await blob.arrayBuffer();
          const wb = XLSX.read(buf, { type: "array" });
          const html = wb.SheetNames.map((name) => {
            const sheet = wb.Sheets[name];
            return `<h3>${name}</h3>` + XLSX.utils.sheet_to_html(sheet);
          }).join("<hr/>");
          if (!cancelled) setKbViewerContent({ kind: "html", html });
        } else if (["csv", "txt", "md", "json"].includes(ext)) {
          const text = await blob.text();
          if (!cancelled) setKbViewerContent({ kind: "text", text });
        } else {
          if (!cancelled) setKbViewerContent({ kind: "error" });
        }
      } catch {
        if (!cancelled) setKbViewerContent({ kind: "error" });
      }
    })();

    return () => { cancelled = true; };
  }, [kbViewerDoc]);

  useEffect(() => {
    const m = input.match(/https?:\/\/[^\s]+/);
    if (m) {
      try {
        const domain = new URL(m[0]).hostname;
        setBrowsePreview({ url: m[0], domain });
      } catch {
        setBrowsePreview(null);
      }
    } else {
      setBrowsePreview(null);
    }
  }, [input]);

  useEffect(() => {
    if (modelMenuView !== "openrouter") return;
    setOrLoading(true);
    fetch("https://openrouter.ai/api/v1/models")
      .then((r) => r.json())
      .then((data) => {
        const free = (data.data || [])
          .filter((m: any) => m.id.endsWith(":free"))
          .sort((a: any, b: any) => (b.context_length || 0) - (a.context_length || 0))
          .slice(0, 10)
          .map((m: any) => ({
            id: m.id,
            label: (m.name || m.id.split("/")[1] || m.id).replace(/:free$/i, ""),
            note: "Free",
          }));
        if (free.length > 0) setOrModels(free);
      })
      .catch(() => {})
      .finally(() => setOrLoading(false));
  }, [modelMenuView]);

  const serverSyncReadyRef = useRef(false);

  useEffect(() => {
    fetch("/chat/sessions")
      .then((r) => r.json())
      .then((serverChats: Chat[]) => {
        // The server response is authoritative once it arrives, including an
        // empty array, which is the normal, expected state for a brand-new
        // account. Only bailing out on a genuinely malformed response (not an
        // empty one) previously left a previous account's cached chats on
        // screen for any user with zero real sessions of their own.
        if (Array.isArray(serverChats)) {
          const cleaned = stripChatImagesForStorage(serverChats);
          setChats(cleaned);
          saveChatsToStorage(cleaned, currentUser?.id);
        }
      })
      .catch(() => {})
      .finally(() => { serverSyncReadyRef.current = true; setChatsSynced(true); });
  }, []);

  useEffect(() => {
    if (!serverSyncReadyRef.current) return;
    const t = setTimeout(() => {
      fetch("/chat/sessions", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(stripChatImagesForStorage(chats)),
      }).catch(() => {});
    }, 1500);
    return () => clearTimeout(t);
  }, [chats]);

  const autoResize = () => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, 160) + "px";
  };

  const persistChat = useCallback((chatId: string, updatedMessages: Message[]) => {
    setChats((prev) => {
      const updated = prev.map((c) => c.id === chatId ? { ...c, messages: updatedMessages } : c);
      saveChatsToStorage(updated, currentUser?.id);
      return updated;
    });
  }, []);

  const attachChatImages = async (files: File[]) => {
    if (!files.length) return;
    setImageError("");
    const room = Math.max(0, 4 - pendingImagesRef.current.length);
    if (files.length > room) setImageError(S.imageTooMany);
    const accepted = files.slice(0, room);
    const next: ChatImageDraft[] = [];
    for (const file of accepted) {
      try {
        next.push(await readFileAsChatImage(file));
      } catch (err: unknown) {
        const code = err && typeof err === "object" && "code" in err ? String((err as { code: string }).code) : "image_invalid";
        setImageError(imageErrorText(code, IMAGE_ERROR_LABELS(S), S.imageInvalid));
      }
    }
    if (!next.length) return;
    rememberImagePreviews(next);
    setPendingImages((prev) => [...prev, ...next].slice(0, 4));
  };

  useEffect(() => {
    if (!pendingImages.length) {
      setVisionWarning("");
      setVisionCapability(null);
      return;
    }
    let cancelled = false;
    const model = encodeURIComponent(migrateModel(activeModel));
    fetch(`/chat/vision-capability?model=${model}`)
      .then(async (res) => {
        if (!res.ok) throw new Error("capability");
        return res.json();
      })
      .then((data: VisionCapability) => {
        if (cancelled) return;
        setVisionCapability(data);
        setVisionWarning(data.can_see_images ? "" : S.imageModelCannotSee);
      })
      .catch(() => {
        if (cancelled) return;
        setVisionCapability(null);
        setVisionWarning(S.imageCapabilityUnknown);
      });
    return () => { cancelled = true; };
  }, [pendingImages.length, activeModel, S.imageModelCannotSee, S.imageCapabilityUnknown]);

  const sendMessage = async (text?: string, modelOverride?: string, forceWeb?: boolean, baseMessages?: Message[], imagesOverride?: ChatImageDraft[]) => {
    const fromComposer = text === undefined && imagesOverride === undefined;
    const imagesForTurn = imagesOverride ?? (fromComposer ? pendingImagesRef.current : []);
    const content = (text ?? input).trim();
    // sendLockRef closes the gap between this check and setIsProcessing(true)
    // actually committing, without it, a fast double Enter (or key-repeat while
    // holding Enter) can both read isProcessing as still false and fire two
    // concurrent requests for the same question.
    if ((!content && imagesForTurn.length === 0) || isProcessing || sendLockRef.current) return;
    if (imagesForTurn.length > 0) {
      let capability = visionCapability;
      if (!capability || capability.model !== migrateModel(modelOverride ?? activeModel)) {
        try {
          const capRes = await fetch(`/chat/vision-capability?model=${encodeURIComponent(migrateModel(modelOverride ?? activeModel))}`);
          if (capRes.ok) capability = await capRes.json();
        } catch {
          capability = null;
        }
      }
      if (visionBlocksSend(capability, imagesForTurn.length)) {
        setVisionWarning(S.imageModelCannotSee);
        return;
      }
    }
    sendLockRef.current = true;
    const modelForRequest = modelOverride ?? activeModel;
    // A turn with images and nothing typed. Retrying such a turn sends its stored placeholder.
    const imageOnly = imagesForTurn.length > 0 && (!content || Object.values(UI_STRINGS).some((s) => s.imageAttached === content));

    flushSync(() => {
      setInput("");
      if (fromComposer) setPendingImages([]);
    });
    if (textareaRef.current) textareaRef.current.style.height = "auto";

    const base = baseMessages ?? messages;
    rememberImagePreviews(imagesForTurn);
    const userMsg: Message = {
      id: Date.now().toString(),
      role: "user",
      content: content || S.imageAttached,
      images: persistImageMarkers(imagesForTurn),
    };
    const nextMessages = [...base, userMsg];
    setMessages(nextMessages);
    userScrolledRef.current = false;
    setShowScrollBtn(false);

    // If URL detected, fetch page content and inject as context
    let questionToSend = content;
    const urlMatch = content.match(/https?:\/\/[^\s]+/);
    if (urlMatch) {
      const url = urlMatch[0];
      setIsBrowsing(true);
      try {
        const browseRes = await fetch("/chat/browse", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ url }),
        });
        if (browseRes.ok) {
          const data = await browseRes.json();
          if (data.text) {
            questionToSend = `[Nội dung trang ${url}:\n${data.text}]\n\n${content}`;
          } else {
            questionToSend = `[Không thể đọc được nội dung trang ${url} (trang không có văn bản trích xuất được). Hãy báo cho người dùng biết trang này không đọc được, đừng tìm kiếm trong tài liệu nội bộ để thay thế.]\n\n${content}`;
          }
        } else {
          // Common cause: the target site's bot-detection blocks the fetch (e.g.
          // Wikipedia 403s automated clients even with a browser User-Agent).
          // Falling through to send the raw pasted URL as a bare question used to
          // make Ciel search the knowledge base for "a document about this URL"
          // instead of reporting the real problem, tell it what actually happened.
          const errData = await browseRes.json().catch(() => ({} as { detail?: string }));
          const reason = errData.detail || "trang từ chối truy cập, có thể do trang chặn truy cập tự động";
          questionToSend = `[Không thể tải trang ${url}: ${reason}. Hãy báo cho người dùng biết lý do cụ thể này, đừng tìm kiếm trong tài liệu nội bộ để thay thế.]\n\n${content}`;
        }
      } catch {
        questionToSend = `[Không thể tải trang ${url} do lỗi kết nối. Hãy báo cho người dùng biết trang này không tải được, đừng tìm kiếm trong tài liệu nội bộ để thay thế.]\n\n${content}`;
      }
      setIsBrowsing(false);
      setBrowsePreview(null);
    }

    // Web search mode, call DuckDuckGo and inject results as context
    isWebSearchActiveRef.current = false;
    webSearchResultsRef.current = [];
    const hasWebIntent = /tìm trên web|trên web|duyệt web|tìm web|tìm trên mạng|trên mạng|tìm kiếm trên|search (the )?web|search online|look (it )?up online|find online|google (it|this)|搜索网络|网上搜|上网搜|搜一下|ウェブで|ネットで調べ|検索して/i.test(content);
    if (hasWebIntent || forceWeb) setWebSearchMode(true);
    if ((webSearchMode || hasWebIntent || forceWeb) && !urlMatch) {
      isWebSearchActiveRef.current = true;
      setIsProcessing(true);
      setProcessingStep("web-search");
      const shortQ = content.split(/[\n.。]/)[0].trim().slice(0, 50);
      setProcessingLabel(getContextualLabel("web-search", shortQ || content));
      setIsWebSearching(true);
      try {
        const buildSearchQuery = (text: string): string => {
          // Cut off at meta-instruction keywords that follow the real search intent
          const cutoffMatch = text.match(/\b(kẻ bảng|lịch trình chi tiết|vag gửi|vag|gửi cho|tìm trên web mà|xuất phát từ)\b/i);
          let q = cutoffMatch ? text.slice(0, cutoffMatch.index) : text;
          // Strip remaining meta-instruction phrases
          q = q
            .replace(/\btìm trên web\b/gi, "")
            .replace(/\bduyệt web\b/gi, "")
            .replace(/\btrên web\b/gi, "")
            .replace(/\bweb\b/gi, "")
            .replace(/\s{2,}/g, " ")
            .trim();
          // Prefer first line/sentence, fall back to full cleaned text
          const firstLine = q.split(/[\n.。]/)[0].trim();
          return (firstLine || q).slice(0, 80);
        };
        const searchQuery = buildSearchQuery(content);
        const searchRes = await fetch("/chat/web-search", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ query: searchQuery }),
        });
        if (searchRes.ok) {
          const data = await searchRes.json();
          if (data.results && data.results.length > 0) {
            const results = data.results as { title: string; body: string; href: string }[];
            // Store as WebSource for display
            webSearchResultsRef.current = results.slice(0, 5).map((r) => {
              let domain = r.href;
              try { domain = new URL(r.href).hostname.replace(/^www\./, ""); } catch {}
              return { title: r.title, href: r.href, domain, snippet: r.body };
            });
            // Show domains in step indicator
            setReadingSources(webSearchResultsRef.current.map((s) => s.domain));
            const snippets = results
              .map((r, i) => `${i + 1}. ${r.title}\n${r.body}\nURL: ${r.href}`)
              .join("\n\n");
            const fullContents = (data.full_contents as { url: string; content: string }[] | undefined) || [];
            const fullSection = fullContents.length > 0
              ? "\n\n" + fullContents.map((f) => `Nội dung đầy đủ từ ${f.url}:\n${f.content}`).join("\n\n")
              : "";
            questionToSend = `[Kết quả tìm web cho "${content}":\n${snippets}${fullSection}]\n\n${content}`;
          }
        }
      } catch {
        // search failed, send without web context
      }
      setIsWebSearching(false);
    }

    setIsProcessing(true);
    setProcessingStep("embedding");
    setReadingSources([]);

    let chatId = activeChatId;
    if (!chatId) {
      chatId = Date.now().toString();
      const titleSource = content || S.imageAttached;
      const fallbackTitle = titleSource.length > 48 ? titleSource.slice(0, 48) + "…" : titleSource;
      const newChatEntry: Chat = { id: chatId, title: fallbackTitle, createdAt: Date.now(), messages: nextMessages };
      setChats((prev) => { const u = [newChatEntry, ...prev]; saveChatsToStorage(u, currentUser?.id); return u; });
      setActiveChatId(chatId);
      activeChatIdRef.current = chatId;

      // AI-generated title is the default; only keep the raw-question fallback
      // (already showing above) if the call errors out or times out.
      const titleChatId = chatId;
      if (content) fetch("/chat/title", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: content, lang: uiLang }),
      })
        .then((r) => (r.ok ? r.json() : Promise.reject()))
        .then((data: { title?: string }) => {
          if (!data.title) return;
          setChats((prev) => {
            const u = prev.map((c) => (c.id === titleChatId && c.title === fallbackTitle ? { ...c, title: data.title! } : c));
            saveChatsToStorage(u, currentUser?.id);
            return u;
          });
        })
        .catch(() => {});
    } else {
      persistChat(chatId, nextMessages);
    }

    streamingChatIdRef.current = chatId;
    const aiId = (Date.now() + 1).toString();
    let finalSources: Source[] = [];
    let finalConfidence: number | null = null;

    // Update messages for the streaming chat, if user has navigated away, update chats store directly
    const updateStreamMsg = (updater: (prev: Message[]) => Message[]) => {
      const cid = streamingChatIdRef.current;
      if (!cid) return;
      setChats((prevChats) => {
        const chat = prevChats.find((c) => c.id === cid);
        if (!chat) return prevChats;
        const newMsgs = updater(chat.messages);
        const updated = prevChats.map((c) => c.id === cid ? { ...c, messages: newMsgs } : c);
        saveChatsToStorage(updated, currentUser?.id);
        return updated;
      });
      if (activeChatIdRef.current === cid) {
        setMessages(updater);
      }
    };

    try {
      const controller = new AbortController();
      abortControllerRef.current = controller;
      const res = await fetch("/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          question: imageOnly ? S.imageOnlyQuestion : questionToSend,
          collections: chatScope.type === "selected" ? chatScope.collections : null,
          hybrid: hybridMode,
          model: migrateModel(modelForRequest),
          history: base.slice(-6).map((m) => ({ role: m.role, content: m.content })),
          chat_notes: (() => { const n = chats.find((c) => c.id === activeChatId)?.notes; return Array.isArray(n) ? n.join("\n") : (n as unknown as string) || ""; })(),
          api_key: getActiveApiKey(migrateModel(modelForRequest)),
          effort: effortMode,
          ...(imagesForTurn.length ? { images: payloadImages(imagesForTurn), image_only: imageOnly } : {}),
        }),
      });
      if (!res.ok) {
        let detail: unknown;
        try { detail = (await res.json())?.detail; } catch { detail = undefined; }
        const parsed = parseChatErrorDetail(detail);
        const message = parsed.code
          ? imageErrorText(parsed.code, IMAGE_ERROR_LABELS(S), S.imageSendFailed)
          : `HTTP ${res.status}`;
        const err = new Error(message) as Error & { imageError?: boolean; rateLimited?: boolean };
        err.imageError = !!parsed.code;
        err.rateLimited = res.status === 429;
        throw err;
      }

      const reader = res.body!.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      const mapSrc = (s: { id: string | number; content: string; section?: string; similarity?: number; filename: string; document_id?: string; sensitivity?: Source["sensitivity"]; page?: number | null }, i: number): Source => ({
        id: `src-${Date.now()}-${i}`,
        number: Number(s.id) || i + 1,
        title: s.section ?? s.filename ?? `Source ${i + 1}`,
        type: (s.filename?.endsWith(".pdf") ? "pdf" : "doc") as Source["type"],
        excerpt: s.content,
        date: new Date().toISOString().slice(0, 10),
        confidence: Math.round((s.similarity ?? 0) * 100),
        documentId: s.document_id,
        filename: s.filename,
        sensitivity: s.sensitivity,
        page: s.page ?? undefined,
      });

      const handleLine = (line: string) => {
        const trimmed = line.trim();
        if (!trimmed.startsWith("data: ")) return;
        let ev: Record<string, unknown>;
        try { ev = JSON.parse(trimmed.slice(6)); } catch { return; }
        if (ev.type === "memory_saved") {
          const pid = Date.now().toString(36) + Math.random().toString(36).slice(2);
          setMemParticles((p) => [...p, pid]);
          setTimeout(() => setMemParticles((p) => p.filter((x) => x !== pid)), 1600);
          setTimeout(() => refreshMemories(), 200);
        } else if (ev.type === "step") {
          const s = ev.step as string;
          setProcessingStep(s);
          setProcessingLabel(getContextualLabel(s, content || S.imageOnlyQuestion));
        } else if (ev.type === "sources") {
          const srcs = ev.sources as Array<{ id: string; content: string; section?: string; similarity: number; filename: string }>;
          setReadingSources(srcs.map((s) => s.filename));
          finalSources = srcs.map(mapSrc);
        } else if (ev.type === "token") {
          const token = ev.token as string;
          setIsProcessing(false);
          setIsStreaming(true);
          updateStreamMsg((prev) => {
            const existing = prev.find((m) => m.id === aiId);
            const newContent = (existing?.content ?? "") + token;
            if (existing) return prev.map((m) => m.id === aiId ? { ...m, content: newContent, isStreaming: true } : m);
            return [...prev, { id: aiId, role: "assistant" as const, content: newContent, isStreaming: true }];
          });
        } else if (ev.type === "done") {
          if (ev.confidence !== undefined) {
            finalConfidence = ev.confidence as number | null;
          }
          // The finished answer, with its [N] marks checked against the documents, or a
          // message that was never streamed (nothing found, no such file).
          if (typeof ev.answer === "string" && ev.answer) {
            const checked = ev.answer;
            updateStreamMsg((prev) => prev.some((m) => m.id === aiId)
              ? prev.map((m) => m.id === aiId ? { ...m, content: checked } : m)
              : [...prev, { id: aiId, role: "assistant" as const, content: checked, isStreaming: true }]);
          }
          if (Array.isArray(ev.sources)) {
            finalSources = (ev.sources as Array<{ id: string; content: string; section?: string; similarity: number; filename: string }>).map(mapSrc);
          }
        }
      };

      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";
          lines.forEach(handleLine);
        }
        if (buffer.trim()) handleLine(buffer);
      } finally {
        reader.releaseLock();
      }

      // Finalize: mark streaming done, attach sources + web sources, fallback if empty
      const capturedWebSources = isWebSearchActiveRef.current && webSearchResultsRef.current.length > 0
        ? webSearchResultsRef.current
        : undefined;
      isWebSearchActiveRef.current = false;
      let finalContent = "";
      updateStreamMsg((prev) => {
        const existing = prev.find((m) => m.id === aiId);
        const content = existing?.content?.trim() ? tryConvertListToTable(existing.content, S.tableColItem, S.tableColContent) : S.noAnswerReturned;
        finalContent = content;
        // Only worth suggesting web search when we didn't already use it this turn.
        // Two independent signals, since neither alone covers every case: a low
        // confidence score catches weak/scattered retrieval, but a well-ranked chunk
        // that's simply off-topic for this specific question still yields a
        // confident-looking score even though the model ends up saying it doesn't
        // know, so also check whether the answer itself admits that in its own words.
        const _noInfoPattern = /không (có|tìm thấy) (tài liệu|thông tin)|chưa có (tài liệu|thông tin)|không đề cập|no relevant information|no (internal )?document|don'?t have (information|data)|not (mentioned|available|found) in the document/i;
        const suggestWebSearch = !capturedWebSources && imagesForTurn.length === 0 && ((finalConfidence !== null && finalConfidence < 0.55) || _noInfoPattern.test(content));
        const finalMsg: Message = { id: aiId, role: "assistant", content, sources: capturedWebSources ? [] : finalSources, webSources: capturedWebSources, confidence: finalConfidence, isStreaming: false, suggestWebSearch, model: migrateModel(modelForRequest) };
        return existing
          ? prev.map((m) => m.id === aiId ? finalMsg : m)
          : [...prev, finalMsg];
      });
      // Fire-and-forget: fetch follow-up suggestions, attach to message when ready
      (async () => {
        try {
          const r = await fetch("/chat/follow-ups", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              question: content,
              answer: finalContent.slice(0, 800),
              source_filenames: finalSources.slice(0, 3).map((s) => s.filename || s.title),
              model: migrateModel(modelForRequest),
              api_key: getActiveApiKey(migrateModel(modelForRequest)),
            }),
          });
          if (!r.ok) return;
          const data = await r.json();
          const sugg: string[] = Array.isArray(data?.suggestions) ? data.suggestions : [];
          if (!sugg.length) return;
          updateStreamMsg((prev) =>
            prev.map((m) => (m.id === aiId ? { ...m, followUps: sugg } : m))
          );
        } catch {}
      })();
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === "AbortError") {
        updateStreamMsg((prev) => {
          const existing = prev.find((m) => m.id === aiId);
          const stoppedNote = `\n\n_${S.generationStopped}_`;
          // The sources of a stopped answer were never checked, so only the cited ones are kept.
          const cited = finalSources.filter((x) => existing?.content.includes(`[${x.number}]`));
          if (!existing) {
            const stoppedMsg: Message = {
              id: aiId,
              role: "assistant",
              content: `_${S.generationStoppedEmpty}_`,
            };
            return [...prev, stoppedMsg];
          }
          return prev.map((m) =>
            m.id === aiId
              ? { ...m, isStreaming: false, sources: cited, content: (m.content || "") + stoppedNote }
              : m
          );
        });
      } else {
        const imageFailed = err instanceof Error && (err as Error & { imageError?: boolean }).imageError;
        const errMsg: Message = {
          id: aiId,
          role: "assistant",
          content: imageFailed && err instanceof Error
            ? err.message
            : (err as { rateLimited?: boolean }).rateLimited ? S.rateLimited : S.chatFailed,
        };
        if (imageFailed && err instanceof Error) setImageError(err.message);
        updateStreamMsg((prev) => [...prev, errMsg]);
      }
    } finally {
      setIsProcessing(false);
      setIsStreaming(false);
      setReadingSources([]);
      streamingChatIdRef.current = null;
      sendLockRef.current = false;
    }
  };

  const editMessage = (msgId: string, newContent: string) => {
    const idx = messages.findIndex((m) => m.id === msgId);
    if (idx === -1) return;
    // Drop the edited message and everything after it, sendMessage re-appends
    // the edited question as a fresh turn and streams a new answer for it.
    const truncated = messages.slice(0, idx);
    const original = messages[idx];
    const drafts = draftsFromMarkers(original.images);
    if (original.images?.length && drafts.length !== original.images.length) {
      addToast(S.imageAttachedReload, "error");
      return;
    }
    sendMessage(newContent, undefined, undefined, truncated, drafts);
  };

  const loadChat = (chat: Chat) => {
    const latest = chatsRef.current.find((c) => c.id === chat.id) ?? chat;
    setActiveChatId(latest.id);
    activeChatIdRef.current = latest.id;
    setMessages(latest.messages);
    setActiveSource(null);
    setActiveSourceId(null);
    userScrolledRef.current = false;
    setShowScrollBtn(false);
    setSidebarOpen(false);
  };

  const newChat = () => {
    setMessages([]);
    setActiveChatId(null);
    activeChatIdRef.current = null;
    setActiveSource(null);
    setActiveSourceId(null);
    setInput("");
    userScrolledRef.current = false;
    setShowScrollBtn(false);
    setSidebarOpen(false);
    // Don't abort ongoing stream, let it complete in background chat
  };

  const deleteChat = (chatId: string) => {
    setChats((prev) => {
      const updated = prev.filter((c) => c.id !== chatId);
      saveChatsToStorage(updated, currentUser?.id);
      return updated;
    });
    if (activeChatId === chatId) newChat();
  };

  const deleteChats = (chatIds: Set<string>) => {
    setChats((prev) => {
      const updated = prev.filter((c) => !chatIds.has(c.id));
      saveChatsToStorage(updated, currentUser?.id);
      return updated;
    });
    if (activeChatId && chatIds.has(activeChatId)) newChat();
  };

  const handleConfirmClearData = async () => {
    if (!clearDataPassword.trim() || clearDataVerifying) return;
    setClearDataVerifying(true);
    setClearDataError("");
    try {
      const res = await fetch("/auth/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ current_password: clearDataPassword }),
      });
      if (!res.ok) {
        setClearDataError(S.clearDataWrongPassword);
        setClearDataVerifying(false);
        return;
      }
      localStorage.clear();
      window.location.reload();
    } catch {
      setClearDataError(S.clearDataWrongPassword);
      setClearDataVerifying(false);
    }
  };

  // Opens the password-confirm modal; `action` runs only after the current admin's
  // password is re-verified. Used for every destructive KB action (folder, folder
  // group, or single document delete) instead of wiring each one separately.
  const requestKbDelete = (action: () => void | Promise<void>) => {
    setKbDeleteAction(() => action);
    setKbDeletePassword("");
    setKbDeleteError("");
  };

  const handleConfirmKbDelete = async () => {
    if (!kbDeletePassword.trim() || kbDeleteVerifying || !kbDeleteAction) return;
    setKbDeleteVerifying(true);
    setKbDeleteError("");
    try {
      const res = await fetch("/auth/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ current_password: kbDeletePassword }),
      });
      if (!res.ok) {
        setKbDeleteError(S.clearDataWrongPassword);
        setKbDeleteVerifying(false);
        return;
      }
      await kbDeleteAction();
      setKbDeleteAction(null);
    } catch {
      setKbDeleteError(S.clearDataWrongPassword);
    } finally {
      setKbDeleteVerifying(false);
    }
  };

  const loadRenameRequests = async () => {
    setRenameRequestsLoading(true);
    try {
      const res = await fetch("/ingest/rename-requests");
      if (res.ok) setRenameRequests(await res.json());
    } catch { /* noop */ }
    setRenameRequestsLoading(false);
  };

  const submitRenameRequest = async () => {
    if (!renameRequestTarget || !renameRequestNewName.trim() || renameRequestSubmitting) return;
    setRenameRequestSubmitting(true);
    try {
      const res = await fetch("/ingest/rename-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ collection: renameRequestTarget.name, new_name: renameRequestNewName.trim() }),
      });
      if (res.ok) {
        addToast(S.requestSentRename(renameRequestTarget.displayName), "success");
        setRenameRequestTarget(null);
        setRenameRequestNewName("");
      } else {
        addToast(S.requestFailed, "error");
      }
    } catch {
      addToast(S.requestFailed, "error");
    } finally {
      setRenameRequestSubmitting(false);
    }
  };

  const submitDeleteRequest = async (collection: string, documentId: string | null, filename: string | null) => {
    try {
      const res = await fetch("/ingest/delete-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ collection, document_id: documentId, filename }),
      });
      if (res.ok) {
        addToast(S.requestSentDelete(filename || collection.split("/").pop() || ""), "success");
      } else {
        addToast(S.requestFailed, "error");
      }
    } catch {
      addToast(S.requestFailed, "error");
    }
  };

  const approveKbRequestAction = async (id: string) => {
    const res = await fetch(`/ingest/rename-requests/${id}/approve`, { method: "POST" });
    if (res.ok) {
      addToast(S.requestApproved, "success");
      await Promise.all([loadRenameRequests(), fetchCollections(), loadKbDocs()]);
    } else {
      addToast(S.requestApproveFailed, "error");
    }
  };

  const rejectKbRequestAction = async () => {
    if (!rejectingRequestId || !rejectReason.trim()) return;
    const res = await fetch(`/ingest/rename-requests/${rejectingRequestId}/reject`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason: rejectReason.trim() }),
    });
    if (res.ok) {
      addToast(S.requestRejected, "success");
      setRejectingRequestId(null);
      setRejectReason("");
      await Promise.all([loadRenameRequests(), fetchCollections(), loadKbDocs()]);
    } else {
      addToast(S.requestRejectFailed, "error");
    }
  };

  const exportActiveChat = (format: "txt" | "md" | "docx" | "json") => {
    const chat = chats.find((c) => c.id === activeChatId);
    if (!chat) return;
    const title = chat.title || "chat";
    const date = new Date(chat.createdAt).toISOString().slice(0, 19).replace("T", " ");
    const now = new Date().toISOString().slice(0, 19).replace("T", " ");
    const safeTitle = title.replace(/[^\w\d\-_. ]/g, "").slice(0, 60).trim() || "chat";

    let blob: Blob;
    if (format === "json") {
      const data = {
        title,
        created: date,
        exported: now,
        messages: chat.messages.map((m) => ({
          role: m.role,
          content: m.content,
          sources: formatSourceLines(m),
        })),
      };
      blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json;charset=utf-8" });
    } else if (format === "docx") {
      blob = buildDocx(title, chat.messages.map((m) => ({ role: m.role, content: m.content, sourceLines: formatSourceLines(m) })), { you: S.exportYou, sources: S.exportSources });
    } else if (format === "txt") {
      const lines: string[] = [title, `Exported: ${now}`, `Created: ${date}`, ""];
      for (const m of chat.messages) {
        lines.push(m.role === "user" ? `${S.exportYou}:` : "Ciel:", m.content.trim(), "");
        const srcLines = formatSourceLines(m);
        if (srcLines.length) {
          lines.push(`${S.exportSources}: ` + srcLines.join(", "), "");
        }
      }
      blob = new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" });
    } else {
      const lines: string[] = [`# ${title}`, "", `_Exported: ${now}_`, `_Created: ${date}_`, ""];
      for (const m of chat.messages) {
        const speaker = m.role === "user" ? `**${S.exportYou}**` : "**Ciel**";
        lines.push(`${speaker}:`, "", m.content.trim(), "");
        const srcLines = formatSourceLines(m);
        if (srcLines.length) {
          lines.push(`_${S.exportSources}:_`);
          for (const s of srcLines) lines.push(`- ${s}`);
          lines.push("");
        }
        lines.push("---", "");
      }
      blob = new Blob([lines.join("\n")], { type: "text/markdown;charset=utf-8" });
    }

    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${safeTitle}.${format}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    addToast(S.exportedToast(`${safeTitle}.${format}`), "success");
    setExportMenuOpen(false);
  };

  const togglePinChat = (chatId: string) => {
    setChats((prev) => {
      const updated = prev.map((c) => c.id === chatId ? { ...c, pinned: !c.pinned } : c);
      saveChatsToStorage(updated, currentUser?.id);
      return updated;
    });
  };

  const handleSourceClick = (source: Source) => {
    if (activeSourceId === source.id) {
      setActiveSource(null);
      setActiveSourceId(null);
    } else {
      setActiveSource(source);
      setActiveSourceId(source.id);
    }
  };

  const isEmpty = messages.length === 0 && !isProcessing;

  return (
    <div className="app-shell">
      {sidebarOpen && (
        <button type="button" className="sidebar-backdrop" aria-label={S.closeSidebar} onClick={() => setSidebarOpen(false)} />
      )}
      <aside className="app-sidebar" data-open={sidebarOpen ? "true" : "false"}>
        {/* Sidebar top */}
        <div className="px-3 pt-4 pb-2">
          <div className="flex items-center justify-between px-2 mb-3">
            <Logo />
            <div className="flex items-center gap-1">
              <button
                onClick={() => { setShowSearch((s) => !s); setSearchQuery(""); }}
                className="ui-icon-btn w-6 h-6"
                aria-label={S.searchChatsBtn}
                title={S.searchChatsBtn}
                style={{ color: showSearch ? "#93c5fd" : "#86868B", background: showSearch ? "rgba(59,130,246,0.1)" : "transparent" }}
              >
                <Search size={13} />
              </button>
              <button
                onClick={() => { setChatSelectMode((s) => !s); setSelectedChatIds(new Set()); }}
                className="w-6 h-6 flex items-center justify-center rounded-md transition-colors duration-150"
                style={{ color: chatSelectMode ? "#93c5fd" : "#86868B", background: chatSelectMode ? "rgba(59,130,246,0.1)" : "transparent" }}
                title={S.selectChats} aria-label={S.selectChats}
              >
                <ListChecks size={13} />
              </button>
            </div>
          </div>
          {showSearch && (
            <div className="px-2 mb-2">
              <input
                autoFocus
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Escape") { setShowSearch(false); setSearchQuery(""); } }}
                placeholder={S.searchChats}
                className="w-full px-2.5 py-1.5 rounded-lg text-[11px] outline-none"
                style={{ background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.1)", color: "#c7c7cc" }}
              />
            </div>
          )}
          {/* New Chat */}
          <button
            onClick={newChat}
            className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-[12px] font-medium transition-opacity duration-200"
            style={{
              border: "1px solid rgba(255,255,255,0.08)",
              color: "#86868B",
            }}
           
           
          >
            <Plus size={12} />
            {S.newChat}
          </button>
        </div>

        {chatSelectMode && selectedChatIds.size > 0 && (
          <div className="mx-3 mb-2 px-2.5 py-2 rounded-lg flex items-center justify-between" style={{ background: "rgba(59,130,246,0.08)", border: "1px solid rgba(59,130,246,0.15)" }}>
            <span className="text-[11px]" style={{ color: "#93c5fd" }}>{S.selectedCount(selectedChatIds.size)}</span>
            <div className="flex items-center gap-2">
              <button onClick={() => setSelectedChatIds(new Set())} className="text-[11px] px-2 py-1 rounded-lg" style={{ color: "#86868B" }}>
                {S.clearSelection}
              </button>
              <button
                onClick={() => setBulkDeletingChats(true)}
                className="text-[11px] px-3 py-1.5 rounded-lg font-medium flex items-center gap-1.5"
                style={{ background: "rgba(239,68,68,0.15)", color: "#f87171", border: "1px solid rgba(239,68,68,0.3)" }}
              >
                <Trash2 size={11} />
                {S.deleteSelected}
              </button>
            </div>
          </div>
        )}

        {/* History */}
        <div className="flex-1 overflow-y-auto px-3 py-2 scrollbar-hide">
          {chats.length === 0 && !chatsSynced ? (
            <div className="flex flex-col gap-1.5 px-1">
              {[...Array(4)].map((_, i) => (
                <div key={i} className="h-9 rounded-lg animate-pulse" style={{ background: "rgba(28,28,30,0.5)", border: "1px solid rgba(255,255,255,0.05)" }} />
              ))}
            </div>
          ) : chats.length === 0 ? (
            <p className="text-center text-[11px] py-4" style={{ color: "var(--muted-foreground)" }}>{S.noChatsYet}</p>
          ) : (
            (["pinned", "today", "week", "older"] as const).map((group) => {
              const sq = searchQuery.trim().toLowerCase();
              const items = chats
                .filter((c) => group === "pinned" ? c.pinned : !c.pinned && chatGroup(c.createdAt) === group)
                .filter((c) => {
                  if (!sq) return true;
                  if (c.title.toLowerCase().includes(sq)) return true;
                  return c.messages.some((m) => m.content.toLowerCase().includes(sq));
                });
              if (items.length === 0) return null;
              const label = group === "pinned" ? S.pinned : group === "today" ? S.today : group === "week" ? S.thisWeek : S.older;
              return (
                <div key={group} className="mb-4">
                  <p className="text-[10px] font-medium uppercase tracking-widest px-2 mb-1.5"
                    style={{ color: group === "pinned" ? "rgba(251,191,36,0.6)" : "rgba(134,134,139,0.5)" }}>{label}</p>
                  {items.map((chat) => (
                    <div key={chat.id} className="group relative mb-0.5 flex items-center gap-1.5">
                      {chatSelectMode && (
                        <input
                          type="checkbox"
                          checked={selectedChatIds.has(chat.id)}
                          onChange={() => setSelectedChatIds((prev) => {
                            const next = new Set(prev);
                            next.has(chat.id) ? next.delete(chat.id) : next.add(chat.id);
                            return next;
                          })}
                          className="shrink-0 ml-1"
                          style={{ accentColor: "#3B82F6" }}
                        />
                      )}
                      <button
                        onClick={() => {
                          if (chatSelectMode) {
                            setSelectedChatIds((prev) => {
                              const next = new Set(prev);
                              next.has(chat.id) ? next.delete(chat.id) : next.add(chat.id);
                              return next;
                            });
                          } else {
                            loadChat(chat);
                          }
                        }}
                        className="flex-1 min-w-0 text-left px-2.5 py-2 rounded-lg transition-opacity duration-150"
                        style={{
                          paddingRight: chatSelectMode ? 10 : 48,
                          background: activeChatId === chat.id ? "rgba(59,130,246,0.1)" : "transparent",
                          border: activeChatId === chat.id ? "1px solid rgba(59,130,246,0.15)" : "1px solid transparent",
                        }}
                      >
                        <p className="text-[12px] font-medium flex items-center gap-1.5" title={chat.title}
                          style={{ color: activeChatId === chat.id ? "#93c5fd" : "#d1d1d6" }}>
                          {chat.pinned && <span style={{ color: "#fbbf24", fontSize: 9 }}>★</span>}
                          <span className="truncate min-w-0">{chat.title}</span>
                        </p>
                      </button>
                      {!chatSelectMode && (
                        <>
                          <button
                            onClick={(e) => { e.stopPropagation(); togglePinChat(chat.id); }}
                            className={`absolute right-6 top-1/2 -translate-y-1/2 ${chat.pinned ? "opacity-100" : "opacity-0 group-hover:opacity-100"} transition-opacity p-1 rounded`}
                            style={{ color: chat.pinned ? "#fbbf24" : "#86868B" }}
                            title={chat.pinned ? S.unpinChat : S.pinChat} aria-label={chat.pinned ? S.unpinChat : S.pinChat}
                          >
                            <span style={{ fontSize: 11 }}>★</span>
                          </button>
                          <button
                              onClick={(e) => { e.stopPropagation(); setDeletingChatId(chat.id); }}
                              className="absolute right-1.5 top-1/2 -translate-y-1/2 opacity-0 group-hover:opacity-100 transition-opacity p-1 rounded"
                              style={{ color: "#ef4444" }}
                              title={S.deleteChat} aria-label={S.deleteChat}
                            >
                              <X size={11} />
                            </button>
                        </>
                      )}
                    </div>
                  ))}
                </div>
              );
            })
          )}
        </div>

        {/* Knowledge Base */}
        <div ref={kbSectionRef} className="flex flex-col min-h-0 flex-1 overflow-hidden" style={{ borderTop: "1px solid rgba(255,255,255,0.06)" }}>

          {/* KB header */}
          <div className="flex items-center justify-between px-3 pt-3 pb-1.5 shrink-0 gap-2">
            <span className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-widest shrink-0" style={{ color: "rgba(134,134,139,0.9)" }}>
              <Database size={10} />
              {S.knowledgeBase}
              {kbDocs.length > 0 && (
                <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold" style={{ background: "rgba(59,130,246,0.15)", color: "#93c5fd" }}>
                  {kbDocs.length}
                </span>
              )}
            </span>
            <div className="flex items-center gap-1">
              <button
                onClick={() => { setRenameRequestsOpen(true); loadRenameRequests(); }}
                className="p-1 rounded opacity-50 hover:opacity-100 transition-opacity relative"
                title={S.renameRequests} aria-label={S.renameRequests}
              >
                <Inbox size={10} style={{ color: "#86868B" }} />
                {renameRequests.filter((r) => r.status === "pending").length > 0 && (
                  <span
                    className="absolute -top-1 -right-1 rounded-full flex items-center justify-center text-[8px] font-bold"
                    style={{ width: 12, height: 12, background: "#f59e0b", color: "#1c1c1e" }}
                  >
                    {renameRequests.filter((r) => r.status === "pending").length}
                  </span>
                )}
              </button>
              <button onClick={() => { setAddingFolder(true); setNewFolderName(""); }} className="p-1 rounded opacity-50 hover:opacity-100 transition-opacity" title={S.newFolder} aria-label={S.newFolder}>
                <Plus size={10} style={{ color: "#86868B" }} />
              </button>
              <button onClick={() => { loadKbDocs(); fetchCollections(); }} className="p-1 rounded opacity-40 hover:opacity-100 transition-opacity" title={S.refreshKb} aria-label={S.refreshKb}>
                <RefreshCw size={10} style={{ color: "#86868B" }} className={kbLoading ? "animate-spin" : ""} />
              </button>
            </div>
          </div>

          {/* Folder accordion */}
          <div className="overflow-y-auto scrollbar-hide flex-1 px-2 pb-1">
            {kbLoading ? (
              <div className="flex flex-col gap-1.5 px-1 py-1">
                {[...Array(4)].map((_, i) => (
                  <div key={i} className="h-7 rounded-lg animate-pulse" style={{ background: "rgba(28,28,30,0.5)", border: "1px solid rgba(255,255,255,0.05)" }} />
                ))}
              </div>
            ) : Object.keys(folderMap).length === 0 ? (
              <div className="flex flex-col items-center justify-center py-5 gap-1">
                <Database size={18} style={{ color: "rgba(134,134,139,0.2)" }} />
                <p className="text-[10px]" style={{ color: "var(--muted-foreground)" }}>{S.noFiles}</p>
              </div>
            ) : folderGroups.map((entry) => {
                if (entry.kind === "flat") {
                  return renderFolderRow(entry.name, entry.name, entry.files);
                }
                const isGroupExpanded = expandedFolders.has(entry.name);
                return (
                  <div key={entry.name} className="mb-0.5">
                    <div
                      className="group/folder flex items-center gap-1.5 px-2 py-1.5 rounded-lg"
                    >
                      <button
                        onClick={() => setExpandedFolders((prev) => {
                          const next = new Set(prev);
                          next.has(entry.name) ? next.delete(entry.name) : next.add(entry.name);
                          return next;
                        })}
                        className="flex-shrink-0"
                        style={{ color: "#4a9eff" }}
                      >
                        {isGroupExpanded ? <ChevronDown size={10} /> : <ChevronRight size={10} />}
                      </button>
                      <FolderOpen size={11} style={{ color: "#8b8b93", flexShrink: 0 }} />
                      {renamingFolder === entry.name ? (
                        <input
                          autoFocus
                          value={renameValue}
                          onChange={(e) => setRenameValue(e.target.value)}
                          onFocus={(e) => e.target.select()}
                          onKeyDown={(e) => {
                            e.stopPropagation();
                            if (e.key === "Enter") {
                              const v = renameValue.trim();
                              setRenamingFolder(null);
                              if (v && v !== entry.name) renameFolderGroup(entry.name, v, entry.children.map((c) => c.fullName));
                            }
                            if (e.key === "Escape") setRenamingFolder(null);
                          }}
                          onBlur={() => setRenamingFolder(null)}
                          onClick={(e) => e.stopPropagation()}
                          className="flex-1 text-[11px] bg-transparent outline-none"
                          style={{ border: "0.5px solid rgba(59,130,246,0.4)", borderRadius: 4, padding: "1px 4px", color: "#d1d1d6" }}
                        />
                      ) : (
                        <span className="flex-1 text-left text-[11px] font-semibold truncate" style={{ color: "#d1d1d6" }}>
                          {entry.name}
                        </span>
                      )}
                      <span className="text-[9px] flex-shrink-0" style={{ color: "var(--muted-foreground)" }}>{entry.totalCount}</span>
                      {confirmingDelete === entry.name ? (
                        <div className="flex items-center gap-1 flex-shrink-0">
                          <span className="text-[9px]" style={{ color: "#f87171" }}>{S.deleteFolderGroupConfirm}</span>
                          <button
                            onClick={(e) => { e.stopPropagation(); setConfirmingDelete(null); requestKbDelete(() => deleteFolderGroup(entry.children.map((c) => c.fullName))); }}
                            className="px-1.5 py-0.5 rounded text-[9px] font-medium"
                            style={{ background: "rgba(239,68,68,0.15)", color: "#f87171", border: "1px solid rgba(239,68,68,0.3)" }}
                          >
                            {S.yes}
                          </button>
                          <button
                            onClick={(e) => { e.stopPropagation(); setConfirmingDelete(null); }}
                            className="px-1.5 py-0.5 rounded text-[9px]"
                            style={{ color: "#86868B", border: "1px solid rgba(255,255,255,0.1)" }}
                          >
                            {S.no}
                          </button>
                        </div>
                      ) : (
                        <>
                        {canRenameFolders && (
                          <button
                            onClick={(e) => { e.stopPropagation(); setRenamingFolder(entry.name); setRenameValue(entry.name); }}
                            className="p-0.5 rounded opacity-0 group-hover/folder:opacity-100 flex-shrink-0"
                            style={{ color: "#86868B" }}
                            title={S.renameEntireFolder} aria-label={S.renameEntireFolder}
                           
                           
                          >
                            <Pencil size={9} />
                          </button>
                        )}
                        {currentUser?.role === "admin" && (
                          <button
                            onClick={(e) => { e.stopPropagation(); setConfirmingDelete(entry.name); }}
                            className="p-0.5 rounded opacity-0 group-hover/folder:opacity-100 flex-shrink-0"
                            style={{ color: "#86868B" }}
                            title={S.deleteEntireFolder} aria-label={S.deleteEntireFolder}
                           
                           
                          >
                            <Trash2 size={9} />
                          </button>
                        )}
                        </>
                      )}
                    </div>
                    {isGroupExpanded && entry.children.map((child) => renderFolderRow(child.fullName, child.label, child.files, true))}
                  </div>
                );
              })
            }
          </div>
        </div>

        {/* Upload jobs */}
        {uploadJobs.length > 0 && (
          <div className="max-h-[140px] overflow-y-auto scrollbar-hide shrink-0"
            style={{ borderTop: "1px solid rgba(255,255,255,0.05)" }}>
            {uploadJobs.slice(-4).reverse().map((j) => <JobBadge key={j.jobId} job={j} uiLang={uiLang} onCancel={() => cancelJob(j.jobId)} />)}
          </div>
        )}

        {/* Upload buttons */}
        <div className="shrink-0" style={{ borderTop: "1px solid rgba(255,255,255,0.05)" }}>
          <SyncPanel
            onToast={addToast}
            lang={uiLang}
            targetCollection={kbFilter || "default"}
            collections={Object.entries(folderMap)
              .filter(([name]) => name !== "default")
              .map(([name, docs]) => ({ name, doc_count: docs.length }))
              .sort((a, b) => a.name.localeCompare(b.name))}
            onUploaded={(job) => {
              setUploadJobs((prev) => [job, ...prev]);
              pollJob(job.jobId, job.filename);
              loadKbDocs();
              fetchCollections();
            }}
          />
        </div>

      </aside>

      {/* ── Main ── */}
      <div className="flex-1 flex flex-col h-full min-w-0">
        {/* Header */}
        <header
          className="shrink-0 flex items-center justify-between gap-2 px-3 md:px-6 h-14"
          style={{ borderBottom: "1px solid rgba(255,255,255,0.05)" }}
        >
          <div className="flex items-center gap-2 md:gap-3 min-w-0">
            <button
              type="button"
              className="mobile-nav-btn ui-icon-btn w-8 h-8"
              aria-label={S.openSidebar}
              onClick={() => setSidebarOpen(true)}
            >
              <Menu size={16} />
            </button>
            <div
              className="flex items-center p-0.5"
              style={{ background: "rgba(255,255,255,0.05)", border: "1px solid var(--border)", borderRadius: "var(--radius-control)" }}
            >
              <button
                onClick={() => setMode("chat")}
                className="flex items-center gap-1 px-2 md:px-3 py-1 text-[11px] font-medium whitespace-nowrap"
                style={{
                  background: mode === "chat" ? "var(--secondary)" : "transparent",
                  color: mode === "chat" ? "var(--foreground)" : "var(--muted-foreground)",
                  borderRadius: "var(--radius-control)",
                }}
              >
                <MessageSquare size={12} /> {S.chatModeLabel}
              </button>
              <button
                onClick={() => setMode("translate")}
                className="flex items-center gap-1 px-2 md:px-3 py-1 text-[11px] font-medium whitespace-nowrap"
                style={{
                  background: mode === "translate" ? "var(--secondary)" : "transparent",
                  color: mode === "translate" ? "var(--foreground)" : "var(--muted-foreground)",
                  borderRadius: "var(--radius-control)",
                }}
              >
                <Languages size={12} /> {S.translateModeLabel}
              </button>
            </div>
            {mode === "chat" && activeChat && (
              <>
                <span className="max-md:hidden" style={{ color: "rgba(255,255,255,0.15)" }}>/</span>
                <span className="text-[13px] truncate max-w-[220px] max-md:hidden" style={{ color: "#86868B" }}>
                  {activeChat.title}
                </span>
              </>
            )}
          </div>
          <div className="flex items-center gap-2 md:gap-2.5 min-w-0">
            {activeChatId && messages.length > 0 && (
              <div className="relative" ref={exportMenuRef}>
                <button
                  onClick={() => setExportMenuOpen((o) => !o)}
                  title={S.exportTitle}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-medium transition-opacity"
                  style={{ border: "1px solid rgba(255,255,255,0.1)", color: "#86868B" }}
                 
                 
                >
                  <Upload size={12} style={{ transform: "rotate(180deg)" }} />
                  <span className="max-md:hidden">{S.exportBtn}</span>
                  <ChevronDown size={10} />
                </button>
                {exportMenuOpen && (
                  <div
                    className="absolute right-0 top-full mt-1.5 rounded-xl overflow-hidden z-50 py-1"
                    style={{ minWidth: 150, background: "#1c1c1e", border: "1px solid rgba(255,255,255,0.1)", boxShadow: "0 8px 32px rgba(0,0,0,0.5)" }}
                  >
                    {([
                      { fmt: "txt", label: S.exportFormatTxt, ext: ".txt" },
                      { fmt: "md", label: S.exportFormatMd, ext: ".md" },
                      { fmt: "docx", label: S.exportFormatDocx, ext: ".docx" },
                      { fmt: "json", label: S.exportFormatJson, ext: ".json" },
                    ] as const).map((opt) => (
                      <button
                        key={opt.fmt}
                        onClick={() => exportActiveChat(opt.fmt)}
                        className="ui-menu-item w-full flex items-center justify-between px-3 py-2 text-[11px] text-left"
                        style={{ color: "#c7c7cc" }}
                      >
                        <span>{opt.label}</span>
                        <span className="text-[10px] font-mono" style={{ color: "var(--muted-foreground)" }}>{opt.ext}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
            {/* Model switcher */}
            <div className="relative" ref={modelMenuRef}>
              <button
                onClick={() => { setModelMenuOpen((o) => !o); setModelSettingsOpen(false); }}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-medium transition-opacity"
                style={{
                  border: "1px solid rgba(255,255,255,0.1)",
                  color: "#86868B",
                  background: modelMenuOpen ? "rgba(255,255,255,0.06)" : "transparent",
                }}
              >
                <Cpu size={11} className="shrink-0" />
                <span className={`truncate max-w-[76px] md:max-w-none ${activeChatId && messages.length > 0 ? "max-md:hidden" : ""}`}>
                  {MODELS.find((m) => m.id === activeModel)?.label
                    ?? orModels.find((m) => m.id === activeModel)?.label
                    ?? (activeModel.includes("/") ? activeModel.split("/")[1].replace(/:free$/, "").split("-").slice(0,3).join(" ") : activeModel)}
                </span>
                <ChevronDown size={10} />
              </button>
              {modelMenuOpen && (
                <div
                  className="absolute right-0 top-full mt-1.5 rounded-xl overflow-hidden z-50 flex flex-col"
                  style={{ width: 230, maxHeight: "380px", background: "#1c1c1e", border: "1px solid rgba(255,255,255,0.1)", boxShadow: "0 8px 32px rgba(0,0,0,0.5)" }}
                >
                  <div className="overflow-y-auto flex-1 scrollbar-hide">
                    {modelMenuView === "providers" && (
                      <div className="px-1 py-1.5">
                        <div className="px-3 py-2">
                          <p className="text-[9px] font-semibold tracking-wider uppercase" style={{ color: "var(--muted-foreground)" }}>{S.selectApiProvider}</p>
                        </div>
                        {[
                          { id: "ollama",     label: "Local · Ollama" },
                          { id: "groq",       label: "Cloud · Groq" },
                          { id: "cerebras",   label: "Cloud · Cerebras" },
                          { id: "openai",     label: "Cloud · OpenAI" },
                          { id: "gemini",     label: "Cloud · Gemini" },
                          { id: "openrouter", label: "Cloud · OpenRouter" },
                          { id: "anthropic",  label: "Cloud · Anthropic" },
                        ].map((prov) => {
                          const isCurrent = getProviderOfModel(activeModel) === prov.id;
                          const localKeyMap: Record<string, string> = {
                            groq: apiKeyGroq, openai: apiKeyOpenAI, gemini: apiKeyGemini,
                            openrouter: apiKeyOpenRouter, cerebras: apiKeyCerebras, anthropic: apiKeyAnthropic,
                          };
                          const hasLocalKey = !!localKeyMap[prov.id];
                          const hasServerKey = !!serverProviders[prov.id];
                          return (
                            <button
                              key={prov.id}
                              onClick={() => setModelMenuView(prov.id as any)}
                              className="w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-[11px] font-medium transition-colors text-left"
                              style={{
                                background: isCurrent ? "rgba(59,130,246,0.12)" : "transparent",
                                color: isCurrent ? "#93c5fd" : "#c7c7cc",
                              }}
                             
                             
                            >
                              <span>{prov.label}</span>
                              <div className="flex items-center gap-1.5">
                                {hasServerKey && !hasLocalKey && (
                                  <span className="text-[9px] px-1.5 py-0.5 rounded-full" style={{ background: "rgba(16,185,129,0.15)", color: "#34d399", border: "1px solid rgba(16,185,129,0.25)" }}>{S.viaEnv}</span>
                                )}
                                {hasLocalKey && (
                                  <span className="w-1.5 h-1.5 rounded-full" style={{ background: "#10b981" }} />
                                )}
                                <ChevronRight size={10} style={{ opacity: 0.5 }} />
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {modelMenuView === "ollama" && (
                      <div className="px-1 py-1.5">
                        <div className="px-3 py-2 flex items-center justify-between" style={{ borderBottom: "1px solid rgba(255,255,255,0.04)", marginBottom: 4 }}>
                          <button onClick={() => setModelMenuView("providers")} className="text-[9px] transition-colors" style={{ color: "rgba(134,134,139,0.6)" }}>{S.back}</button>
                          <span className="text-[9px] font-semibold uppercase" style={{ color: "var(--muted-foreground)" }}>Ollama</span>
                        </div>
                        {LOCAL_MODELS.map((m) => {
                          const notInstalled = ollamaModels.length > 0 && !ollamaModels.some((n) => n === m.id || n.startsWith(m.id.split(":")[0]));
                          return (
                            <button
                              key={m.id}
                              onClick={() => { setActiveModel(m.id); localStorage.setItem("chatrag_model", m.id); setModelMenuOpen(false); }}
                              className="ui-menu-item w-full flex items-center justify-between px-3 py-2 text-[11px] text-left"
                              style={{
                                background: activeModel === m.id ? "rgba(59,130,246,0.12)" : "transparent",
                                color: activeModel === m.id ? "#93c5fd" : "#c7c7cc",
                              }}
                             
                             
                            >
                              <span className="font-medium">{m.label}</span>
                              {notInstalled
                                ? <span className="text-[9px] px-1 py-0.5 rounded" style={{ background: "rgba(248,113,113,0.12)", color: "#f87171", border: "1px solid rgba(248,113,113,0.25)" }}>{S.notInstalledLabel}</span>
                                : <span className="text-[10px]" style={{ color: m.id === "gemma3:12b" ? "#f87171" : "rgba(134,134,139,0.6)" }}>{m.note}</span>
                              }
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {modelMenuView !== "providers" && modelMenuView !== "ollama" && (() => {
                      const info = getProviderKeyInfo(modelMenuView);
                      if (!info) return null;
                      const hasKey = !!info.key.trim();
                      const hasServerKey = !!serverProviders[modelMenuView];
                      const isEditing = editingProviderKey === modelMenuView || (!hasKey && !hasServerKey);

                      if (isEditing) {
                        return (
                          <div className="px-3 py-3" onMouseDown={(e) => e.stopPropagation()}>
                            <div className="flex items-center justify-between mb-2">
                              <button onClick={() => setModelMenuView("providers")} className="text-[9px] transition-colors" style={{ color: "rgba(134,134,139,0.6)" }}>{S.back}</button>
                              <span className="text-[9px] font-semibold uppercase" style={{ color: "var(--muted-foreground)" }}>{info.label} Key</span>
                            </div>
                            <p className="text-[10px] mb-1.5" style={{ color: "rgba(134,134,139,0.7)" }}>{S.enterApiKeyFor(info.label)}</p>
                            <div className="relative mb-2">
                              <input
                                type={showApiKey ? "text" : "password"}
                                value={info.key}
                                onChange={(e) => {
                                  info.setKey(e.target.value);
                                  localStorage.setItem(info.localKey, e.target.value);
                                  // Sync legacy chatrag_api_key for backward compatibility if it's groq
                                  if (modelMenuView === "groq") {
                                    localStorage.setItem("chatrag_api_key", e.target.value);
                                    setApiKey(e.target.value);
                                  }
                                }}
                                className="w-full text-[10px] rounded-lg px-2.5 py-1.5 pr-7 outline-none"
                                style={{ background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.1)", color: "#c7c7cc" }}
                                placeholder={info.placeholder}
                              />
                              <button
                                onMouseDown={(e) => { e.stopPropagation(); setShowApiKey((s) => !s); }}
                                className="absolute right-1.5 top-1/2 -translate-y-1/2"
                                style={{ color: "#86868B" }}
                              >
                                {showApiKey ? <EyeOff size={11} /> : <Eye size={11} />}
                              </button>
                            </div>
                            <button
                              onClick={() => {
                                if (info.key.trim()) {
                                  setEditingProviderKey(null);
                                } else {
                                  addToast(S.pleaseEnterApiKey, "error");
                                }
                              }}
                              className="w-full py-1.5 rounded-lg text-[10px] font-semibold transition-opacity"
                              style={{
                                background: info.key.trim() ? "var(--primary)" : "rgba(255,255,255,0.04)",
                                color: info.key.trim() ? "#fff" : "rgba(134,134,139,0.4)",
                                cursor: info.key.trim() ? "pointer" : "not-allowed",
                              }}
                            >
                              {S.saveAndContinue}
                            </button>
                            <p className="text-[9px] mt-2 text-center" style={{ color: "var(--muted-foreground)" }}>
                              {S.getKeyAt} <a href={`https://${info.link}`} target="_blank" rel="noreferrer" className="underline hover:text-white transition-colors">{info.link}</a>
                            </p>
                          </div>
                        );
                      }

                      const displayModels = modelMenuView === "openrouter" ? orModels : info.models;
                      return (
                        <div className="px-1 py-1.5 flex flex-col h-full justify-between">
                          <div>
                            <div className="px-3 py-2 flex items-center justify-between" style={{ borderBottom: "1px solid rgba(255,255,255,0.04)", marginBottom: 4 }}>
                              <button onClick={() => setModelMenuView("providers")} className="text-[9px] transition-colors" style={{ color: "rgba(134,134,139,0.6)" }}>{S.back}</button>
                              {modelMenuView === "openrouter" && orLoading
                                ? <span className="text-[9px]" style={{ color: "var(--muted-foreground)" }}>{S.loadingDots}</span>
                                : <span className="text-[9px] font-semibold uppercase text-green-400">{S.connectedLabel}</span>}
                            </div>
                            {displayModels.map((m) => (
                              <button
                                key={m.id}
                                onClick={() => { setActiveModel(m.id); localStorage.setItem("chatrag_model", m.id); setModelMenuOpen(false); }}
                                className="ui-menu-item w-full flex items-center justify-between px-3 py-2 text-[11px] text-left"
                                style={{
                                  background: activeModel === m.id ? "rgba(59,130,246,0.12)" : "transparent",
                                  color: activeModel === m.id ? "#93c5fd" : "#c7c7cc",
                                }}
                               
                               
                              >
                                <span className="font-medium">{m.label}</span>
                                <span className="text-[10px]" style={{ color: "rgba(134,134,139,0.6)" }}>{m.note}</span>
                              </button>
                            ))}
                          </div>
                          <div className="mt-2 pt-1" style={{ borderTop: "1px solid rgba(255,255,255,0.04)" }}>
                            <button
                              onClick={() => setEditingProviderKey(modelMenuView)}
                              className="w-full flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-[9px] transition-colors"
                              style={{ color: "rgba(134,134,139,0.55)" }}
                             
                             
                            >
                              <Settings size={9} />
                              {S.changeApiKey}
                            </button>
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                </div>
              )}
            </div>
            {/* Avatar + profile dropdown */}
            <div className="relative" ref={profileRef}>
              <button
                ref={avatarBtnRef}
                onClick={() => setProfileOpen((o) => !o)}
                className="w-7 h-7 rounded-full flex items-center justify-center text-[11px] font-semibold transition-opacity"
                style={{
                  background: "var(--primary)",
                  color: "#fff",
                  outline: profileOpen ? "2px solid var(--primary)" : "none",
                }}
                title={S.profile} aria-label={S.profile}
              >
                A
              </button>
              {profileOpen && (
                <div
                  className="absolute right-0 top-full mt-2 rounded-xl z-50 overflow-hidden"
                  style={{ width: 220, background: "#1c1c1e", border: "1px solid rgba(255,255,255,0.1)", boxShadow: "0 8px 32px rgba(0,0,0,0.5)" }}
                >
                  <div className="px-4 py-3" style={{ borderBottom: "1px solid rgba(255,255,255,0.06)" }}>
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-semibold shrink-0"
                        style={{ background: "var(--primary)", color: "#fff" }}>
                        {(currentUser?.email || "?")[0].toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <p className="text-[12px] font-medium truncate" style={{ color: "#f5f5f7" }}>{currentUser?.email}</p>
                        <p className="text-[10px] capitalize" style={{ color: "#86868B" }}>{currentUser?.role}</p>
                      </div>
                    </div>
                  </div>
                  <div className="px-2 py-1.5">
                    <button
                      onClick={() => { setProfileOpen(false); setKbBrowserOpen(true); setKbBrowserFolder(null); setKbBrowserSearch(""); }}
                      className="ui-menu-item w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[11px] text-left"
                      style={{ color: "#c7c7cc" }}
                    >
                      <Database size={12} style={{ color: "#86868B" }} />
                      {S.knowledgeBase}: {S.kbDocs(kbDocs.length)}
                    </button>
                    <button
                      onClick={() => { setProfileOpen(false); setMemoryPanelOpen(true); refreshMemories(); }}
                      className="ui-menu-item w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[11px] text-left"
                      style={{ color: "#c7c7cc" }}
                    >
                      <Bookmark size={12} style={{ color: "#86868B" }} />
                      {S.memory}: {S.memoryItems(memories.length)}
                    </button>
                    <button
                      onClick={() => setLangMenuOpen((o) => !o)}
                      className="w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-[11px] transition-colors text-left"
                      style={{ color: "#c7c7cc" }}
                    >
                      <div className="flex items-center gap-2.5">
                        <Globe size={12} style={{ color: "#86868B" }} />
                        {S.language}
                      </div>
                      <ChevronRight size={10} style={{ color: "#86868B", transform: langMenuOpen ? "rotate(90deg)" : "none", transition: "transform 0.15s" }} />
                    </button>
                    {langMenuOpen && (
                      <div className="mx-1 mb-1 rounded-lg overflow-hidden" style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.06)" }}>
                        {(([["vi", "Tiếng Việt"], ["en", "English"], ["zh", "中文"], ["ja", "日本語"]] as [Lang, string][]).map(([code, label]) => (
                          <button
                            key={code}
                            onClick={() => { handleSetLang(code); setLangMenuOpen(false); }}
                            className="ui-menu-item w-full flex items-center justify-between px-3 py-2 text-[11px] text-left"
                            style={{ color: uiLang === code ? "#f5f5f7" : "#86868B" }}
                           
                           
                          >
                            <span>{label}</span>
                            {uiLang === code && <Check size={11} style={{ color: "#c7c7cc" }} />}
                          </button>
                        )))}
                      </div>
                    )}
                    {currentUser?.role === "admin" && (
                      <button
                        onClick={() => { setProfileOpen(false); setUserMgmtOpen(true); setUserMgmtError(""); refreshUserList(); }}
                        className="ui-menu-item w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[11px] text-left"
                        style={{ color: "#c7c7cc" }}
                      >
                        <Users size={12} style={{ color: "#86868B" }} />
                        {S.userMgmtBtn}
                      </button>
                    )}
                    {currentUser?.role === "admin" && (
                      <button
                        onClick={() => { setProfileOpen(false); setAuditOpen(true); setAuditFilterUser(""); loadAudit(); }}
                        className="ui-menu-item w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[11px] text-left"
                        style={{ color: "#c7c7cc" }}
                      >
                        <BarChart3 size={12} style={{ color: "#86868B" }} />
                        {S.auditBtn}
                      </button>
                    )}
                    <button
                      onClick={() => { setProfileOpen(false); setChangePasswordOpen(true); }}
                      className="ui-menu-item w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[11px] text-left"
                      style={{ color: "#c7c7cc" }}
                    >
                      <KeyRound size={12} style={{ color: "#86868B" }} />
                      {S.changePasswordTitle}
                    </button>
                    <button
                      onClick={() => { setProfileOpen(false); setSessionsOpen(true); }}
                      className="ui-menu-item w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[11px] text-left"
                      style={{ color: "#c7c7cc" }}
                    >
                      <Monitor size={12} style={{ color: "#86868B" }} />
                      {S.sessionsBtn}
                    </button>
                    <button
                      onClick={() => { setProfileOpen(false); setClearDataConfirmOpen(true); setClearDataPassword(""); setClearDataError(""); }}
                      className="ui-menu-item w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[11px] text-left"
                      style={{ color: "#f87171" }}
                    >
                      <RefreshCw size={12} />
                      {S.clearData}
                    </button>
                    <button
                      onClick={() => { setProfileOpen(false); onLogout(); }}
                      className="ui-menu-item w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[11px] text-left"
                      style={{ color: "#c7c7cc" }}
                    >
                      <LogOut size={12} style={{ color: "#86868B" }} />
                      {S.logoutBtn}
                    </button>
                  </div>
                  <div className="px-4 py-2" style={{ borderTop: "1px solid rgba(255,255,255,0.06)" }}>
                    <p className="text-[9px]" style={{ color: "var(--muted-foreground)" }}>chatRAG · aansensei</p>
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {mode === "translate" && (
          <TranslatorPanel
            apiKeyGemini={apiKeyGemini}
            apiKeyGroq={apiKeyGroq}
            apiKeyOpenRouter={apiKeyOpenRouter}
            apiKeyOpenAI={apiKeyOpenAI}
            apiKeyCerebras={apiKeyCerebras}
            apiKeyAnthropic={apiKeyAnthropic}
            activeModel={activeModel}
            serverProviders={serverProviders}
            uiLang={uiLang}
          />
        )}

        {memoryPanelOpen && (
          <div
            className="fixed inset-0 z-[100] flex items-center justify-center"
            style={{ background: "rgba(0,0,0,0.6)", backdropFilter: "blur(4px)" }}
            onClick={() => setMemoryPanelOpen(false)}
          >
            <div
              className="rounded-2xl flex flex-col"
              style={{ width: 500, maxHeight: "80vh", background: "#1c1c1e", border: "1px solid rgba(255,255,255,0.1)", boxShadow: "0 24px 64px rgba(0,0,0,0.6)" }}
              onClick={(e) => e.stopPropagation()}
            >
              {/* Header */}
              <div className="px-5 py-4 flex items-center justify-between" style={{ borderBottom: "1px solid rgba(255,255,255,0.06)" }}>
                <div className="flex items-center gap-2">
                  <Bookmark size={14} style={{ color: "var(--primary)" }} />
                  <h2 className="text-[13px] font-semibold" style={{ color: "#f5f5f7" }}>{S.memory}</h2>
                </div>
                <button onClick={() => setMemoryPanelOpen(false)} className="p-1 rounded hover:bg-white/5">
                  <XIcon size={14} style={{ color: "#86868B" }} />
                </button>
              </div>

              {/* Tabs */}
              <div className="flex px-5 pt-3 gap-1" style={{ borderBottom: "1px solid rgba(255,255,255,0.06)" }}>
                {(["global", "chat"] as const).map((tab) => (
                  <button
                    key={tab}
                    onClick={() => setMemoryTab(tab)}
                    className="px-3 py-1.5 rounded-t text-[11px] font-medium transition-colors"
                    style={{
                      background: memoryTab === tab ? "rgba(59,130,246,0.15)" : "transparent",
                      color: memoryTab === tab ? "var(--primary)" : "var(--muted-foreground)",
                      borderBottom: memoryTab === tab ? "2px solid var(--primary)" : "2px solid transparent",
                    }}
                  >
                    {tab === "global" ? S.globalMemory(memories.length) : S.chatMemory}
                  </button>
                ))}
              </div>

              {/* Tab: Kinh nghiệm (global) */}
              {memoryTab === "global" && (
                <>
                  <div className="px-5 py-3" style={{ borderBottom: "1px solid rgba(255,255,255,0.06)" }}>
                    <p className="text-[10px] mb-2" style={{ color: "#86868B" }}>
                      {S.memoryHint}
                    </p>
                    <div className="flex gap-2 items-start">
                      <textarea
                        value={newMemory}
                        onChange={(e) => setNewMemory(e.target.value)}
                        placeholder={S.memoryExamplePlaceholder}
                        rows={4}
                        className="flex-1 rounded-lg px-3 py-2 text-[12px] resize-y outline-none"
                        style={{ background: "#0f0f10", border: "1px solid rgba(255,255,255,0.08)", color: "#f5f5f7", minHeight: 72 }}
                      />
                      <button
                        onClick={addMemory}
                        disabled={!newMemory.trim()}
                        className="px-3 py-2 rounded-lg text-[11px] font-medium shrink-0"
                        style={{
                          background: newMemory.trim() ? "var(--primary)" : "rgba(255,255,255,0.04)",
                          color: newMemory.trim() ? "#fff" : "#52525b",
                          cursor: newMemory.trim() ? "pointer" : "not-allowed",
                        }}
                      >
                        Add
                      </button>
                    </div>
                  </div>
                  <div className="flex-1 overflow-y-auto scrollbar-hide px-3 py-2">
                    {memories.length === 0 ? (
                      <p className="text-center py-8 text-[11px]" style={{ color: "var(--muted-foreground)" }}>
                        Chưa có memory nào. Thêm thông tin trên để Ciel ghi nhớ.
                      </p>
                    ) : (
                      memories.map((m) => (
                        <div key={m.id} className="group flex items-start gap-2 px-3 py-2 rounded-lg hover:bg-white/5">
                          <Bookmark size={10} className="mt-1 shrink-0" style={{ color: "var(--primary)" }} />
                          <p className="flex-1 text-[12px] leading-relaxed" style={{ color: "#d1d1d6", whiteSpace: "pre-wrap" }}>{m.content}</p>
                          <button onClick={() => deleteMemory(m.id)} className="opacity-0 group-hover:opacity-100 p-1 rounded transition-opacity">
                            <Trash2 size={11} style={{ color: "#f87171" }} />
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </>
              )}

              {/* Tab: Chat này (per-chat, accordion) */}
              {memoryTab === "chat" && (() => {
                const noteChats = chats
                  .filter((c) => (c.messages && c.messages.length > 0) || (Array.isArray(c.notes) && c.notes.length > 0))
                  .sort((a, b) => {
                    if (a.id === activeChatId) return -1;
                    if (b.id === activeChatId) return 1;
                    return b.createdAt - a.createdAt;
                  })
                  .slice(0, 20);
                return (
                  <div className="flex-1 overflow-y-auto scrollbar-hide px-3 py-3">
                    {noteChats.length === 0 ? (
                      <p className="text-center py-8 text-[11px]" style={{ color: "var(--muted-foreground)" }}>
                        {S.noChatsForNotes}
                      </p>
                    ) : (
                      noteChats.map((chat) => {
                        const notes: string[] = Array.isArray(chat.notes) ? chat.notes : chat.notes ? [chat.notes as unknown as string] : [];
                        const isOpen = expandedChatNotes.has(chat.id);
                        const isActive = chat.id === activeChatId;
                        const questions = chat.messages.filter((m) => m.role === "user").slice(-10);
                        const noteInput = chatNoteInputs[chat.id] || "";
                        return (
                          <div key={chat.id} className="mb-2 rounded-lg overflow-hidden" style={{ border: "1px solid rgba(255,255,255,0.06)" }}>
                            <div
                              className="flex items-center justify-between px-3 py-2 cursor-pointer hover:bg-white/5"
                              onClick={() => toggleChatNoteExpand(chat.id)}
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                {isOpen ? <ChevronDown size={12} style={{ color: "#86868B" }} /> : <ChevronRight size={12} style={{ color: "#86868B" }} />}
                                <span className="text-[12px] truncate" style={{ color: "#f5f5f7" }}>{chat.title || S.newChat}</span>
                                {isActive && (
                                  <span className="text-[9px] px-1.5 py-0.5 rounded shrink-0" style={{ background: "rgba(59,130,246,0.15)", color: "var(--primary)" }}>
                                    {S.activeChatBadge}
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                <span className="text-[10px]" style={{ color: "var(--muted-foreground)" }}>{S.noteCount(notes.length)}</span>
                                <button
                                  onClick={(e) => { e.stopPropagation(); clearChatNotes(chat.id); }}
                                  className="p-1 rounded hover:bg-white/10"
                                  title={S.clearNotesTitle}
                                >
                                  <XIcon size={12} style={{ color: "#f87171" }} />
                                </button>
                              </div>
                            </div>
                            {isOpen && (
                              <div className="px-3 pb-3 pt-1" style={{ borderTop: "1px solid rgba(255,255,255,0.06)" }}>
                                <div className="mb-3">
                                  <p className="text-[10px] font-medium mb-1.5" style={{ color: "#86868B" }}>{S.chatConversation}</p>
                                  {questions.length === 0 ? (
                                    <p className="text-[11px]" style={{ color: "var(--muted-foreground)" }}>{S.noQuestionsYet}</p>
                                  ) : (
                                    <div className="flex flex-col gap-1">
                                      {questions.map((m) => (
                                        <p key={m.id} className="text-[11px] leading-relaxed truncate" style={{ color: "#a1a1a6" }}>• {m.content}</p>
                                      ))}
                                    </div>
                                  )}
                                </div>
                                <div>
                                  <p className="text-[10px] font-medium mb-1.5" style={{ color: "#86868B" }}>{S.chatNotes}</p>
                                  {notes.length === 0 ? (
                                    <p className="text-[11px] mb-2" style={{ color: "var(--muted-foreground)" }}>{S.noNotesYet}</p>
                                  ) : (
                                    notes.map((note, idx) => (
                                      <div key={idx} className="group flex items-start gap-2 px-2 py-1.5 rounded hover:bg-white/5">
                                        <Bookmark size={10} className="mt-0.5 shrink-0" style={{ color: "var(--primary)" }} />
                                        <p className="flex-1 text-[11px] leading-relaxed" style={{ color: "#d1d1d6", whiteSpace: "pre-wrap" }}>{note}</p>
                                        <button onClick={() => deleteChatNote(chat.id, idx)} className="opacity-0 group-hover:opacity-100 p-1 rounded transition-opacity">
                                          <Trash2 size={10} style={{ color: "#f87171" }} />
                                        </button>
                                      </div>
                                    ))
                                  )}
                                  <div className="flex gap-2 items-start mt-2">
                                    <textarea
                                      value={noteInput}
                                      onChange={(e) => setChatNoteInputs((prev) => ({ ...prev, [chat.id]: e.target.value }))}
                                      onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); addChatNote(chat.id, noteInput); } }}
                                      placeholder={S.addNotePlaceholder}
                                      rows={2}
                                      className="flex-1 rounded-lg px-2.5 py-1.5 text-[11px] resize-y outline-none"
                                      style={{ background: "#0f0f10", border: "1px solid rgba(255,255,255,0.08)", color: "#f5f5f7", minHeight: 44 }}
                                    />
                                    <button
                                      onClick={() => addChatNote(chat.id, noteInput)}
                                      disabled={!noteInput.trim()}
                                      className="px-2.5 py-1.5 rounded-lg text-[11px] font-medium shrink-0"
                                      style={{
                                        background: noteInput.trim() ? "var(--primary)" : "rgba(255,255,255,0.04)",
                                        color: noteInput.trim() ? "#fff" : "#52525b",
                                        cursor: noteInput.trim() ? "pointer" : "not-allowed",
                                      }}
                                    >
                                      {S.addBtn}
                                    </button>
                                  </div>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                );
              })()}
            </div>
          </div>
        )}

        {kbBrowserOpen && (
          <div
            className="fixed inset-0 z-[100] flex items-center justify-center"
            style={{ background: "rgba(0,0,0,0.6)", backdropFilter: "blur(4px)" }}
            onClick={() => { setKbBrowserOpen(false); setSelectedKbFolders(new Set()); }}
          >
            <div
              className="rounded-2xl flex flex-col"
              style={{ width: 680, maxHeight: "78vh", background: "#1c1c1e", border: "1px solid rgba(255,255,255,0.1)", boxShadow: "0 24px 64px rgba(0,0,0,0.6)" }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-5 py-4 flex items-center justify-between" style={{ borderBottom: "1px solid rgba(255,255,255,0.06)" }}>
                <div className="flex items-center gap-2">
                  <Database size={14} style={{ color: "#3B82F6" }} />
                  <h2 className="text-[13px] font-semibold" style={{ color: "#f5f5f7" }}>{S.knowledgeBase}</h2>
                  <span className="text-[10px]" style={{ color: "#86868B" }}>{S.kbBrowserCounts(kbDocs.length, folderGroups.filter((e) => e.name !== "default").length)}</span>
                </div>
                <button onClick={() => { setKbBrowserOpen(false); setSelectedKbFolders(new Set()); }} className="p-1 rounded hover:bg-white/5">
                  <XIcon size={14} style={{ color: "#86868B" }} />
                </button>
              </div>
              <div className="px-5 py-3 flex items-center gap-2" style={{ borderBottom: "1px solid rgba(255,255,255,0.06)" }}>
                <input
                  value={kbBrowserSearch}
                  onChange={(e) => setKbBrowserSearch(e.target.value)}
                  placeholder={S.searchFiles}
                  className="flex-1 rounded-lg px-3 py-2 text-[12px] outline-none"
                  style={{ background: "#0f0f10", border: "1px solid rgba(255,255,255,0.08)", color: "#f5f5f7" }}
                />
                {kbBrowserFolder && (
                  <button
                    onClick={() => setKbBrowserFolder(null)}
                    className="px-3 py-2 rounded-lg text-[11px]"
                    style={{ background: "rgba(255,255,255,0.04)", color: "#c7c7cc" }}
                  >
                    {S.backToAllFolders}
                  </button>
                )}
              </div>
              {selectedKbFolders.size > 0 && (
                <div className="px-5 py-2 flex items-center justify-between" style={{ background: "rgba(59,130,246,0.08)", borderBottom: "1px solid rgba(255,255,255,0.06)" }}>
                  <span className="text-[11px]" style={{ color: "#93c5fd" }}>{S.selectedCount(selectedKbFolders.size)}</span>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => setSelectedKbFolders(new Set())}
                      className="text-[11px] px-2 py-1 rounded-lg"
                      style={{ color: "#86868B" }}
                    >
                      {S.clearSelection}
                    </button>
                    <button
                      onClick={() => {
                        const names = Array.from(selectedKbFolders);
                        requestKbDelete(() => deleteFolderGroup(names));
                        setSelectedKbFolders(new Set());
                      }}
                      className="text-[11px] px-3 py-1.5 rounded-lg font-medium flex items-center gap-1.5"
                      style={{ background: "rgba(239,68,68,0.15)", color: "#f87171", border: "1px solid rgba(239,68,68,0.3)" }}
                    >
                      <Trash2 size={11} />
                      {S.deleteSelected}
                    </button>
                  </div>
                </div>
              )}
              <div className="flex-1 overflow-y-auto scrollbar-hide">
                {!kbBrowserFolder ? (
                  <div className="px-3 py-2">
                    {folderGroups.map((entry) => {
                      if (entry.kind === "flat") {
                        if (entry.name === "default") return null;
                        const matchCount = kbBrowserSearch
                          ? entry.files.filter((d) => d.source.toLowerCase().includes(kbBrowserSearch.toLowerCase())).length
                          : entry.files.length;
                        if (kbBrowserSearch && matchCount === 0) return null;
                        return renderKbBrowserFolderRow(entry.name, entry.name, entry.files, matchCount);
                      }
                      const childMatches = entry.children.map((c) => ({
                        ...c,
                        matchCount: kbBrowserSearch
                          ? c.files.filter((d) => d.source.toLowerCase().includes(kbBrowserSearch.toLowerCase())).length
                          : c.files.length,
                      }));
                      const totalMatch = childMatches.reduce((sum, c) => sum + c.matchCount, 0);
                      if (kbBrowserSearch && totalMatch === 0) return null;
                      const isGroupExpanded = expandedFolders.has(entry.name);
                      return (
                        <div key={entry.name}>
                          <div className="group/kbf flex items-center gap-2 px-3 py-2.5 rounded-lg hover:bg-white/5">
                            <button
                              onClick={() => setExpandedFolders((prev) => {
                                const next = new Set(prev);
                                next.has(entry.name) ? next.delete(entry.name) : next.add(entry.name);
                                return next;
                              })}
                              className="flex-shrink-0"
                              style={{ color: "#4a9eff" }}
                            >
                              {isGroupExpanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                            </button>
                            <FolderOpen size={14} style={{ color: "#fbbf24", flexShrink: 0 }} />
                            <span className="flex-1 text-left text-[12px] font-semibold truncate" style={{ color: "#f5f5f7" }}>{entry.name}</span>
                            <span className="text-[10px] shrink-0" style={{ color: "#86868B" }}>{S.filesCount(totalMatch)}</span>
                            {confirmingDelete === entry.name ? (
                              <div className="flex items-center gap-1 shrink-0">
                                <span className="text-[10px]" style={{ color: "#f87171" }}>{S.deleteFolderGroupConfirm}</span>
                                <button onClick={(e) => { e.stopPropagation(); setConfirmingDelete(null); requestKbDelete(() => deleteFolderGroup(entry.children.map((c) => c.fullName))); }} className="px-1.5 py-0.5 rounded text-[10px] font-medium" style={{ background: "rgba(239,68,68,0.15)", color: "#f87171", border: "1px solid rgba(239,68,68,0.3)" }}>{S.yes}</button>
                                <button onClick={(e) => { e.stopPropagation(); setConfirmingDelete(null); }} className="px-1.5 py-0.5 rounded text-[10px]" style={{ color: "#86868B", border: "1px solid rgba(255,255,255,0.1)" }}>✕</button>
                              </div>
                            ) : (
                              currentUser?.role === "admin" && (
                                <button
                                  onClick={(e) => { e.stopPropagation(); setConfirmingDelete(entry.name); }}
                                  className="p-1 rounded hover:bg-white/10 shrink-0 opacity-0 group-hover/kbf:opacity-100 transition-opacity"
                                  title={S.deleteEntireFolder} aria-label={S.deleteEntireFolder}
                                >
                                  <Trash2 size={11} style={{ color: "#86868B" }} />
                                </button>
                              )
                            )}
                          </div>
                          {isGroupExpanded && childMatches
                            .filter((c) => !kbBrowserSearch || c.matchCount > 0)
                            .map((c) => renderKbBrowserFolderRow(c.fullName, c.label, c.files, c.matchCount, true))}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="px-3 py-2">
                    {(folderMap[kbBrowserFolder] || [])
                      .filter((d) => !kbBrowserSearch || d.source.toLowerCase().includes(kbBrowserSearch.toLowerCase()))
                      .map((d) => {
                        const filename = d.source.split("/").pop()?.split("\\").pop() || d.source;
                        const broken = d.has_file === false;
                        return (
                          <div key={d.document_id} className="group/kbdoc flex items-center gap-2.5 px-3 py-2 rounded-lg hover:bg-white/5">
                            <FileType2 size={12} style={{ color: broken ? "#f59e0b" : "#86868B", flexShrink: 0 }} />
                            <span className="flex-1 text-[12px] truncate" style={{ color: broken ? "#d4b48a" : "#d1d1d6" }} title={filename + (broken ? ` (${S.fileMissing})` : "")}>
                              {filename}{broken && <span className="ml-1.5 text-[9px]" style={{ color: "#f59e0b" }}>· {S.noFile}</span>}
                            </span>
                            {d.sensitivity && SENSITIVITY_BADGE[d.sensitivity] && (
                              <span
                                className="text-[9px] font-medium px-1.5 py-0.5 rounded shrink-0"
                                style={{ color: SENSITIVITY_BADGE[d.sensitivity].color, background: SENSITIVITY_BADGE[d.sensitivity].bg }}
                              >
                                {SENSITIVITY_BADGE[d.sensitivity].label}
                              </span>
                            )}
                            <span className="text-[10px] shrink-0" style={{ color: "var(--muted-foreground)" }}>{S.chunksLabel(d.chunk_count)}</span>
                            {kbBrowserConfirmDeleteDoc === d.document_id ? (
                              <div className="flex items-center gap-1 shrink-0">
                                <span className="text-[10px]" style={{ color: "#f87171" }}>{S.deleteFolderConfirm}</span>
                                <button onClick={() => { setKbBrowserConfirmDeleteDoc(null); requestKbDelete(() => deleteKbDoc(d.document_id, filename)); }} className="px-1.5 py-0.5 rounded text-[10px] font-medium" style={{ background: "rgba(239,68,68,0.15)", color: "#f87171", border: "1px solid rgba(239,68,68,0.3)" }}>{S.yes}</button>
                                <button onClick={() => setKbBrowserConfirmDeleteDoc(null)} className="px-1.5 py-0.5 rounded text-[10px]" style={{ color: "#86868B", border: "1px solid rgba(255,255,255,0.1)" }}>✕</button>
                              </div>
                            ) : (
                              <div className="flex items-center gap-1 shrink-0 opacity-0 group-hover/kbdoc:opacity-100 transition-opacity">
                                {canActOnCollection(d.collection || kbBrowserFolder || "") && (
                                  <select
                                    value={d.sensitivity || "internal"}
                                    onChange={(e) => updateDocSensitivity(d.document_id, e.target.value)}
                                    className="text-[10px] rounded px-1 py-0.5 outline-none cursor-pointer"
                                    style={{ background: "rgba(255,255,255,0.06)", color: "#c7c7cc", border: "1px solid rgba(255,255,255,0.1)" }}
                                    title={S.sensitivityLabel}
                                  >
                                    <option value="public" style={{ background: "#1c1c1e", color: "#c7c7cc" }}>{S.sensitivityPublic}</option>
                                    <option value="internal" style={{ background: "#1c1c1e", color: "#c7c7cc" }}>{S.sensitivityInternal}</option>
                                    <option value="confidential" style={{ background: "#1c1c1e", color: "#c7c7cc" }}>{S.sensitivityConfidential}</option>
                                    <option value="secret" style={{ background: "#1c1c1e", color: "#c7c7cc" }}>{S.sensitivitySecret}</option>
                                  </select>
                                )}
                                {canActOnCollection(d.collection || kbBrowserFolder || "") && <select
                                  value=""
                                  onChange={(e) => { if (e.target.value) { moveDocument(d.document_id, e.target.value); setKbBrowserFolder(e.target.value); } }}
                                  className="text-[10px] rounded px-1 py-0.5 outline-none cursor-pointer"
                                  style={{ background: "rgba(255,255,255,0.06)", color: "#c7c7cc", border: "1px solid rgba(255,255,255,0.1)" }}
                                  title={S.moveToFolder} aria-label={S.moveToFolder}
                                >
                                  <option value="">{S.moveToPlaceholder}</option>
                                  {Object.keys(folderMap).filter((f) => f !== kbBrowserFolder && canActOnCollection(f)).map((f) => (
                                    <option key={f} value={f}>{f}</option>
                                  ))}
                                </select>}
                                {broken ? canActOnCollection(d.collection || kbBrowserFolder || "") && (
                                  <label className="px-2 py-1 rounded text-[10px] cursor-pointer" style={{ background: "rgba(245,158,11,0.18)", color: "#fcd34d" }}>
                                    {S.reupload}
                                    <input type="file" className="hidden" onChange={async (e) => {
                                      const f = e.target.files?.[0]; if (!f) return;
                                      const form = new FormData(); form.append("file", f);
                                      const r = await fetch(`/ingest/documents/${d.document_id}/relink`, { method: "POST", body: form });
                                      if (r.ok) { addToast(S.relinked(filename), "success"); loadKbDocs(); } else { addToast(S.reuploadFailed, "error"); }
                                      e.target.value = "";
                                    }} />
                                  </label>
                                ) : (
                                  <button onClick={() => setKbViewerDoc(d)} className="px-2 py-1 rounded text-[10px]" style={{ background: "rgba(59,130,246,0.18)", color: "#93c5fd" }}>{S.viewDocument}</button>
                                )}
                                {canActOnCollection(d.collection || kbBrowserFolder || "") ? (
                                  <button onClick={() => setKbBrowserConfirmDeleteDoc(d.document_id)} className="p-1 rounded hover:bg-white/10" title={S.deleteDocument} aria-label={S.deleteDocument}>
                                    <Trash2 size={11} style={{ color: "#86868B" }} />
                                  </button>
                                ) : (
                                  <button
                                    onClick={() => submitDeleteRequest(d.collection || kbBrowserFolder || "", d.document_id, filename)}
                                    className="p-1 rounded hover:bg-white/10"
                                    title={S.requestDeleteFile} aria-label={S.requestDeleteFile}
                                  >
                                    <Send size={11} style={{ color: "#86868B" }} />
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Document viewer modal */}
        {kbViewerDoc && (() => {
          const filename = kbViewerDoc.source.split("/").pop()?.split("\\").pop() || kbViewerDoc.source;
          const fileUrl = `/ingest/documents/${kbViewerDoc.document_id}/file`;
          const downloadFile = async () => {
            try {
              const res = await fetch(fileUrl);
              if (!res.ok) return;
              const blob = await res.blob();
              const a = document.createElement("a");
              a.href = URL.createObjectURL(blob);
              a.download = filename;
              a.click();
              URL.revokeObjectURL(a.href);
            } catch { /* ignore */ }
          };
          return (
            <div
              className="fixed inset-0 z-[200] flex items-center justify-center"
              style={{ background: "rgba(0,0,0,0.75)", backdropFilter: "blur(4px)" }}
              onClick={(e) => { if (e.target === e.currentTarget) setKbViewerDoc(null); }}
            >
              <div
                className="flex flex-col rounded-2xl overflow-hidden"
                style={{
                  width: "min(900px, 92vw)",
                  height: "min(700px, 90vh)",
                  background: "#1C1C1E",
                  border: "1px solid rgba(255,255,255,0.1)",
                  boxShadow: "0 32px 80px rgba(0,0,0,0.6)",
                }}
              >
                {/* Header */}
                <div className="flex items-center gap-3 px-5 py-3.5 shrink-0" style={{ borderBottom: "1px solid rgba(255,255,255,0.08)" }}>
                  <FileType2 size={15} style={{ color: "#86868B", flexShrink: 0 }} />
                  <span className="flex-1 text-[13px] font-medium truncate" style={{ color: "#f5f5f7" }} title={filename}>{filename}</span>
                  <button
                    onClick={downloadFile}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-medium transition-opacity"
                    style={{ background: "rgba(59,130,246,0.15)", color: "#93c5fd", border: "1px solid rgba(59,130,246,0.2)" }}
                  >
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                    Download
                  </button>
                  <button
                    onClick={() => setKbViewerDoc(null)}
                    className="w-7 h-7 flex items-center justify-center rounded-lg transition-colors"
                    style={{ color: "#86868B" }}
                  >
                    <X size={14} />
                  </button>
                </div>

                {/* Body */}
                <div className="flex-1 min-h-0 relative" style={{ background: "#111" }}>
                  {!kbViewerContent || kbViewerContent.kind === "loading" ? (
                    <div className="w-full h-full flex items-center justify-center">
                      <Loader size={20} className="animate-spin" style={{ color: "#86868B" }} />
                    </div>
                  ) : kbViewerContent.kind === "pdf" ? (
                    <iframe
                      src={`${kbViewerContent.url}#toolbar=1&navpanes=0&scrollbar=1${kbViewerDoc?.openAtPage ? `&page=${kbViewerDoc.openAtPage}` : ""}`}
                      className="w-full h-full border-0"
                      title={filename}
                    />
                  ) : kbViewerContent.kind === "image" ? (
                    <div className="w-full h-full flex items-center justify-center p-6">
                      <img src={kbViewerContent.url} alt={filename} className="max-w-full max-h-full object-contain rounded-lg" />
                    </div>
                  ) : kbViewerContent.kind === "html" ? (
                    <div
                      className="w-full h-full overflow-y-auto p-6 selectable-text kb-doc-preview"
                      style={{ background: "#fff", color: "#111" }}
                      dangerouslySetInnerHTML={{ __html: kbViewerContent.html }}
                    />
                  ) : kbViewerContent.kind === "text" ? (
                    <pre className="w-full h-full overflow-auto p-6 text-[12px] selectable-text" style={{ color: "#d1d1d6", whiteSpace: "pre-wrap" }}>
                      {kbViewerContent.text}
                    </pre>
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center gap-4">
                      <FileType2 size={48} style={{ color: "#3C3C3E" }} />
                      <div className="text-center">
                        <p className="text-[14px] font-medium" style={{ color: "#f5f5f7" }}>{filename}</p>
                        <p className="text-[12px] mt-1" style={{ color: "#86868B" }}>{S.cannotPreview}</p>
                      </div>
                      <button
                        onClick={downloadFile}
                        className="flex items-center gap-2 px-4 py-2 rounded-xl text-[13px] font-medium transition-opacity"
                        style={{ background: "rgba(59,130,246,0.2)", color: "#93c5fd", border: "1px solid rgba(59,130,246,0.25)" }}
                      >
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                        {S.downloadFile(filename)}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })()}

        {/* Messages area */}
        <div
          ref={messagesContainerRef}
          className={`flex-1 ${isEmpty ? "overflow-hidden" : "overflow-y-auto"} scrollbar-hide relative`}
          style={{ display: mode === "translate" ? "none" : undefined }}
          onScroll={(e) => {
            const el = e.currentTarget;
            const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
            const scrolled = distFromBottom > 120;
            userScrolledRef.current = scrolled;
            setShowScrollBtn(scrolled);
          }}
          onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
          onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragOver(false); }}
          onDrop={(e) => {
            e.preventDefault(); setDragOver(false);
            const files = Array.from(e.dataTransfer.files).filter((f) => /\.(pdf|png|jpg|jpeg|docx|xlsx)$/i.test(f.name));
            files.forEach(async (file) => {
              const form = new FormData();
              form.append("file", file); form.append("collection", "default");
              addToast(S.uploadingFile(file.name), "info");
              try {
                const res = await fetch("/ingest/upload", { method: "POST", body: form });
                if (!res.ok) { addToast(S.uploadFailed(file.name), "error"); return; }
                const data = await res.json();
                const job: UploadJob = { jobId: data.job_id, filename: file.name, status: "queued" };
                setUploadJobs((prev) => [job, ...prev]);
                pollJob(job.jobId, job.filename);
              } catch { addToast(S.uploadFailed(file.name), "error"); }
            });
          }}
        >
          {dragOver && (
            <div className="absolute inset-0 z-20 flex flex-col items-center justify-center animate-toast-in"
              style={{ background: "rgba(10,102,194,0.06)", border: "2px dashed rgba(59,130,246,0.4)", backdropFilter: "blur(4px)" }}>
              <Upload size={32} style={{ color: "#3B82F6", opacity: 0.7 }} />
              <p className="mt-3 text-sm font-medium" style={{ color: "#93c5fd" }}>{S.dropToIngest}</p>
            </div>
          )}
          {isEmpty ? (
            <EmptyState onSuggestion={(text) => sendMessage(text)} suggestions={suggestions} loadingSuggestions={loadingSuggestions} uiLang={uiLang} />
          ) : (
            <div className="max-w-[850px] mx-auto px-6 pt-8 pb-4">
              {messages.map((msg, idx) => (
                <ChatMessage
                  key={msg.id}
                  message={msg}
                  onSourceClick={handleSourceClick}
                  onOpenSource={(source) => { setActiveSource(source); setActiveSourceId(source.id); }}
                  activeSource={activeSourceId}
                  onFollowUp={(t) => sendMessage(t)}
                  uiLang={uiLang}
                  availableModels={availableModelsForRegenerate}
                  onRegenerate={
                    msg.role === "assistant" && messages[idx - 1]?.role === "user" && !isProcessing
                      ? (modelId?: string) => {
                          const prev = messages[idx - 1];
                          const drafts = draftsFromMarkers(prev.images);
                          if (prev.images?.length && drafts.length !== prev.images.length) {
                            addToast(S.imageAttachedReload, "error");
                            return;
                          }
                          sendMessage(prev.content, modelId, undefined, undefined, drafts);
                        }
                      : undefined
                  }
                  onSuggestWebSearch={
                    messages[idx - 1]?.role === "user" && !isProcessing
                      ? () => {
                          const prev = messages[idx - 1];
                          const drafts = draftsFromMarkers(prev.images);
                          if (prev.images?.length && drafts.length !== prev.images.length) {
                            addToast(S.imageAttachedReload, "error");
                            return;
                          }
                          sendMessage(prev.content, undefined, true, undefined, drafts);
                        }
                      : undefined
                  }
                  onFeedback={
                    msg.role === "assistant" && messages[idx - 1]?.role === "user"
                      ? (rating) => submitFeedback(msg.id, messages[idx - 1].content, msg.content, rating, msg.model, (msg.sources || []).map((s) => s.documentId).filter((d): d is string => !!d))
                      : undefined
                  }
                  onEdit={
                    msg.role === "user" && !isProcessing
                      ? (newContent: string) => editMessage(msg.id, newContent)
                      : undefined
                  }
                />
              ))}
              {isProcessing && <RAGProcessing step={processingStep} label={processingLabel} sources={readingSources} uiLang={uiLang} />}
              <div ref={messagesEndRef} />
            </div>
          )}
          <div className="sticky bottom-6 w-full h-0 overflow-visible pointer-events-none z-10">
            <button
              onClick={() => {
                userScrolledRef.current = false;
                setShowScrollBtn(false);
                messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
              }}
              className="absolute bottom-0 right-6 flex items-center justify-center pointer-events-auto"
              aria-label={S.scrollToBottom}
              title={S.scrollToBottom}
              style={{
                width: "36px",
                height: "36px",
                background: "rgba(28,28,30,0.9)",
                border: "1px solid rgba(255,255,255,0.12)",
                color: "#fff",
                opacity: showScrollBtn ? 1 : 0,
                pointerEvents: showScrollBtn ? "auto" : "none",
                borderRadius: "var(--radius-control)",
              }}
            >
              <ArrowDown size={18} />
            </button>
          </div>
        </div>

        {/* Input area */}
        <div
          className="shrink-0 px-6 pb-4 pt-2"
          style={{
            background: "var(--background)",
            display: mode === "translate" ? "none" : undefined,
          }}
        >
          <div className="max-w-[850px] mx-auto">
            {browsePreview && (
              <div
                className="flex items-center gap-2 mb-2 px-3 py-1.5 rounded-xl text-xs"
                style={{ background: "rgba(10,102,194,0.12)", border: "1px solid rgba(10,102,194,0.25)", color: "#8BB8E8" }}
              >
                {isBrowsing ? (
                  <span style={{ animation: "spin 1s linear infinite", display: "inline-block" }}>⏳</span>
                ) : (
                  <span>📄</span>
                )}
                <span className="font-medium">{isBrowsing ? "Đang đọc..." : "Đang đọc:"}</span>
                <span style={{ color: "#A8C8F0" }}>{browsePreview.domain}</span>
                <span className="truncate opacity-60" style={{ maxWidth: 260 }}>{browsePreview.url}</span>
              </div>
            )}
            <ContextBar
              scope={chatScope}
              collections={[
                ...Object.entries(folderMap)
                  .filter(([name]) => name !== "default")
                  .map(([name, docs]) => ({ name, doc_count: docs.length }))
                  .sort((a, b) => a.name.localeCompare(b.name)),
                ...pendingFolders
                  .filter((pf) => !folderMap[pf])
                  .map((pf) => ({ name: pf, doc_count: 0 })),
              ]}
              hybridMode={hybridMode}
              totalDocs={kbDocs.length}
              onScopeChange={(s) => { setChatScope(s); fetchSuggestions(s, uiLang); }}
              onHybridChange={(h) => { setHybridMode(h); localStorage.setItem("chatrag_hybrid", String(h)); }}
              effort={effortMode}
              onEffortChange={(e) => { setEffortMode(e); localStorage.setItem("chatrag_effort", e); }}
              uiLang={uiLang}
            />
            {(pendingImages.length > 0 || visionWarning || imageError) && (
              <div className="mb-2 flex flex-col gap-2">
                {pendingImages.length > 0 && (
                  <>
                    <p className="text-[11px]" style={{ color: "var(--muted-foreground)" }}>{S.imageHint}</p>
                    <ChatImageStrip
                      images={pendingImages}
                      onRemove={(id) => setPendingImages((prev) => prev.filter((img) => img.id !== id))}
                      removeLabel={S.removeImage}
                      attachedLabel={S.imageAttached}
                      missingPreviewLabel={S.imageAttachedReload}
                    />
                  </>
                )}
                {visionWarning && (
                  <p className="text-[12px]" style={{ color: "#fbbf24" }}>{visionWarning}</p>
                )}
                {imageError && (
                  <p className="text-[12px]" style={{ color: "#f87171" }}>{imageError}</p>
                )}
              </div>
            )}
            {composerDragOver && (
              <p className="mb-2 text-[12px]" style={{ color: "var(--text-secondary)" }}>{S.dropImageToAsk}</p>
            )}
            <div
              className="composer-shell flex flex-col gap-2 px-4 py-3"
              data-focused={inputFocused ? "true" : "false"}
              data-web={webSearchMode ? "true" : "false"}
              onDragOver={(e) => {
                if (![...e.dataTransfer.types].includes("Files")) return;
                e.preventDefault();
                e.stopPropagation();
                setComposerDragOver(true);
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node)) setComposerDragOver(false);
              }}
              onDrop={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setComposerDragOver(false);
                attachChatImages(imageFilesFromList(e.dataTransfer.files));
              }}
            >
            <div className="flex items-end gap-3 max-md:flex-wrap max-md:gap-2">
              <input
                ref={chatFileInputRef}
                type="file"
                accept=".pdf,.png,.jpg,.jpeg,.docx,.xlsx"
                multiple
                className="hidden"
                onChange={(e) => {
                  const files = Array.from(e.target.files || []);
                  files.forEach(async (file) => {
                    const form = new FormData();
                    form.append("file", file); form.append("collection", "default");
                    addToast(S.uploadingFile(file.name), "info");
                    try {
                      const res = await fetch("/ingest/upload", { method: "POST", body: form });
                      if (!res.ok) { addToast(S.uploadFailed(file.name), "error"); return; }
                      const data = await res.json();
                      const job: UploadJob = { jobId: data.job_id, filename: file.name, status: "queued" };
                      setUploadJobs((prev) => [job, ...prev]);
                      pollJob(job.jobId, job.filename);
                    } catch { addToast(S.uploadFailed(file.name), "error"); }
                  });
                  e.target.value = "";
                }}
              />
              <div className="relative shrink-0" ref={templateMenuRef}>
                <button
                  type="button"
                  className="ui-icon-btn w-8 h-8"
                  title={S.promptTemplatesBtn}
                  aria-label={S.promptTemplatesBtn}
                  aria-expanded={templateMenuOpen}
                  onClick={() => setTemplateMenuOpen((v) => !v)}
                  style={templateMenuOpen ? { color: "var(--primary)" } : undefined}
                >
                  <LayoutTemplate size={16} />
                </button>
                {templateMenuOpen && (
                  <div
                    className="absolute left-0 bottom-full mb-2 rounded-xl overflow-hidden z-50 py-1 scrollbar-thin"
                    style={{ minWidth: 240, maxHeight: 320, overflowY: "auto", background: "#1c1c1e", border: "1px solid rgba(255,255,255,0.1)", boxShadow: "0 8px 32px rgba(0,0,0,0.5)" }}
                  >
                    <div className="px-3 py-2" style={{ borderBottom: "1px solid rgba(255,255,255,0.04)" }}>
                      <p className="text-[9px] font-semibold tracking-wider uppercase" style={{ color: "var(--muted-foreground)" }}>{S.promptTemplatesHeader}</p>
                    </div>
                    {promptTemplates.length > 6 && (
                      <div className="px-2 pt-1.5 pb-1">
                        <div className="relative">
                          <Search size={11} className="absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" style={{ color: "var(--muted-foreground)" }} />
                          <input
                            value={templateSearch}
                            onChange={(e) => setTemplateSearch(e.target.value)}
                            placeholder={S.templateSearchPlaceholder}
                            className="w-full pl-6 pr-2 py-1.5 rounded-lg text-[11px] outline-none"
                            style={{ background: "#0f0f10", border: "1px solid rgba(255,255,255,0.08)", color: "#f5f5f7" }}
                          />
                        </div>
                      </div>
                    )}
                    {visibleTemplates.length === 0 && (
                      <p className="px-3 py-3 text-[10px] text-center" style={{ color: "var(--muted-foreground)" }}>{S.templateNoResults}</p>
                    )}
                    {visibleTemplates.map((t) => (
                      <div key={t.id} className="group/tpl flex items-center px-1">
                        <button
                          onClick={() => applyTemplate(t)}
                          className="flex-1 text-left px-2 py-2 text-[11px] rounded-lg transition-colors truncate"
                          style={{ color: "#c7c7cc" }}
                         
                         
                        >
                          {t.name}
                        </button>
                        <button
                          onClick={() => applyTemplate(t, true)}
                          title={S.useAndSendTitle}
                          className="p-1.5 rounded opacity-0 group-hover/tpl:opacity-100 transition-opacity"
                        >
                          <ArrowUp size={10} style={{ color: "#60a5fa" }} />
                        </button>
                        <button
                          onClick={() => togglePinTemplate(t.id)}
                          title={t.pinned ? S.unpinTemplateTitle : S.pinTemplateTitle}
                          className={`p-1.5 rounded transition-opacity ${t.pinned ? "opacity-100" : "opacity-0 group-hover/tpl:opacity-100"}`}
                        >
                          <Star size={10} style={{ color: t.pinned ? "#f5a623" : "#86868B" }} fill={t.pinned ? "#f5a623" : "none"} />
                        </button>
                        <button
                          onClick={() => startEditTemplate(t)}
                          title={S.editTemplateTitle}
                          className="p-1.5 rounded opacity-0 group-hover/tpl:opacity-100 transition-opacity"
                        >
                          <Pencil size={10} style={{ color: "#86868B" }} />
                        </button>
                        <button
                          onClick={() => deleteTemplate(t.id)}
                          title={S.deleteTemplateTitle}
                          className="p-1.5 rounded opacity-0 group-hover/tpl:opacity-100 transition-opacity"
                        >
                          <XIcon size={10} style={{ color: "#f87171" }} />
                        </button>
                      </div>
                    ))}
                    <div className="px-1 pt-1" style={{ borderTop: "1px solid rgba(255,255,255,0.04)" }}>
                      {addingTemplate ? (
                        <div className="p-2 flex flex-col gap-1.5">
                          <input
                            autoFocus
                            value={newTemplateName}
                            onChange={(e) => setNewTemplateName(e.target.value)}
                            placeholder={S.templateNamePlaceholder}
                            className="px-2 py-1.5 rounded-lg text-[11px] outline-none"
                            style={{ background: "#0f0f10", border: "1px solid rgba(255,255,255,0.08)", color: "#f5f5f7" }}
                          />
                          <textarea
                            value={newTemplatePrompt}
                            onChange={(e) => setNewTemplatePrompt(e.target.value)}
                            placeholder={S.templatePromptPlaceholder}
                            rows={2}
                            className="px-2 py-1.5 rounded-lg text-[11px] outline-none resize-none"
                            style={{ background: "#0f0f10", border: "1px solid rgba(255,255,255,0.08)", color: "#f5f5f7" }}
                          />
                          <p className="px-0.5 text-[9px] leading-snug select-none" style={{ color: "rgba(134,134,139,0.6)" }}>{S.templatePlaceholderHint}</p>
                          <div className="flex gap-1.5">
                            <button
                              onClick={addTemplate}
                              disabled={!newTemplateName.trim() || !newTemplatePrompt.trim()}
                              className="flex-1 py-1.5 rounded-lg text-[10px] font-medium"
                              style={{
                                background: newTemplateName.trim() && newTemplatePrompt.trim() ? "var(--primary)" : "rgba(255,255,255,0.04)",
                                color: newTemplateName.trim() && newTemplatePrompt.trim() ? "#fff" : "#52525b",
                              }}
                            >
                              {S.saveBtn}
                            </button>
                            <button
                              onClick={() => { setAddingTemplate(false); setEditingTemplateId(null); setNewTemplateName(""); setNewTemplatePrompt(""); }}
                              className="flex-1 py-1.5 rounded-lg text-[10px] font-medium"
                              style={{ background: "rgba(255,255,255,0.04)", color: "#c7c7cc" }}
                            >
                              {S.cancel}
                            </button>
                          </div>
                        </div>
                      ) : (
                        <button
                          onClick={() => setAddingTemplate(true)}
                          className="w-full flex items-center gap-1.5 px-2 py-2 text-[11px] rounded-lg transition-colors"
                          style={{ color: "rgba(134,134,139,0.7)" }}
                         
                         
                        >
                          <Plus size={11} />
                          {S.addTemplateBtn}
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
              <button
                type="button"
                className="ui-icon-btn shrink-0 w-8 h-8"
                title={webSearchMode ? S.webSearchOn : S.webSearchOff}
                aria-label={webSearchMode ? S.webSearchOn : S.webSearchOff}
                aria-pressed={webSearchMode}
                onClick={() => setWebSearchMode((v) => !v)}
                style={{
                  color: webSearchMode ? "var(--primary)" : "var(--muted-foreground)",
                  border: webSearchMode ? "1px solid var(--primary)" : "1px solid transparent",
                }}
              >
                <Globe size={16} />
              </button>
              <button
                type="button"
                className="ui-icon-btn shrink-0 w-8 h-8"
                title={S.attachFile}
                aria-label={S.attachFile}
                onClick={() => chatFileInputRef.current?.click()}
              >
                <Paperclip size={16} />
              </button>
              <input
                ref={chatImageInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
                multiple
                className="hidden"
                onChange={(e) => {
                  attachChatImages(imageFilesFromList(e.target.files || []));
                  e.target.value = "";
                }}
              />
              <button
                type="button"
                className="ui-icon-btn shrink-0 w-8 h-8"
                title={S.attachImage}
                aria-label={S.attachImage}
                onClick={() => chatImageInputRef.current?.click()}
              >
                <ImageIcon size={16} />
              </button>

              <textarea
                ref={textareaRef}
                rows={1}
                value={input}
                onChange={(e) => {
                  setInput(e.target.value);
                  autoResize();
                }}
                onFocus={() => setInputFocused(true)}
                onBlur={() => setInputFocused(false)}
                onPaste={(e) => {
                  const files = filesFromClipboard(e.clipboardData?.items);
                  if (!files.length) return;
                  e.preventDefault();
                  attachChatImages(files);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    sendMessage();
                  }
                }}
                placeholder={webSearchMode ? S.webPlaceholder : S.chatPlaceholder}
                className="flex-1 bg-transparent resize-none outline-none text-sm leading-relaxed py-[5px] scrollbar-thin max-md:order-first max-md:basis-full"
                style={{
                  color: "#F5F5F7",
                  caretColor: "#3B82F6",
                  maxHeight: "160px",
                  overflowY: "auto",
                  fontFamily: "inherit",
                }}
              />

              {(isProcessing || isStreaming) ? (
                <button
                  type="button"
                  onClick={stopGeneration}
                  className="composer-stop shrink-0 h-8 px-2 flex items-center justify-center gap-1 max-md:ml-auto"
                  title={S.stopBtn}
                  aria-label={S.stopBtn}
                >
                  <Square size={11} fill="currentColor" />
                  <span className="text-[11px] font-medium">{S.stopBtn}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => sendMessage()}
                  disabled={!input.trim() && pendingImages.length === 0}
                  className="composer-send shrink-0 w-8 h-8 flex items-center justify-center max-md:ml-auto"
                  aria-label={S.sendMessage}
                  title={S.sendMessage}
                >
                  <ArrowUp size={14} strokeWidth={2.5} />
                </button>
              )}
            </div>
            </div>

            <p className="text-center text-[11px] mt-2.5 select-none" style={{ color: "var(--muted-foreground)" }}>
              {S.disclaimer}{" "}
              <span>|</span>{" "}
              {S.copyright}
            </p>
          </div>
        </div>
      </div>

      {/* Source Panel */}
      {activeSource && (
        <SourcePanel
          source={activeSource}
          uiLang={uiLang}
          onClose={() => {
            setActiveSource(null);
            setActiveSourceId(null);
          }}
          onOpenDoc={(title) => {
            // Scroll KB section into view and highlight the doc
            setTimeout(() => kbSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
            // Expand all folders to find the doc
            setExpandedFolders(new Set(collections.map((c) => c.name).concat(["default"])));
          }}
          onViewInApp={(doc) => setKbViewerDoc(doc as KBDocument)}
        />
      )}

      {deletingChatId && (
        <div
          className="fixed inset-0 z-[200] flex items-center justify-center"
          style={{ background: "rgba(0,0,0,0.65)", backdropFilter: "blur(4px)" }}
          onClick={() => setDeletingChatId(null)}
        >
          <div
            className="rounded-2xl p-5 flex flex-col gap-4"
            style={{ width: 320, background: "#1c1c1e", border: "1px solid rgba(255,255,255,0.1)", boxShadow: "0 24px 64px rgba(0,0,0,0.7)" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0" style={{ background: "rgba(239,68,68,0.15)" }}>
                <Trash2 size={16} style={{ color: "#f87171" }} />
              </div>
              <div>
                <p className="text-[13px] font-semibold" style={{ color: "#f5f5f7" }}>{S.deleteConfirmTitle}</p>
                <p className="text-[11px] mt-1 leading-relaxed" style={{ color: "#86868B" }}>{S.deleteConfirmDesc}</p>
              </div>
            </div>
            <div className="flex gap-2 justify-end">
              <button
                onClick={() => setDeletingChatId(null)}
                className="px-4 py-2 rounded-xl text-[12px] font-medium transition-opacity"
                style={{ background: "rgba(255,255,255,0.06)", color: "#c7c7cc" }}
              >
                {S.cancelBtn}
              </button>
              <button
                onClick={() => { deleteChat(deletingChatId); setDeletingChatId(null); }}
                className="px-4 py-2 rounded-xl text-[12px] font-medium transition-opacity"
                style={{ background: "#ef4444", color: "#fff" }}
              >
                {S.deleteBtn}
              </button>
            </div>
          </div>
        </div>
      )}

      {bulkDeletingChats && (
        <div
          className="fixed inset-0 z-[200] flex items-center justify-center"
          style={{ background: "rgba(0,0,0,0.65)", backdropFilter: "blur(4px)" }}
          onClick={() => setBulkDeletingChats(false)}
        >
          <div
            className="rounded-2xl p-5 flex flex-col gap-4"
            style={{ width: 320, background: "#1c1c1e", border: "1px solid rgba(255,255,255,0.1)", boxShadow: "0 24px 64px rgba(0,0,0,0.7)" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0" style={{ background: "rgba(239,68,68,0.15)" }}>
                <Trash2 size={16} style={{ color: "#f87171" }} />
              </div>
              <div>
                <p className="text-[13px] font-semibold" style={{ color: "#f5f5f7" }}>{S.deleteConfirmTitle}</p>
                <p className="text-[11px] mt-1 leading-relaxed" style={{ color: "#86868B" }}>{selectedChatIds.size} cuộc trò chuyện sẽ bị xóa vĩnh viễn.</p>
              </div>
            </div>
            <div className="flex gap-2 justify-end">
              <button
                onClick={() => setBulkDeletingChats(false)}
                className="px-4 py-2 rounded-xl text-[12px] font-medium transition-opacity"
                style={{ background: "rgba(255,255,255,0.06)", color: "#c7c7cc" }}
              >
                {S.cancelBtn}
              </button>
              <button
                onClick={() => {
                  deleteChats(selectedChatIds);
                  setSelectedChatIds(new Set());
                  setBulkDeletingChats(false);
                  setChatSelectMode(false);
                }}
                className="px-4 py-2 rounded-xl text-[12px] font-medium transition-opacity"
                style={{ background: "#ef4444", color: "#fff" }}
              >
                {S.deleteBtn}
              </button>
            </div>
          </div>
        </div>
      )}

      {clearDataConfirmOpen && (
        <div
          className="fixed inset-0 z-[200] flex items-center justify-center"
          style={{ background: "rgba(0,0,0,0.65)", backdropFilter: "blur(4px)" }}
          onClick={() => setClearDataConfirmOpen(false)}
        >
          <form
            onSubmit={(e) => { e.preventDefault(); handleConfirmClearData(); }}
            className="rounded-2xl p-5 flex flex-col gap-4"
            style={{ width: 340, background: "#1c1c1e", border: "1px solid rgba(255,255,255,0.1)", boxShadow: "0 24px 64px rgba(0,0,0,0.7)" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0" style={{ background: "rgba(239,68,68,0.15)" }}>
                <Trash2 size={16} style={{ color: "#f87171" }} />
              </div>
              <div>
                <p className="text-[13px] font-semibold" style={{ color: "#f5f5f7" }}>{S.clearDataConfirmTitle}</p>
                <p className="text-[11px] mt-1 leading-relaxed" style={{ color: "#86868B" }}>{S.clearDataConfirmDesc}</p>
              </div>
            </div>
            <input
              type="password"
              autoFocus
              value={clearDataPassword}
              onChange={(e) => { setClearDataPassword(e.target.value); setClearDataError(""); }}
              placeholder={S.clearDataPasswordPlaceholder}
              className="w-full text-[12.5px] rounded-xl px-3.5 py-2.5 outline-none"
              style={{ background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.1)", color: "#F5F5F7" }}
            />
            {clearDataError && (
              <p className="text-[11px] -mt-2" style={{ color: "#f87171" }}>{clearDataError}</p>
            )}
            <div className="flex gap-2 justify-end">
              <button
                type="button"
                onClick={() => setClearDataConfirmOpen(false)}
                className="px-4 py-2 rounded-xl text-[12px] font-medium transition-opacity"
                style={{ background: "rgba(255,255,255,0.06)", color: "#c7c7cc" }}
              >
                {S.cancelBtn}
              </button>
              <button
                type="submit"
                disabled={!clearDataPassword.trim() || clearDataVerifying}
                className="px-4 py-2 rounded-xl text-[12px] font-medium transition-opacity"
                style={{
                  background: clearDataPassword.trim() && !clearDataVerifying ? "#ef4444" : "rgba(239,68,68,0.3)",
                  color: "#fff",
                  cursor: clearDataPassword.trim() && !clearDataVerifying ? "pointer" : "not-allowed",
                }}
              >
                {S.clearDataConfirmBtn}
              </button>
            </div>
          </form>
        </div>
      )}

      {kbDeleteAction && (
        <div
          className="fixed inset-0 z-[200] flex items-center justify-center"
          style={{ background: "rgba(0,0,0,0.65)", backdropFilter: "blur(4px)" }}
          onClick={() => setKbDeleteAction(null)}
        >
          <form
            onSubmit={(e) => { e.preventDefault(); handleConfirmKbDelete(); }}
            className="rounded-2xl p-5 flex flex-col gap-4"
            style={{ width: 340, background: "#1c1c1e", border: "1px solid rgba(255,255,255,0.1)", boxShadow: "0 24px 64px rgba(0,0,0,0.7)" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0" style={{ background: "rgba(239,68,68,0.15)" }}>
                <Trash2 size={16} style={{ color: "#f87171" }} />
              </div>
              <div>
                <p className="text-[13px] font-semibold" style={{ color: "#f5f5f7" }}>{S.kbDeleteConfirmTitle}</p>
                <p className="text-[11px] mt-1 leading-relaxed" style={{ color: "#86868B" }}>{S.kbDeleteConfirmDesc}</p>
              </div>
            </div>
            <input
              type="password"
              autoFocus
              value={kbDeletePassword}
              onChange={(e) => { setKbDeletePassword(e.target.value); setKbDeleteError(""); }}
              placeholder={S.clearDataPasswordPlaceholder}
              className="w-full text-[12.5px] rounded-xl px-3.5 py-2.5 outline-none"
              style={{ background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.1)", color: "#F5F5F7" }}
            />
            {kbDeleteError && (
              <p className="text-[11px] -mt-2" style={{ color: "#f87171" }}>{kbDeleteError}</p>
            )}
            <div className="flex gap-2 justify-end">
              <button
                type="button"
                onClick={() => setKbDeleteAction(null)}
                className="px-4 py-2 rounded-xl text-[12px] font-medium transition-opacity"
                style={{ background: "rgba(255,255,255,0.06)", color: "#c7c7cc" }}
              >
                {S.cancelBtn}
              </button>
              <button
                type="submit"
                disabled={!kbDeletePassword.trim() || kbDeleteVerifying}
                className="px-4 py-2 rounded-xl text-[12px] font-medium transition-opacity"
                style={{
                  background: kbDeletePassword.trim() && !kbDeleteVerifying ? "#ef4444" : "rgba(239,68,68,0.3)",
                  color: "#fff",
                  cursor: kbDeletePassword.trim() && !kbDeleteVerifying ? "pointer" : "not-allowed",
                }}
              >
                {S.kbDeleteConfirmBtn}
              </button>
            </div>
          </form>
        </div>
      )}

      {addingFolder && (
        <div
          className="fixed inset-0 z-[200] flex items-center justify-center"
          style={{ background: "rgba(0,0,0,0.65)", backdropFilter: "blur(4px)" }}
          onClick={() => { setAddingFolder(false); setNewFolderName(""); }}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const name = newFolderName.trim();
              if (!name) return;
              if (!collections.some((c) => c.name === name) && !pendingFolders.includes(name)) {
                setPendingFolders((prev) => [...prev, name]);
                setExpandedFolders((prev) => new Set([...prev, name]));
              }
              setKbFilter(name);
              setAddingFolder(false);
              setNewFolderName("");
            }}
            className="rounded-2xl p-5 flex flex-col gap-4"
            style={{ width: 320, background: "#1c1c1e", border: "1px solid rgba(255,255,255,0.1)", boxShadow: "0 24px 64px rgba(0,0,0,0.7)" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0" style={{ background: "rgba(59,130,246,0.15)" }}>
                <FolderOpen size={16} style={{ color: "#93c5fd" }} />
              </div>
              <div>
                <p className="text-[13px] font-semibold" style={{ color: "#f5f5f7" }}>{S.newFolder}</p>
              </div>
            </div>
            <input
              autoFocus
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Escape") { setAddingFolder(false); setNewFolderName(""); } }}
              placeholder={S.folderNamePrompt}
              className="w-full text-[12.5px] rounded-xl px-3.5 py-2.5 outline-none"
              style={{ background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.1)", color: "#F5F5F7" }}
            />
            <div className="flex gap-2 justify-end">
              <button
                type="button"
                onClick={() => { setAddingFolder(false); setNewFolderName(""); }}
                className="px-4 py-2 rounded-xl text-[12px] font-medium transition-opacity"
                style={{ background: "rgba(255,255,255,0.06)", color: "#c7c7cc" }}
              >
                {S.cancelBtn}
              </button>
              <button
                type="submit"
                disabled={!newFolderName.trim()}
                className="px-4 py-2 rounded-xl text-[12px] font-medium transition-opacity"
                style={{
                  background: newFolderName.trim() ? "#3B82F6" : "rgba(59,130,246,0.3)",
                  color: "#fff",
                  cursor: newFolderName.trim() ? "pointer" : "not-allowed",
                }}
              >
                OK
              </button>
            </div>
          </form>
        </div>
      )}

      {renameRequestTarget && (
        <div
          className="fixed inset-0 z-[200] flex items-center justify-center"
          style={{ background: "rgba(0,0,0,0.65)", backdropFilter: "blur(4px)" }}
          onClick={() => { setRenameRequestTarget(null); setRenameRequestNewName(""); }}
        >
          <form
            onSubmit={(e) => { e.preventDefault(); submitRenameRequest(); }}
            className="rounded-2xl p-5 flex flex-col gap-4"
            style={{ width: 340, background: "#1c1c1e", border: "1px solid rgba(255,255,255,0.1)", boxShadow: "0 24px 64px rgba(0,0,0,0.7)" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0" style={{ background: "rgba(59,130,246,0.15)" }}>
                <Send size={16} style={{ color: "#93c5fd" }} />
              </div>
              <div>
                <p className="text-[13px] font-semibold" style={{ color: "#f5f5f7" }}>{S.renameRequestTitle(renameRequestTarget.displayName)}</p>
                <p className="text-[11px] mt-1 leading-relaxed" style={{ color: "#86868B" }}>{S.renameRequestHint}</p>
              </div>
            </div>
            <input
              autoFocus
              value={renameRequestNewName}
              onChange={(e) => setRenameRequestNewName(e.target.value)}
              onFocus={(e) => e.target.select()}
              placeholder={S.newNamePlaceholder}
              className="w-full text-[12.5px] rounded-xl px-3.5 py-2.5 outline-none"
              style={{ background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.1)", color: "#F5F5F7" }}
            />
            <div className="flex gap-2 justify-end">
              <button
                type="button"
                onClick={() => { setRenameRequestTarget(null); setRenameRequestNewName(""); }}
                className="px-4 py-2 rounded-xl text-[12px] font-medium transition-opacity"
                style={{ background: "rgba(255,255,255,0.06)", color: "#c7c7cc" }}
              >
                {S.cancelBtn}
              </button>
              <button
                type="submit"
                disabled={!renameRequestNewName.trim() || renameRequestSubmitting}
                className="px-4 py-2 rounded-xl text-[12px] font-medium transition-opacity"
                style={{
                  background: renameRequestNewName.trim() && !renameRequestSubmitting ? "#3B82F6" : "rgba(59,130,246,0.3)",
                  color: "#fff",
                  cursor: renameRequestNewName.trim() && !renameRequestSubmitting ? "pointer" : "not-allowed",
                }}
              >
                {S.sendRequestBtn}
              </button>
            </div>
          </form>
        </div>
      )}

      {renameRequestsOpen && (
        <div
          className="fixed inset-0 z-[200] flex items-center justify-center"
          style={{ background: "rgba(0,0,0,0.65)", backdropFilter: "blur(4px)" }}
          onClick={() => setRenameRequestsOpen(false)}
        >
          <div
            className="rounded-2xl flex flex-col"
            style={{ width: 420, maxHeight: "70vh", background: "#1c1c1e", border: "1px solid rgba(255,255,255,0.1)", boxShadow: "0 24px 64px rgba(0,0,0,0.7)" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 flex items-center justify-between" style={{ borderBottom: "1px solid rgba(255,255,255,0.06)" }}>
              <div className="flex items-center gap-2">
                <Inbox size={14} style={{ color: "#3B82F6" }} />
                <h2 className="text-[13px] font-semibold" style={{ color: "#f5f5f7" }}>{S.pendingRequests}</h2>
              </div>
              <button onClick={() => setRenameRequestsOpen(false)} className="p-1 rounded hover:bg-white/5">
                <XIcon size={14} style={{ color: "#86868B" }} />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto scrollbar-hide px-4 py-3 flex flex-col gap-2">
              {renameRequestsLoading ? (
                <p className="text-[11px] text-center py-4" style={{ color: "#86868B" }}>...</p>
              ) : renameRequests.length === 0 ? (
                <p className="text-[11px] text-center py-4" style={{ color: "#86868B" }}>{S.noRequests}</p>
              ) : (
                renameRequests.map((r) => (
                  <div key={r.id} className="rounded-xl p-3 flex flex-col gap-1.5" style={{ background: "rgba(255,255,255,0.03)" }}>
                    {r.request_type === "rename" ? (
                      <div className="flex items-center gap-1.5 text-[11px]" style={{ color: "#c7c7cc" }}>
                        <Pencil size={10} style={{ flexShrink: 0, color: "#86868B" }} />
                        <span className="truncate">{r.collection.split("/").pop()}</span>
                        <ArrowRight size={10} style={{ flexShrink: 0, color: "#86868B" }} />
                        <span className="truncate font-medium" style={{ color: "#f5f5f7" }}>{r.new_name}</span>
                      </div>
                    ) : r.request_type === "delete" ? (
                      <div className="flex items-center gap-1.5 text-[11px]" style={{ color: "#c7c7cc" }}>
                        <Trash2 size={10} style={{ flexShrink: 0, color: "#f87171" }} />
                        <span className="truncate">{r.document_id ? S.deleteDocRequest : S.deleteFolderRequest}</span>
                        <span className="truncate font-medium" style={{ color: "#f5f5f7" }}>{r.filename || r.collection.split("/").pop()}</span>
                      </div>
                    ) : (
                      <div className="flex items-center gap-1.5 text-[11px]" style={{ color: "#c7c7cc" }}>
                        <Plus size={10} style={{ flexShrink: 0, color: "#4ade80" }} />
                        <span className="truncate">{S.addDocRequest}</span>
                        <span className="truncate font-medium" style={{ color: "#f5f5f7" }}>{r.filename}</span>
                      </div>
                    )}
                    <p className="text-[9px]" style={{ color: "var(--muted-foreground)" }}>{r.collection}</p>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px]" style={{ color: "#86868B" }}>{r.requester_email}</span>
                      {r.status === "pending" && (
                        <span className="flex items-center gap-1 text-[10px] font-medium" style={{ color: "#fbbf24" }}>
                          <Clock size={10} /> {S.pendingStatus}
                        </span>
                      )}
                      {r.status === "approved" && (
                        <span className="flex items-center gap-1 text-[10px] font-medium" style={{ color: "#4ade80" }}>
                          <CheckCircle size={10} /> {S.approvedStatus}
                        </span>
                      )}
                      {r.status === "rejected" && (
                        <span className="flex items-center gap-1 text-[10px] font-medium" style={{ color: "#f87171" }}>
                          <XIcon size={10} /> {S.rejectedStatus}
                        </span>
                      )}
                    </div>
                    {r.status === "rejected" && r.reason && (
                      <p className="text-[10px] italic" style={{ color: "#86868B" }}>{S.rejectReasonShown(r.reason)}</p>
                    )}
                    {r.status === "pending" && (r.request_type === "rename" ? canRenameFolders : canActOnCollection(r.collection)) && (
                      confirmingApproveId === r.id ? (
                        <div className="flex flex-col gap-1.5 mt-1 p-2 rounded-lg" style={{ background: "rgba(239,68,68,0.08)", border: "1px solid rgba(239,68,68,0.25)" }}>
                          <p className="text-[10px]" style={{ color: "#fca5a5" }}>
                            {S.confirmDeleteAll(r.collection.split("/").pop() || "")}
                          </p>
                          <div className="flex gap-2">
                            <button
                              onClick={() => { setConfirmingApproveId(null); approveKbRequestAction(r.id); }}
                              className="flex-1 px-2 py-1 rounded-lg text-[10px] font-medium"
                              style={{ background: "rgba(239,68,68,0.2)", color: "#f87171", border: "1px solid rgba(239,68,68,0.4)" }}
                            >
                              {S.confirmDeleteAllBtn}
                            </button>
                            <button
                              onClick={() => setConfirmingApproveId(null)}
                              className="flex-1 px-2 py-1 rounded-lg text-[10px] font-medium"
                              style={{ color: "#86868B", border: "1px solid rgba(255,255,255,0.1)" }}
                            >
                              {S.cancelBtn}
                            </button>
                          </div>
                        </div>
                      ) : (
                      <div className="flex gap-2 mt-1">
                        <button
                          onClick={() => {
                            if (r.request_type === "delete" && !r.document_id) { setConfirmingApproveId(r.id); return; }
                            approveKbRequestAction(r.id);
                          }}
                          className="flex-1 px-2 py-1 rounded-lg text-[10px] font-medium"
                          style={{ background: "rgba(74,222,128,0.15)", color: "#4ade80", border: "1px solid rgba(74,222,128,0.3)" }}
                        >
                          {S.approveBtn}
                        </button>
                        <button
                          onClick={() => { setRejectingRequestId(r.id); setRejectReason(""); }}
                          className="flex-1 px-2 py-1 rounded-lg text-[10px] font-medium"
                          style={{ background: "rgba(239,68,68,0.15)", color: "#f87171", border: "1px solid rgba(239,68,68,0.3)" }}
                        >
                          {S.rejectBtn}
                        </button>
                      </div>
                      )
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {rejectingRequestId && (
        <div
          className="fixed inset-0 z-[210] flex items-center justify-center"
          style={{ background: "rgba(0,0,0,0.65)", backdropFilter: "blur(4px)" }}
          onClick={() => setRejectingRequestId(null)}
        >
          <form
            onSubmit={(e) => { e.preventDefault(); rejectKbRequestAction(); }}
            className="rounded-2xl p-5 flex flex-col gap-4"
            style={{ width: 320, background: "#1c1c1e", border: "1px solid rgba(255,255,255,0.1)", boxShadow: "0 24px 64px rgba(0,0,0,0.7)" }}
            onClick={(e) => e.stopPropagation()}
          >
            <p className="text-[13px] font-semibold" style={{ color: "#f5f5f7" }}>{S.rejectReasonLabel}</p>
            <input
              autoFocus
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder={S.reasonPlaceholder}
              className="w-full text-[12.5px] rounded-xl px-3.5 py-2.5 outline-none"
              style={{ background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.1)", color: "#F5F5F7" }}
            />
            <div className="flex gap-2 justify-end">
              <button
                type="button"
                onClick={() => setRejectingRequestId(null)}
                className="px-4 py-2 rounded-xl text-[12px] font-medium transition-opacity"
                style={{ background: "rgba(255,255,255,0.06)", color: "#c7c7cc" }}
              >
                {S.cancelBtn}
              </button>
              <button
                type="submit"
                disabled={!rejectReason.trim()}
                className="px-4 py-2 rounded-xl text-[12px] font-medium transition-opacity"
                style={{
                  background: rejectReason.trim() ? "#ef4444" : "rgba(239,68,68,0.3)",
                  color: "#fff",
                  cursor: rejectReason.trim() ? "pointer" : "not-allowed",
                }}
              >
                {S.rejectBtn}
              </button>
            </div>
          </form>
        </div>
      )}

      {userMgmtOpen && (
        <div
          className="fixed inset-0 z-[200] flex items-center justify-center"
          style={{ background: "rgba(0,0,0,0.65)", backdropFilter: "blur(4px)" }}
          onClick={() => setUserMgmtOpen(false)}
        >
          <div
            className="rounded-2xl p-5 flex flex-col gap-4 overflow-y-auto scrollbar-thin"
            style={{ width: 520, maxWidth: "94vw", maxHeight: "86vh", background: "#1c1c1e", border: "1px solid rgba(255,255,255,0.1)", boxShadow: "0 24px 64px rgba(0,0,0,0.7)" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Users size={16} style={{ color: "#93c5fd" }} />
                <p className="text-[13px] font-semibold" style={{ color: "#f5f5f7" }}>{S.userMgmtTitle}</p>
              </div>
              <button onClick={() => setUserMgmtOpen(false)} style={{ color: "#86868B" }}>
                <X size={16} />
              </button>
            </div>

            <div className="flex flex-col gap-1.5 shrink-0 overflow-y-auto scrollbar-thin" style={{ maxHeight: 260 }}>
              {userListLoading ? (
                <p className="text-[11px] text-center py-4" style={{ color: "#86868B" }}>...</p>
              ) : userList.map((u) => {
                const isExpired = !!u.expires_at && u.expires_at < Date.now() / 1000;
                const expiryDateStr = u.expires_at ? new Date(u.expires_at * 1000).toISOString().slice(0, 10) : "";
                return (
                <div
                  key={u.id}
                  className="flex flex-col gap-1.5 px-3 py-2 rounded-xl"
                  style={{ background: "rgba(255,255,255,0.03)" }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="text-[12px] font-medium truncate" style={{ color: "#f5f5f7" }}>
                        {u.email}
                        {u.id === currentUser?.id && <span style={{ color: "#86868B" }}> · {S.userMgmtYouLabel}</span>}
                      </p>
                      <p className="text-[10px] capitalize" style={{ color: "#86868B" }}>
                        {u.role === "admin" ? S.userMgmtRoleAdmin : S.userMgmtRoleUser}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            const res = await fetch(`/auth/users/${u.id}/reset-code`, { method: "POST" });
                            const data = await res.json().catch(() => ({}));
                            if (!res.ok) {
                              setUserMgmtError(res.status === 429 ? S.resetTooMany : S.resetCodeFailed);
                              return;
                            }
                            setResetCodeInfo({ email: data.email || u.email, code: data.code, expiresAt: data.expires_at });
                          } catch {
                            setUserMgmtError(S.resetCodeFailed);
                          }
                        }}
                        className="px-2 py-1 text-[10px]"
                        style={{ color: "var(--text-secondary)", borderRadius: "var(--radius-control)" }}
                        title={S.generateResetCode}
                      >
                        {S.generateResetCode}
                      </button>
                      {u.id !== currentUser?.id && (
                        <button
                          onClick={() => setDeletingUserId(u.id)}
                          className="p-1.5 rounded-lg transition-colors shrink-0"
                          style={{ color: "#86868B" }}
                          aria-label={S.deleteBtn}
                        >
                          <Trash2 size={13} />
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {u.role === "admin" ? (
                      // Admin already has full access regardless of department, showing
                      // an editable dropdown next to the "Admin" label looked like two
                      // conflicting roles. Department is informational only here.
                      <span
                        className="text-[10px] rounded-lg px-2 py-1.5 shrink-0 text-center"
                        style={{ width: 128, background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.06)", color: "#86868B" }}
                        title={S.adminNoDept}
                      >
                        {u.department ? departmentLabel(u.department) : S.userMgmtNoDepartment}
                      </span>
                    ) : (
                      <>
                        <select
                          value={u.department || ""}
                          onChange={(e) => handleUpdateUserDepartment(u.id, e.target.value)}
                          className="text-[10px] rounded-lg px-2 py-1.5 outline-none shrink-0"
                          style={{ width: 128, background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.1)", color: "#c7c7cc" }}
                        >
                          <option value="" style={{ background: "#1c1c1e", color: "#c7c7cc" }}>{S.userMgmtNoDepartment}</option>
                          {DEPARTMENT_OPTIONS.map((d) => <option key={d.value} value={d.value} style={{ background: "#1c1c1e", color: "#c7c7cc" }}>{d.label}</option>)}
                        </select>
                        {u.department && (
                          <label
                            className="flex items-center gap-1 text-[9px] shrink-0 cursor-pointer"
                            style={{ color: u.is_department_head ? "#93c5fd" : "#86868B" }}
                            title={S.deptHeadTitle}
                          >
                            <input
                              type="checkbox"
                              checked={!!u.is_department_head}
                              onChange={(e) => handleToggleDeptHead(u.id, e.target.checked)}
                              style={{ accentColor: "#3B82F6" }}
                            />
                            TP
                          </label>
                        )}
                      </>
                    )}
                    <input
                      type="date"
                      value={expiryDateStr}
                      onChange={(e) => handleUpdateUserExpiry(u.id, e.target.value)}
                      title={S.userMgmtExpiryLabel}
                      className="text-[10px] rounded-lg px-2 py-1.5 outline-none shrink-0"
                      style={{
                        background: "rgba(255,255,255,0.05)",
                        border: `1px solid ${isExpired ? "rgba(248,113,113,0.4)" : "rgba(255,255,255,0.1)"}`,
                        color: isExpired ? "#f87171" : "#c7c7cc",
                        colorScheme: "dark",
                      }}
                    />
                    {u.expires_at && (
                      <button
                        onClick={() => handleUpdateUserExpiry(u.id, "")}
                        title={S.userMgmtExpiryClearTitle}
                        className="text-[9px] shrink-0"
                        style={{ color: "#86868B" }}
                      >
                        <XIcon size={11} />
                      </button>
                    )}
                    {isExpired && (
                      <span className="text-[9px] font-medium shrink-0" style={{ color: "#f87171" }}>
                        {S.userMgmtExpiryExpired}
                      </span>
                    )}
                  </div>
                </div>
              );})}
            </div>

            <form onSubmit={handleCreateUser} autoComplete="off" className="flex flex-col gap-2 pt-2" style={{ borderTop: "1px solid rgba(255,255,255,0.06)" }}>
              <input
                type="email"
                name="new-employee-email"
                autoComplete="off"
                value={newUserEmail}
                onChange={(e) => setNewUserEmail(e.target.value)}
                placeholder={S.loginEmailPlaceholder}
                className="w-full text-[12px] rounded-lg px-3 py-2 outline-none"
                style={{ background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.1)", color: "#F5F5F7" }}
              />
              <input
                type="password"
                name="new-employee-password"
                autoComplete="new-password"
                value={newUserPassword}
                onChange={(e) => setNewUserPassword(e.target.value)}
                placeholder={S.loginPasswordPlaceholder}
                className="w-full text-[12px] rounded-lg px-3 py-2 outline-none"
                style={{ background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.1)", color: "#F5F5F7" }}
              />
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={newUserRole}
                  onChange={(e) => setNewUserRole(e.target.value as "user" | "admin")}
                  className="w-full min-w-0 text-[12px] rounded-lg px-3 py-2 outline-none"
                  style={{ background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.1)", color: "#F5F5F7" }}
                >
                  <option value="user" style={{ background: "#1c1c1e", color: "#F5F5F7" }}>{S.userMgmtRoleUser}</option>
                  <option value="admin" style={{ background: "#1c1c1e", color: "#F5F5F7" }}>{S.userMgmtRoleAdmin}</option>
                </select>
                <select
                  value={newUserDepartment}
                  onChange={(e) => setNewUserDepartment(e.target.value)}
                  className="w-full min-w-0 text-[12px] rounded-lg px-3 py-2 outline-none"
                  style={{ background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.1)", color: "#F5F5F7" }}
                >
                  <option value="" style={{ background: "#1c1c1e", color: "#F5F5F7" }}>{S.userMgmtNoDepartment}</option>
                  {DEPARTMENT_OPTIONS.map((d) => <option key={d.value} value={d.value} style={{ background: "#1c1c1e", color: "#F5F5F7" }}>{d.label}</option>)}
                </select>
              </div>
              {newUserRole === "user" && newUserDepartment && (
                <label className="flex items-center gap-1.5 text-[11px] cursor-pointer" style={{ color: "#c7c7cc" }}>
                  <input
                    type="checkbox"
                    checked={newUserIsDeptHead}
                    onChange={(e) => setNewUserIsDeptHead(e.target.checked)}
                    style={{ accentColor: "#3B82F6" }}
                  />
                  {S.deptHeadCheckbox}
                </label>
              )}
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] shrink-0" style={{ color: "#86868B" }}>{S.userMgmtExpiryLabel}:</span>
                <input
                  type="date"
                  value={newUserExpiry}
                  onChange={(e) => setNewUserExpiry(e.target.value)}
                  className="text-[12px] rounded-lg px-3 py-1.5 outline-none"
                  style={{ background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.1)", color: "#F5F5F7", colorScheme: "dark" }}
                />
                <span className="text-[10px]" style={{ color: "var(--muted-foreground)" }}>({S.userMgmtExpiryNone})</span>
              </div>
              {userMgmtError && (
                <p className="text-[11px]" style={{ color: "#f87171" }}>{userMgmtError}</p>
              )}
              <button
                type="submit"
                disabled={!newUserEmail.trim() || !newUserPassword || creatingUser}
                className="w-full py-2 rounded-lg text-[12px] font-semibold transition-opacity"
                style={{
                  background: newUserEmail.trim() && newUserPassword && !creatingUser ? "var(--primary)" : "rgba(255,255,255,0.06)",
                  color: newUserEmail.trim() && newUserPassword && !creatingUser ? "#fff" : "rgba(134,134,139,0.4)",
                  cursor: newUserEmail.trim() && newUserPassword && !creatingUser ? "pointer" : "not-allowed",
                }}
              >
                {S.userMgmtAddBtn}
              </button>
            </form>
            <AdminAccountTools labels={S} />
          </div>
        </div>
      )}

      {changePasswordOpen && (
        <div className="fixed inset-0 z-[200] flex items-center justify-center ui-dialog-backdrop" onClick={() => setChangePasswordOpen(false)}>
          <div onClick={(e) => e.stopPropagation()}>
            <ChangePasswordScreen
              labels={S}
              onCancel={() => setChangePasswordOpen(false)}
              onChanged={(token, user) => {
                onPasswordChanged(token, user);
                setChangePasswordOpen(false);
                addToast(S.changePasswordSuccess, "success");
              }}
            />
          </div>
        </div>
      )}

      {sessionsOpen && (
        <SessionsPanel
          labels={S}
          locale={uiLang === "vi" ? "vi-VN" : uiLang === "zh" ? "zh-CN" : uiLang === "ja" ? "ja-JP" : "en-US"}
          onClose={() => setSessionsOpen(false)}
          onSignedOut={onLogout}
        />
      )}

      {resetCodeInfo && (
        <ResetCodeDialog
          email={resetCodeInfo.email}
          code={resetCodeInfo.code}
          expiresAt={resetCodeInfo.expiresAt}
          labels={S}
          locale={uiLang === "vi" ? "vi-VN" : uiLang === "zh" ? "zh-CN" : uiLang === "ja" ? "ja-JP" : "en-US"}
          onClose={() => setResetCodeInfo(null)}
        />
      )}

      {auditOpen && (
        <div
          className="fixed inset-0 z-[200] flex items-center justify-center"
          style={{ background: "rgba(0,0,0,0.65)", backdropFilter: "blur(4px)" }}
          onClick={() => setAuditOpen(false)}
        >
          <div
            className="rounded-2xl flex flex-col"
            style={{ width: 720, maxHeight: "85vh", background: "#1c1c1e", border: "1px solid rgba(255,255,255,0.1)", boxShadow: "0 24px 64px rgba(0,0,0,0.7)" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-4 shrink-0" style={{ borderBottom: "1px solid rgba(255,255,255,0.06)" }}>
              <p className="text-[14px] font-semibold" style={{ color: "#f5f5f7" }}>{S.auditTitle}</p>
              <button onClick={() => setAuditOpen(false)} className="w-7 h-7 rounded-lg flex items-center justify-center" style={{ color: "#86868B" }}>
                <X size={14} />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto scrollbar-thin px-5 py-4">
              {auditLoading && !auditSummary ? (
                <p className="text-[12px]" style={{ color: "#86868B" }}>...</p>
              ) : !auditSummary || auditSummary.total_queries === 0 ? (
                <p className="text-[12px]" style={{ color: "#86868B" }}>{S.auditNoData}</p>
              ) : (
                <>
                  <div className="grid grid-cols-3 gap-2 mb-5">
                    <div className="rounded-xl p-3" style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.06)" }}>
                      <p className="text-[10px] mb-1" style={{ color: "#86868B" }}>{S.auditTotalQueries}</p>
                      <p className="text-[18px] font-semibold" style={{ color: "#f5f5f7" }}>{auditSummary.total_queries}</p>
                    </div>
                    <div className="rounded-xl p-3" style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.06)" }}>
                      <p className="text-[10px] mb-1" style={{ color: "#86868B" }}>{S.auditAvgLatency}</p>
                      <p className="text-[18px] font-semibold" style={{ color: "#f5f5f7" }}>{auditSummary.avg_latency_ms}ms</p>
                    </div>
                    <div className="rounded-xl p-3" style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.06)" }}>
                      <p className="text-[10px] mb-1" style={{ color: "#86868B" }}>{S.auditErrors}</p>
                      <p className="text-[18px] font-semibold" style={{ color: auditSummary.error_count > 0 ? "#f87171" : "#f5f5f7" }}>{auditSummary.error_count}</p>
                    </div>
                  </div>

                  <p className="text-[11px] font-medium uppercase tracking-widest mb-2" style={{ color: "#86868B" }}>{S.auditByModel}</p>
                  <div className="flex flex-col gap-1 mb-5">
                    {Object.entries(auditSummary.by_model).map(([model, stats]) => (
                      <div key={model} className="flex items-center justify-between px-3 py-1.5 rounded-lg text-[11px]" style={{ background: "rgba(255,255,255,0.03)", color: "#c7c7cc" }}>
                        <span>{model}</span>
                        <span style={{ color: "#86868B" }}>{stats.count} · {stats.avg_latency_ms}ms{stats.errors > 0 ? ` · ${stats.errors} err` : ""}</span>
                      </div>
                    ))}
                  </div>

                  <p className="text-[11px] font-medium uppercase tracking-widest mb-2" style={{ color: "#86868B" }}>{S.auditByUser}</p>
                  <div className="flex flex-col gap-1 mb-5">
                    {Object.entries(auditSummary.by_user).map(([email, count]) => (
                      <button
                        key={email}
                        onClick={() => { setAuditFilterUser(email); loadAudit(email); }}
                        className="flex items-center justify-between px-3 py-1.5 rounded-lg text-[11px] text-left transition-colors"
                        style={{ background: auditFilterUser === email ? "rgba(59,130,246,0.15)" : "rgba(255,255,255,0.03)", color: auditFilterUser === email ? "#93c5fd" : "#c7c7cc" }}
                      >
                        <span>{email}</span>
                        <span style={{ color: "#86868B" }}>{count}</span>
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center justify-between mb-2">
                    <p className="text-[11px] font-medium uppercase tracking-widest" style={{ color: "#86868B" }}>{S.auditLogHeading}</p>
                    {auditFilterUser && (
                      <button onClick={() => { setAuditFilterUser(""); loadAudit(); }} className="text-[10px]" style={{ color: "#93c5fd" }}>
                        ✕ {auditFilterUser}
                      </button>
                    )}
                  </div>
                  <div className="flex flex-col gap-1.5">
                    {auditRows.map((row, i) => (
                      <div key={i} className="rounded-lg p-2.5 text-[11px]" style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.06)" }}>
                        <div className="flex items-center justify-between mb-1">
                          <span style={{ color: "#93c5fd" }}>{row.user_email || "?"}</span>
                          <span style={{ color: "var(--muted-foreground)", fontSize: 10 }}>{new Date(row.ts * 1000).toLocaleString()}</span>
                        </div>
                        <p className="truncate" style={{ color: "#d1d1d6" }} title={row.question || ""}>{row.question || ", "}</p>
                        <div className="flex items-center gap-2 mt-1" style={{ color: "#86868B", fontSize: 10 }}>
                          <span>{row.model}</span>
                          {row.document_ids.length > 0 && <span>· {S.auditDocsCount(row.document_ids.length)}</span>}
                          {typeof row.latency_ms === "number" && <span>· {(row.latency_ms / 1000).toFixed(1)}s</span>}
                          {!row.success && <span style={{ color: "#f87171" }}>· error</span>}
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {deletingUserId && (
        <div
          className="fixed inset-0 z-[210] flex items-center justify-center"
          style={{ background: "rgba(0,0,0,0.65)", backdropFilter: "blur(4px)" }}
          onClick={() => setDeletingUserId(null)}
        >
          <div
            className="rounded-2xl p-5 flex flex-col gap-4"
            style={{ width: 320, background: "#1c1c1e", border: "1px solid rgba(255,255,255,0.1)", boxShadow: "0 24px 64px rgba(0,0,0,0.7)" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0" style={{ background: "rgba(239,68,68,0.15)" }}>
                <Trash2 size={16} style={{ color: "#f87171" }} />
              </div>
              <div>
                <p className="text-[13px] font-semibold" style={{ color: "#f5f5f7" }}>{S.userMgmtDeleteConfirmTitle}</p>
                <p className="text-[11px] mt-1 leading-relaxed" style={{ color: "#86868B" }}>{S.userMgmtDeleteConfirmDesc}</p>
              </div>
            </div>
            <div className="flex gap-2 justify-end">
              <button
                onClick={() => setDeletingUserId(null)}
                className="px-4 py-2 rounded-xl text-[12px] font-medium transition-opacity"
                style={{ background: "rgba(255,255,255,0.06)", color: "#c7c7cc" }}
              >
                {S.cancelBtn}
              </button>
              <button
                onClick={() => handleDeleteUser(deletingUserId)}
                className="px-4 py-2 rounded-xl text-[12px] font-medium transition-opacity"
                style={{ background: "#ef4444", color: "#fff" }}
              >
                {S.deleteBtn}
              </button>
            </div>
          </div>
        </div>
      )}

      <ToastContainer toasts={toasts} onDismiss={dismissToast} uiLang={uiLang} />

      <style>{`
        .animate-pop-in { animation: reveal-in var(--motion-reveal) var(--ease-enter) both; }
      `}</style>
    </div>
  );
}
