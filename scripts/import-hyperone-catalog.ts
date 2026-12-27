// Imports the HyperOne catalogue into the hidden "هايبر وان" store: uploads
// every product picture to the site's image storage and saves the products.
//
// Run it on the computer that has the project's .env (it needs
// SUPABASE_SECRET_KEY and the CLOUDFLARE_R2_* keys):
//
//   npx tsx scripts/import-hyperone-catalog.ts --xlsx "<sheet.xlsx>" --images "<folder>"
//
// --images is the folder holding the picture zip files (or the pictures
// themselves). Add --dry-run to check everything without saving anything.
// Running it again is safe: products are matched by SKU and pictures that
// were already uploaded are kept.

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import * as XLSX from 'xlsx';
import { mapHyperOneRow, type HyperOneRow, type MappedProduct } from './catalogs/hyperone.ts';

const STORE_ID = '6a009977-4d3a-4bc6-878d-d97d12c6e116';
const SUPABASE_URL = 'https://tvnsqatkaqyubeznhnmu.supabase.co';
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

function argument(name: string) {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : undefined;
}
const dryRun = process.argv.includes('--dry-run');
const xlsxPath = argument('xlsx');
const imagesDir = argument('images');
if (!xlsxPath || !imagesDir) {
  console.error('Usage: npx tsx scripts/import-hyperone-catalog.ts --xlsx <sheet.xlsx> --images <folder> [--dry-run]');
  process.exit(1);
}

function readEnv() {
  const values: Record<string, string> = { ...process.env } as Record<string, string>;
  if (fs.existsSync('.env')) {
    for (const line of fs.readFileSync('.env', 'utf8').split(/\r?\n/)) {
      const match = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
      if (match && !values[match[1]]) values[match[1]] = match[2].replace(/^['"]|['"]$/g, '');
    }
  }
  return values;
}

// --- Pictures: read straight from the zip files, no extracting needed. ---

interface ImageSource { size: number; read(): Buffer }

function zipEntries(file: string): Map<string, ImageSource> {
  const data = fs.readFileSync(file);
  let end = data.length - 22;
  while (end >= 0 && data.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw new Error(`${file} is not a zip file`);
  const count = data.readUInt16LE(end + 10);
  let offset = data.readUInt32LE(end + 16);
  const entries = new Map<string, ImageSource>();
  for (let i = 0; i < count; i++) {
    if (data.readUInt32LE(offset) !== 0x02014b50) throw new Error(`${file}: damaged zip directory`);
    const method = data.readUInt16LE(offset + 10);
    const compressed = data.readUInt32LE(offset + 20);
    const size = data.readUInt32LE(offset + 24);
    const nameLength = data.readUInt16LE(offset + 28);
    const extraLength = data.readUInt16LE(offset + 30);
    const commentLength = data.readUInt16LE(offset + 32);
    const local = data.readUInt32LE(offset + 42);
    const name = data.toString('utf8', offset + 46, offset + 46 + nameLength);
    offset += 46 + nameLength + extraLength + commentLength;
    if (name.endsWith('/')) continue;
    entries.set(path.basename(name), {
      size,
      read() {
        const start = local + 30 + data.readUInt16LE(local + 26) + data.readUInt16LE(local + 28);
        const body = data.subarray(start, start + compressed);
        if (method === 0) return Buffer.from(body);
        if (method === 8) return zlib.inflateRawSync(body);
        throw new Error(`${name}: unsupported zip compression ${method}`);
      },
    });
  }
  return entries;
}

function imageIndex(folder: string) {
  const index = new Map<string, ImageSource>();
  const conflicts = new Set<string>();
  const add = (name: string, source: ImageSource) => {
    const earlier = index.get(name);
    // The same picture name in two archives must be the same picture;
    // otherwise there is no way to know which one belongs to the product.
    if (earlier && earlier.size > 0 && source.size > 0 && !earlier.read().equals(source.read())) {
      conflicts.add(name);
    }
    if (!earlier || earlier.size === 0) index.set(name, source);
  };
  for (const name of fs.readdirSync(folder).sort()) {
    const full = path.join(folder, name);
    if (name.toLowerCase().endsWith('.zip')) {
      for (const [entry, source] of zipEntries(full)) add(entry, source);
    } else if (/\.(webp|jpe?g|png)$/i.test(name)) {
      add(name, { size: fs.statSync(full).size, read: () => fs.readFileSync(full) });
    }
  }
  if (conflicts.size) {
    throw new Error(`${conflicts.size} picture names appear in more than one archive with different pictures, for example: ${[...conflicts].slice(0, 5).join(', ')}`);
  }
  return index;
}

function contentType(file: string, bytes: Buffer) {
  if (bytes.subarray(0, 4).toString() === 'RIFF' && bytes.subarray(8, 12).toString() === 'WEBP') return ['image/webp', 'webp'];
  if (bytes[0] === 0x89 && bytes.subarray(1, 4).toString() === 'PNG') return ['image/png', 'png'];
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return ['image/jpeg', 'jpg'];
  throw new Error(`${file} is not a webp, png or jpeg picture`);
}

async function inBatches<T>(items: T[], size: number, work: (item: T) => Promise<void>) {
  for (let i = 0; i < items.length; i += size) {
    await Promise.all(items.slice(i, i + size).map(work));
    process.stdout.write(`\r  ${Math.min(i + size, items.length)} / ${items.length}`);
  }
  if (items.length) process.stdout.write('\n');
}

async function main() {
  const env = readEnv();
  const arabic = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'catalogs', 'hyperone-categories-ar.json'), 'utf8'));

  console.log('Reading the sheet…');
  const workbook = XLSX.read(fs.readFileSync(xlsxPath!));
  const sheet = workbook.Sheets.Products;
  if (!sheet) throw new Error('The sheet has no "Products" page');
  const rows = XLSX.utils.sheet_to_json<HyperOneRow>(sheet, { defval: null });
  const products = rows.map((row) => mapHyperOneRow(row, arabic));
  const skus = new Set<string>();
  for (const product of products) {
    if (skus.has(product.sku)) throw new Error(`SKU ${product.sku} appears twice in the sheet`);
    skus.add(product.sku);
  }

  console.log('Reading the pictures…');
  const allImages = imageIndex(imagesDir!);
  // Empty files in the zips are pictures that were never downloaded.
  const images = new Map([...allImages].filter(([, source]) => source.size > 0));
  const empty = allImages.size - images.size;
  const missing = products.filter((p) => p.imageFile && !images.has(p.imageFile));
  console.log(`  ${products.length} products, ${images.size} pictures, ${empty} empty picture files, ${missing.length} products without a picture`);
  if (missing.length) {
    const list = path.resolve('hyperone-missing-pictures.txt');
    fs.writeFileSync(list, missing.map((p) => `${p.sku}\t${p.imageFile}\t${p.name}`).join('\n'));
    console.log(`  The list of products without a picture is in ${list}`);
  }

  if (dryRun && !(env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY)) {
    const readable = products.filter((p) => images.has(p.imageFile));
    for (const product of readable.slice(0, 50)) contentType(product.imageFile, images.get(product.imageFile)!.read());
    console.log(`Dry run without keys: the sheet and ${readable.length} pictures are readable. Nothing was changed.`);
    return;
  }

  const secret = env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY;
  const r2Key = env.CLOUDFLARE_R2_ACCESS_KEY_ID || env.R2_ACCESS_KEY_ID;
  const r2Secret = env.CLOUDFLARE_R2_SECRET_ACCESS_KEY || env.R2_SECRET_ACCESS_KEY;
  if (!secret) throw new Error('SUPABASE_SECRET_KEY is missing from .env');
  if (!r2Key || !r2Secret) throw new Error('CLOUDFLARE_R2_ACCESS_KEY_ID / CLOUDFLARE_R2_SECRET_ACCESS_KEY are missing from .env');

  const supabase = createClient(env.SUPABASE_URL || env.VITE_SUPABASE_URL || SUPABASE_URL, secret, {
    auth: { persistSession: false },
  });
  const accountId = env.CLOUDFLARE_R2_ACCOUNT_ID || '14521cdfec73fa908fbf7e760fae362a';
  const r2 = new S3Client({
    region: 'auto',
    forcePathStyle: true,
    endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
    credentials: { accessKeyId: r2Key, secretAccessKey: r2Secret },
    requestChecksumCalculation: 'WHEN_REQUIRED',
  });
  const bucket = env.CLOUDFLARE_R2_BUCKET || env.R2_BUCKET || 'sangoub';

  const { data: store, error: storeError } = await supabase
    .from('stores').select('id, name, catalog_on_demand').eq('id', STORE_ID).single();
  if (storeError || !store) throw new Error(`The HyperOne store was not found: ${storeError?.message}`);
  if (!store.catalog_on_demand) throw new Error('The HyperOne store must load its products on demand before importing');

  console.log('Reading products already saved…');
  const existing = new Map<string, { id: string; image_key: string | null }>();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from('products')
      .select('id, merchant_pos_sku, image_key').eq('store_id', STORE_ID)
      .order('id').range(from, from + 999);
    if (error) throw new Error(error.message);
    for (const row of data) if (row.merchant_pos_sku) existing.set(row.merchant_pos_sku, row);
    if (data.length < 1000) break;
  }
  console.log(`  ${existing.size} already saved`);

  type Ready = MappedProduct & { id: string; image_key: string | null };
  const ready: Ready[] = products.map((p) => ({
    ...p,
    id: existing.get(p.sku)?.id ?? randomUUID(),
    image_key: existing.get(p.sku)?.image_key ?? null,
  }));
  const toUpload = ready.filter((p) => !p.image_key && p.imageFile && images.has(p.imageFile));

  if (dryRun) {
    console.log(`Dry run: ${toUpload.length} pictures would be uploaded and ${ready.length} products saved. Nothing was changed.`);
    return;
  }

  console.log(`Uploading ${toUpload.length} pictures…`);
  let failedUploads = 0;
  await inBatches(toUpload, 12, async (product) => {
    try {
      const bytes = images.get(product.imageFile)!.read();
      if (bytes.length > MAX_IMAGE_BYTES) throw new Error('larger than 5 MB');
      const [type, extension] = contentType(product.imageFile, bytes);
      const key = `catalog/products/${product.id}/${randomUUID()}.${extension}`;
      await r2.send(new PutObjectCommand({
        Bucket: bucket, Key: key, Body: bytes, ContentType: type,
        CacheControl: 'public, max-age=31536000, immutable',
      }));
      product.image_key = key;
    } catch (error) {
      failedUploads++;
      console.warn(`\n  Picture of ${product.sku} failed: ${(error as Error).message}`);
    }
  });

  console.log(`Saving ${ready.length} products…`);
  const now = new Date().toISOString();
  const records = ready.map((p) => ({
    id: p.id,
    store_id: STORE_ID,
    name: p.name,
    name_en: p.name_en,
    description: p.description,
    price: p.price,
    original_price: p.original_price,
    badge: p.badge,
    category: p.category,
    category_path: p.category_path,
    is_available: p.is_available,
    stock_quantity: p.stock_quantity,
    is_popular: p.is_popular,
    merchant_pos_sku: p.merchant_pos_sku,
    barcode: p.barcode,
    image_key: p.image_key,
    image_url: p.image_key ? `/api/catalog-images?key=${encodeURIComponent(p.image_key)}` : null,
    image_type: 'grocery',
    archived: false,
    options: [],
    updated_at: now,
  }));
  await inBatches(
    Array.from({ length: Math.ceil(records.length / 500) }, (_, i) => records.slice(i * 500, i * 500 + 500)),
    1,
    async (batch) => {
      const { error } = await supabase.from('products').upsert(batch, { onConflict: 'id' });
      if (error) throw new Error(`Saving products failed: ${error.message}`);
    },
  );

  const withoutPicture = records.filter((r) => !r.image_key).length;
  console.log(`Done: ${records.length} products saved, ${records.filter((r) => r.is_available).length} available, ${withoutPicture} without a picture, ${failedUploads} picture uploads failed.`);
  if (failedUploads) console.log('Run the same command again to retry the failed pictures.');
}

main().catch((error) => {
  console.error(`\nImport stopped: ${error.message}`);
  process.exit(1);
});
