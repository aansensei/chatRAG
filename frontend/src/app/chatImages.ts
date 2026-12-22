export const MAX_CHAT_IMAGES = 4;
export const MAX_CHAT_IMAGE_BYTES = 4 * 1024 * 1024;
export const ALLOWED_CHAT_IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;

export const IMAGE_ERROR_CODES = [
  "image_invalid",
  "image_type_not_allowed",
  "image_too_large",
  "image_too_many",
  "image_model_cannot_see",
  "image_webp_not_supported",
] as const;

export type ImageErrorCode = (typeof IMAGE_ERROR_CODES)[number];

export type ChatImageMarker = {
  id: string;
  name: string;
  mime_type: string;
};

export type ChatImageDraft = ChatImageMarker & {
  data: string;
  previewUrl: string;
};

export type VisionCapability = {
  model: string;
  can_see_images: boolean;
  max_images: number;
  max_bytes: number;
  max_side: number;
  allowed_types: string[];
};

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47];
const JPEG_MAGIC = [0xff, 0xd8, 0xff];

export function sniffImageMime(bytes: Uint8Array): string | null {
  if (bytes.length >= 4 && PNG_MAGIC.every((b, i) => bytes[i] === b)) return "image/png";
  if (bytes.length >= 3 && JPEG_MAGIC.every((b, i) => bytes[i] === b)) return "image/jpeg";
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
  ) {
    return "image/webp";
  }
  return null;
}

export function isAllowedChatImageType(mime: string | null | undefined): boolean {
  return !!mime && (ALLOWED_CHAT_IMAGE_TYPES as readonly string[]).includes(mime);
}

export function persistImageMarkers(images: Array<Partial<ChatImageDraft> | ChatImageMarker> | undefined): ChatImageMarker[] | undefined {
  if (!images || images.length === 0) return undefined;
  return images.map((img) => ({
    id: img.id || "",
    name: img.name || "",
    mime_type: img.mime_type || "",
  }));
}

export function stripChatImagesForStorage<T extends { messages?: Array<{ images?: unknown }> }>(chats: T[]): T[] {
  return chats.map((chat) => ({
    ...chat,
    messages: (chat.messages || []).map((msg) => {
      if (!Array.isArray(msg.images)) return msg;
      return { ...msg, images: persistImageMarkers(msg.images as ChatImageDraft[]) };
    }),
  }));
}

export function chatsContainImagePixels(value: unknown): boolean {
  const raw = JSON.stringify(value);
  return /data:image\/[a-zA-Z0-9.+-]+;base64,/.test(raw) || /"data"\s*:\s*"[A-Za-z0-9+/=]{80,}"/.test(raw);
}

export function isImageErrorCode(code: unknown): code is ImageErrorCode {
  return typeof code === "string" && (IMAGE_ERROR_CODES as readonly string[]).includes(code);
}

export function parseChatErrorDetail(detail: unknown): { code?: string; message?: string } {
  if (!detail) return {};
  if (typeof detail === "string") return { message: detail };
  if (typeof detail === "object" && detail !== null) {
    const obj = detail as { code?: unknown; message?: unknown };
    return {
      code: typeof obj.code === "string" ? obj.code : undefined,
      message: typeof obj.message === "string" ? obj.message : undefined,
    };
  }
  return {};
}

export function imageErrorText(
  code: string | undefined,
  labels: Record<ImageErrorCode, string>,
  fallback: string,
): string {
  if (isImageErrorCode(code)) return labels[code];
  return fallback;
}

export function visionBlocksSend(capability: Pick<VisionCapability, "can_see_images"> | null, imageCount: number): boolean {
  return imageCount > 0 && capability !== null && capability.can_see_images === false;
}

export function filesFromClipboard(items: ArrayLike<{ kind: string; type: string; getAsFile: () => File | null }> | undefined): File[] {
  if (!items) return [];
  const files: File[] = [];
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    if (item.kind === "file" && item.type.startsWith("image/")) {
      const file = item.getAsFile();
      if (file) files.push(file);
    }
  }
  return files;
}

export function imageFilesFromList(files: ArrayLike<File> | File[]): File[] {
  return Array.from(files).filter((file) => file.type.startsWith("image/") || /\.(png|jpe?g|webp)$/i.test(file.name));
}

export function newImageId(): string {
  return `img_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export async function readFileAsChatImage(file: File): Promise<ChatImageDraft> {
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const sniffed = sniffImageMime(bytes);
  if (!sniffed) {
    const err = new Error("image_type_not_allowed") as Error & { code: ImageErrorCode };
    err.code = "image_type_not_allowed";
    throw err;
  }
  if (bytes.byteLength > MAX_CHAT_IMAGE_BYTES) {
    const err = new Error("image_too_large") as Error & { code: ImageErrorCode };
    err.code = "image_too_large";
    throw err;
  }
  const data = bytesToBase64(bytes);
  return {
    id: newImageId(),
    name: file.name || "image",
    mime_type: sniffed,
    data,
    previewUrl: `data:${sniffed};base64,${data}`,
  };
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function payloadImages(images: ChatImageDraft[]): Array<{ data: string; name: string; mime_type: string; id: string }> {
  return images.map((img) => ({
    data: img.data,
    name: img.name,
    mime_type: img.mime_type,
    id: img.id,
  }));
}
