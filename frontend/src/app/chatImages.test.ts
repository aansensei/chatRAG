import { describe, expect, it } from "vitest";
import {
  chatsContainImagePixels,
  imageErrorText,
  imageFilesFromList,
  parseChatErrorDetail,
  persistImageMarkers,
  sniffImageMime,
  stripChatImagesForStorage,
  visionBlocksSend,
} from "./chatImages";

const labels = {
  image_invalid: "invalid",
  image_type_not_allowed: "type",
  image_too_large: "large",
  image_too_many: "many",
  image_model_cannot_see: "cannot see",
  image_webp_not_supported: "webp",
};

describe("chat image helpers", () => {
  it("reads PNG, JPEG and WebP from magic bytes", () => {
    expect(sniffImageMime(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe("image/png");
    expect(sniffImageMime(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    const webp = new Uint8Array(12);
    webp.set([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);
    expect(sniffImageMime(webp)).toBe("image/webp");
    expect(sniffImageMime(Uint8Array.from([0x47, 0x49, 0x46, 0x38]))).toBeNull();
  });

  it("keeps only a short marker when chats are stored", () => {
    const chats = [{
      id: "c1",
      messages: [{
        id: "m1",
        images: [{
          id: "img1",
          name: "scan.png",
          mime_type: "image/png",
          data: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB",
          previewUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB",
        }],
      }],
    }];
    const stored = stripChatImagesForStorage(chats);
    expect(stored[0].messages[0].images).toEqual([{ id: "img1", name: "scan.png", mime_type: "image/png" }]);
    expect(chatsContainImagePixels(stored)).toBe(false);
    expect(persistImageMarkers(chats[0].messages[0].images)).toEqual([{ id: "img1", name: "scan.png", mime_type: "image/png" }]);
  });

  it("blocks send when the selected model cannot see images", () => {
    expect(visionBlocksSend({ can_see_images: false }, 1)).toBe(true);
    expect(visionBlocksSend({ can_see_images: true }, 1)).toBe(false);
    expect(visionBlocksSend({ can_see_images: false }, 0)).toBe(false);
  });

  it("maps API image error codes to translated labels", () => {
    const parsed = parseChatErrorDetail({ code: "image_too_many", message: "Mỗi câu hỏi tối đa 4 ảnh." });
    expect(parsed.code).toBe("image_too_many");
    expect(imageErrorText(parsed.code, labels, "fallback")).toBe("many");
    expect(imageErrorText("other", labels, "fallback")).toBe("fallback");
  });

  it("treats image files as chat attachments, not knowledge base uploads", () => {
    const files = [
      { name: "policy.pdf", type: "application/pdf" },
      { name: "chart.png", type: "image/png" },
    ] as File[];
    expect(imageFilesFromList(files).map((f) => f.name)).toEqual(["chart.png"]);
  });
});
