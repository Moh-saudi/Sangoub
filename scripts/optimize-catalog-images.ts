// Converts the catalog images that the live data actually references
// (store logos/banners, product photos, home sliders and campaign images in
// app_content) from PNG/JPEG to WebP, sized for the largest slot the apps
// show, then points the database at the new files.
//
// Safe by default:
//   - Without --apply it only downloads, converts in memory and prints the
//     savings. Nothing is uploaded and no row is changed.
//   - With --apply it uploads the .webp files next to the originals, updates
//     the rows, and writes a report to scripts/output/. Originals are kept.
//   - --rollback <report.json> points the rows back at the original files.
//
// Usage (from the repository root, on a machine that can reach Supabase):
//   SUPABASE_URL=https://<ref>.supabase.co SUPABASE_SERVICE_ROLE_KEY=... \
//     npx tsx scripts/optimize-catalog-images.ts            # dry run
//   ... npx tsx scripts/optimize-catalog-images.ts --apply
//   ... npx tsx scripts/optimize-catalog-images.ts --rollback scripts/output/<file>.json

import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import sharp from "sharp";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export const BUCKET = "catalog-images";
export const WEBP_QUALITY = 80;
// Skip files where WebP would save less than this share of the original.
export const MIN_SAVING = 0.1;

const PUBLIC_PREFIX = `/storage/v1/object/public/${BUCKET}/`;

export function storagePathFromUrl(url: string, baseUrl: string): string | null {
  const prefix = baseUrl.replace(/\/+$/, "") + PUBLIC_PREFIX;
  if (!url.startsWith(prefix)) return null;
  const raw = url.slice(prefix.length).split(/[?#]/)[0];
  if (!raw) return null;
  try {
    return decodeURIComponent(raw);
  } catch {
    return null;
  }
}

export function isConvertible(storagePath: string): boolean {
  return /\.(png|jpe?g)$/i.test(storagePath);
}

export function maxSideForPath(storagePath: string): number {
  if (/(^|\/)stores\//.test(storagePath)) return 640;
  if (/(^|\/)(banners|campaigns)\//.test(storagePath)) return 1600;
  return 1080;
}

export function webpPath(storagePath: string): string {
  return storagePath.replace(/\.[^./]+$/, "") + ".webp";
}

export async function toWebp(input: Buffer, maxSide: number) {
  const { data, info } = await sharp(input)
    .rotate()
    .resize({ width: maxSide, height: maxSide, fit: "inside", withoutEnlargement: true })
    .webp({ quality: WEBP_QUALITY, effort: 5 })
    .toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

/** Collects every string inside a JSON-like value. */
export function collectStrings(value: unknown, out: string[] = []): string[] {
  if (typeof value === "string") out.push(value);
  else if (Array.isArray(value)) value.forEach((entry) => collectStrings(entry, out));
  else if (value && typeof value === "object")
    Object.values(value).forEach((entry) => collectStrings(entry, out));
  return out;
}

/** Returns a copy of a JSON-like value with exact URL matches swapped. */
export function replaceUrls(value: unknown, map: Map<string, string>): unknown {
  if (typeof value === "string") return map.get(value) ?? value;
  if (Array.isArray(value)) return value.map((entry) => replaceUrls(entry, map));
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [key, replaceUrls(entry, map)]),
    );
  return value;
}

const STORE_COLUMNS = ["logo", "logo_url", "banner", "banner_url"] as const;
const PRODUCT_COLUMNS = ["image_url"] as const;

type Row = Record<string, unknown> & { id: unknown };

async function readAll(client: SupabaseClient, table: string, columns: string): Promise<Row[]> {
  const rows: Row[] = [];
  for (let from = 0; ; from += 500) {
    const { data, error } = await client.from(table).select(columns).order("id").range(from, from + 499);
    if (error) throw new Error(`${table}: ${error.message}`);
    rows.push(...((data ?? []) as unknown as Row[]));
    if (!data || data.length < 500) return rows;
  }
}

async function loadReferences(client: SupabaseClient) {
  const [stores, products, content] = await Promise.all([
    readAll(client, "stores", ["id", ...STORE_COLUMNS].join(",")),
    readAll(client, "products", ["id", ...PRODUCT_COLUMNS].join(",")),
    client.from("app_content").select("id,content"),
  ]);
  if (content.error) throw new Error(`app_content: ${content.error.message}`);
  return { stores, products, appContent: (content.data ?? []) as Row[] };
}

type Refs = Awaited<ReturnType<typeof loadReferences>>;

async function updateRows(client: SupabaseClient, refs: Refs, map: Map<string, string>) {
  let changed = 0;
  const updateColumns = async (table: string, rows: Row[], columns: readonly string[]) => {
    for (const row of rows) {
      const patch: Record<string, string> = {};
      for (const column of columns) {
        const value = row[column];
        if (typeof value === "string" && map.has(value)) patch[column] = map.get(value)!;
      }
      if (!Object.keys(patch).length) continue;
      const { error } = await client.from(table).update(patch).eq("id", row.id);
      if (error) throw new Error(`${table} ${row.id}: ${error.message}`);
      changed += 1;
    }
  };
  await updateColumns("stores", refs.stores, STORE_COLUMNS);
  await updateColumns("products", refs.products, PRODUCT_COLUMNS);
  for (const row of refs.appContent) {
    const next = replaceUrls(row.content, map);
    if (JSON.stringify(next) === JSON.stringify(row.content)) continue;
    const { error } = await client.from("app_content").update({ content: next }).eq("id", row.id);
    if (error) throw new Error(`app_content: ${error.message}`);
    changed += 1;
  }
  return changed;
}

const kb = (bytes: number) => `${Math.round(bytes / 1024)} KB`;

async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes("--apply");
  const rollbackIndex = args.indexOf("--rollback");
  const baseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || "").replace(/\/+$/, "");
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY;
  if (!baseUrl || !key) {
    console.error("Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY first.");
    process.exit(1);
  }
  const client = createClient(baseUrl, key, { auth: { persistSession: false } });
  const refs = await loadReferences(client);

  if (rollbackIndex >= 0) {
    const file = args[rollbackIndex + 1];
    const report = JSON.parse(fs.readFileSync(file, "utf8")) as { items: { oldUrl: string; newUrl: string }[] };
    const back = new Map(report.items.map((item) => [item.newUrl, item.oldUrl]));
    const changed = await updateRows(client, refs, back);
    console.log(`Rollback done: ${changed} rows point at the original files again.`);
    return;
  }

  const urls = new Set<string>();
  for (const row of [...refs.stores, ...refs.products, ...refs.appContent])
    for (const value of collectStrings(row))
      if (storagePathFromUrl(value, baseUrl)) urls.add(value);

  const items: { oldUrl: string; newUrl: string; path: string; newPath: string; before: number; after: number; size: string }[] = [];
  let skipped = 0;
  for (const url of [...urls].sort()) {
    const storagePath = storagePathFromUrl(url, baseUrl)!;
    if (!isConvertible(storagePath)) {
      skipped += 1;
      continue;
    }
    const { data, error } = await client.storage.from(BUCKET).download(storagePath);
    if (error || !data) {
      console.warn(`Skip (cannot download): ${storagePath}`);
      skipped += 1;
      continue;
    }
    const original = Buffer.from(await data.arrayBuffer());
    const webp = await toWebp(original, maxSideForPath(storagePath));
    if (webp.data.length > original.length * (1 - MIN_SAVING)) {
      console.log(`Keep ${storagePath}: WebP saves too little`);
      skipped += 1;
      continue;
    }
    const newPath = webpPath(storagePath);
    if (apply) {
      const upload = await client.storage.from(BUCKET).upload(newPath, webp.data, {
        contentType: "image/webp",
        cacheControl: "31536000",
        upsert: true,
      });
      if (upload.error) throw new Error(`upload ${newPath}: ${upload.error.message}`);
    }
    const newUrl = client.storage.from(BUCKET).getPublicUrl(newPath).data.publicUrl;
    items.push({ oldUrl: url, newUrl, path: storagePath, newPath, before: original.length, after: webp.data.length, size: `${webp.width}x${webp.height}` });
    console.log(`${storagePath}: ${kb(original.length)} -> ${kb(webp.data.length)} (${webp.width}x${webp.height})`);
  }

  const before = items.reduce((sum, item) => sum + item.before, 0);
  const after = items.reduce((sum, item) => sum + item.after, 0);
  console.log(`\n${items.length} images: ${kb(before)} -> ${kb(after)}; ${skipped} skipped.`);

  if (!apply) {
    console.log("Dry run only. Re-run with --apply to upload the WebP files and update the rows.");
    return;
  }
  const changed = await updateRows(client, refs, new Map(items.map((item) => [item.oldUrl, item.newUrl])));
  const outDir = path.join("scripts", "output");
  fs.mkdirSync(outDir, { recursive: true });
  const reportFile = path.join(outDir, `catalog-images-webp-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
  fs.writeFileSync(reportFile, JSON.stringify({ createdAt: new Date().toISOString(), items }, null, 2) + "\n");
  console.log(`Updated ${changed} rows. Report (for --rollback): ${reportFile}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
