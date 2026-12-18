import type { CustomCover } from "../types";

export const PRESET_COVERS = [
  "preset:preset-1.webp",
  "preset:preset-2.webp",
  "preset:preset-3.webp",
  "preset:preset-4.webp",
];

export function resolveCoverUrl(
  cover: string | null | undefined,
  customCovers: CustomCover[]
): string | null {
  if (!cover) return null;
  if (cover.startsWith("preset:")) {
    return `/covers/${cover.slice(7)}`;
  }
  if (cover.startsWith("custom:")) {
    return customCovers.find((c) => c.id === cover)?.dataUrl ?? null;
  }
  return null;
}

export function fileToWebpDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const size = 512;
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          URL.revokeObjectURL(url);
          reject(new Error("Canvas недоступен"));
          return;
        }
        const side = Math.min(img.naturalWidth, img.naturalHeight);
        const sx = Math.floor((img.naturalWidth - side) / 2);
        const sy = Math.floor((img.naturalHeight - side) / 2);
        ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
        URL.revokeObjectURL(url);
        let out = canvas.toDataURL("image/webp", 0.88);
        if (!out.startsWith("data:image/webp")) {
          out = canvas.toDataURL("image/png");
        }
        resolve(out);
      } catch (e) {
        URL.revokeObjectURL(url);
        reject(e);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Не удалось прочитать изображение"));
    };
    img.src = url;
  });
}
