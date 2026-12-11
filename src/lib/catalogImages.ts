import { authenticatedApi } from "./authenticatedApi";
import { compressImageForUpload } from "./imageCompression";

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
// Phone photos are often larger than the stored limit; they are shrunk first.
const MAX_SOURCE_BYTES = 25 * 1024 * 1024;

export function validateCatalogImage(file: File) {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type))
    throw new Error("اختر صورة JPG أو PNG أو WebP.");
  if (file.size <= 0 || file.size > MAX_SOURCE_BYTES)
    throw new Error("حجم الصورة يجب ألا يتجاوز 25 ميجابايت.");
}

export async function uploadCatalogImage(
  collection: "stores" | "products" | "banners",
  id: string,
  original: File
): Promise<{ key: string; url: string }> {
  validateCatalogImage(original);
  const file = await compressImageForUpload(original, collection);
  if (file.size > MAX_UPLOAD_BYTES)
    throw new Error("الصورة كبيرة جدًا حتى بعد ضغطها. اختر صورة أصغر.");
  const target = await authenticatedApi("/api/catalog-images", {
    action: "upload",
    collection,
    id,
    contentType: file.type,
    size: file.size,
  });
  if (typeof target?.uploadUrl !== 'string' || typeof target?.publicUrl !== 'string' || typeof target?.key !== 'string') {
    throw new Error("تعذر تجهيز رفع الصورة إلى Cloudflare R2.");
  }

  const response = await fetch(target.uploadUrl, {
    method: "PUT",
    body: file,
    headers: {
      "Content-Type": file.type,
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
  if (!response.ok) throw new Error("تعذر رفع الصورة إلى Cloudflare R2.");
  return { key: target.key, url: target.publicUrl };
}

export async function saveCatalogWithImages(
  collection: "stores" | "products" | "banners",
  id: string,
  data: Record<string, unknown>,
  images: { field: string; file: File | null }[]
) {
  const selected = images.filter((image) => image.file && image.file.size > 0);
  for (const image of selected) validateCatalogImage(image.file!);

  const updates: Record<string, string> = {};
  for (const image of selected) {
    const target = await uploadCatalogImage(collection, id, image.file!);
    updates[image.field] = target.url;
  }

  return { ...data, ...updates };
}

export async function deleteCatalogImage(key: string): Promise<void> {
  if (!key) return;
  await authenticatedApi("/api/catalog-images", { action: "delete", key });
}
