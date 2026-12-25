import { type ChatImageDraft, type ChatImageMarker, type ImageErrorCode } from "./chatImages";
import { UI_STRINGS } from "./uiStrings";

export const IMAGE_PREVIEW_MEMORY: Record<string, string> = {};

export const IMAGE_DRAFT_MEMORY: Record<string, ChatImageDraft> = {};

export function rememberImagePreviews(images: ChatImageDraft[]) {
  for (const img of images) {
    IMAGE_PREVIEW_MEMORY[img.id] = img.previewUrl;
    IMAGE_DRAFT_MEMORY[img.id] = img;
  }
}

export function draftsFromMarkers(markers: ChatImageMarker[] | undefined): ChatImageDraft[] {
  if (!markers?.length) return [];
  return markers.map((marker) => IMAGE_DRAFT_MEMORY[marker.id]).filter((img): img is ChatImageDraft => !!img);
}

export const IMAGE_ERROR_LABELS = (S: typeof UI_STRINGS.vi): Record<ImageErrorCode, string> => ({
  image_invalid: S.imageInvalid,
  image_type_not_allowed: S.imageTypeNotAllowed,
  image_too_large: S.imageTooLarge,
  image_too_many: S.imageTooMany,
  image_model_cannot_see: S.imageModelCannotSee,
  image_webp_not_supported: S.imageWebpNotSupported,
});
