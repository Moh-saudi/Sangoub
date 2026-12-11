// Shrinks catalog photos in the browser before upload: downscale to the
// largest size the apps ever show, re-encode as WebP, and keep the original
// only when the browser cannot encode WebP or the result is not smaller.

export type CatalogImageCollection = "stores" | "products" | "banners";

export const MAX_IMAGE_SIDE: Record<CatalogImageCollection, number> = {
  stores: 640,
  products: 1080,
  banners: 1600,
};

export const WEBP_QUALITY = 0.8;

export function targetSize(width: number, height: number, maxSide: number) {
  const scale = Math.min(1, maxSide / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

export function webpName(name: string) {
  const base = name.replace(/\.[^.]+$/, "") || "image";
  return `${base}.webp`;
}

export async function compressImageForUpload(
  file: File,
  collection: CatalogImageCollection,
): Promise<File> {
  if (typeof document === "undefined" || typeof createImageBitmap !== "function") return file;
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return file;
  }
  try {
    const size = targetSize(bitmap.width, bitmap.height, MAX_IMAGE_SIDE[collection]);
    const canvas = document.createElement("canvas");
    canvas.width = size.width;
    canvas.height = size.height;
    const context = canvas.getContext("2d");
    if (!context) return file;
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.drawImage(bitmap, 0, 0, size.width, size.height);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/webp", WEBP_QUALITY),
    );
    // Browsers without a WebP encoder silently return PNG; keep the original then.
    if (!blob || blob.type !== "image/webp" || blob.size >= file.size) return file;
    return new File([blob], webpName(file.name), { type: "image/webp", lastModified: Date.now() });
  } finally {
    bitmap.close();
  }
}
