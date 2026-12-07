import { authenticatedApi } from "./authenticatedApi";

export function validateCatalogImage(file: File) {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type))
    throw new Error("اختر صورة JPG أو PNG أو WebP.");
  if (file.size <= 0 || file.size > 5 * 1024 * 1024)
    throw new Error("حجم الصورة يجب ألا يتجاوز 5 ميجابايت.");
}

export async function uploadCatalogImage(
  collection: "stores" | "products" | "banners",
  id: string,
  file: File
): Promise<{ key: string; url: string }> {
  validateCatalogImage(file);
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
