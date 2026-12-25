import { type ChatImageMarker } from "./chatImages";

export type Toast = { id: string; msg: string; type: "success" | "error" | "info" };

export type UploadJob = {
  jobId: string;
  filename: string;
  status: "queued" | "extracting" | "chunking" | "embedding" | "completed" | "failed";
  step?: string;
  error?: string;
  progress?: number;
  progressAt?: number;
};

export type KBDocument = {
  document_id: string;
  source: string;
  pages: number | null;
  chunk_count: number;
  collection?: string;
  has_file?: boolean;
  file_path?: string;
  sensitivity?: "public" | "internal" | "confidential" | "secret";
  // Which page to jump to on open, distinct from `pages` (the document's
  // total page count). Set when opening from a chat citation whose retrieved
  // chunk started at a known PDF page.
  openAtPage?: number;
};

// ── Types ──────────────────────────────────────────────────────────────────

export type Source = {
  id: string;
  // The [N] used for this document in the answer. Chats saved without it use the list position.
  number?: number;
  title: string;
  type: "pdf" | "database" | "doc";
  excerpt: string;
  page?: number;
  date: string;
  confidence: number;
  documentId?: string;
  filename?: string;
  sensitivity?: "public" | "internal" | "confidential" | "secret";
};

export type WebSource = { title: string; href: string; domain: string; snippet?: string };

export type Message = {
  id: string;
  role: "user" | "assistant";
  content: string;
  sources?: Source[];
  webSources?: WebSource[];
  isStreaming?: boolean;
  followUps?: string[];
  confidence?: number | null;
  suggestWebSearch?: boolean;
  feedback?: "up" | "down";
  model?: string;
  images?: ChatImageMarker[];
};

export type Chat = {
  id: string;
  title: string;
  createdAt: number;
  messages: Message[];
  pinned?: boolean;
  notes?: string[];
};

export type Collection = { name: string; doc_count: number };

export type KbRequest = {
  id: string;
  requester_id: string;
  requester_email: string;
  collection: string;
  new_name: string;
  status: "pending" | "approved" | "rejected";
  reason: string | null;
  created_at: number;
  resolved_at: number | null;
  resolved_by: string | null;
  request_type: "rename" | "delete" | "add";
  document_id: string | null;
  filename: string | null;
};

export type ChatScope = { type: "all" } | { type: "selected"; collections: string[] };

export type Suggestion = { title: string; subtitle: string };
