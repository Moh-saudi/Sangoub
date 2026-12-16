import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';

const PUBLIC_ORIGIN = 'https://sangoub.el7lm.com';

function loadEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const file of ['.env', '.env.local', '.env.production']) {
    if (!fs.existsSync(file)) continue;
    for (const rawLine of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#') || !line.includes('=')) continue;
      const idx = line.indexOf('=');
      const key = line.slice(0, idx).trim();
      const val = line.slice(idx + 1).trim().replace(/^['"]|['"]$/g, '');
      if (val) env[key] = val;
    }
  }
  return env;
}

function isSupabaseStorageUrl(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.includes('supabase.co/storage')
  );
}

function isDataImage(value: unknown): value is string {
  return typeof value === 'string' && value.startsWith('data:image/');
}

function extractR2KeyFromSupabaseUrl(url: string, fallbackPrefix: string): string {
  const marker = '/catalog-images/';
  const markerIdx = url.indexOf(marker);
  if (markerIdx !== -1) {
    let rawPath = decodeURIComponent(url.slice(markerIdx + marker.length).split('?')[0]);
    rawPath = rawPath.replace(/^\/+/, '');
    if (rawPath) {
      return rawPath.startsWith('catalog/') ? rawPath : `catalog/${rawPath}`;
    }
  }
  const cleanUrl = url.split('?')[0];
  const extMatch = cleanUrl.match(/\.(webp|png|jpe?g|avif|gif)$/i);
  const ext = extMatch ? extMatch[1].toLowerCase().replace('jpeg', 'jpg') : 'webp';
  const hash = createHash('sha1').update(url).digest('hex').slice(0, 12);
  return `${fallbackPrefix}/${hash}.${ext}`;
}

function extensionFromContentType(contentType: string): string {
  const lower = contentType.toLowerCase();
  if (lower.includes('webp')) return 'webp';
  if (lower.includes('png')) return 'png';
  if (lower.includes('avif')) return 'avif';
  if (lower.includes('gif')) return 'gif';
  return 'jpg';
}

async function verifyStreamingEndpoint(key: string): Promise<boolean> {
  const verifyUrl = `${PUBLIC_ORIGIN}/api/catalog-images?key=${encodeURIComponent(key)}`;
  const res = await fetch(verifyUrl, { method: 'HEAD' });
  return res.ok;
}

async function main() {
  const apply = process.argv.includes('--apply');
  console.log(
    apply
      ? 'Running R2 storage migration in APPLY mode (--apply)...'
      : 'Running R2 storage migration in DRY-RUN mode (pass --apply to execute)...',
  );

  const env = loadEnv();
  const supabaseUrl = env.VITE_SUPABASE_URL;
  const supabaseKey = env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY;
  const r2AccessKeyId = env.CLOUDFLARE_R2_ACCESS_KEY_ID || env.R2_ACCESS_KEY_ID;
  const r2SecretKey = env.CLOUDFLARE_R2_SECRET_ACCESS_KEY || env.R2_SECRET_ACCESS_KEY;
  const r2Bucket = env.CLOUDFLARE_R2_BUCKET || env.R2_BUCKET || 'sangoub';
  const r2Endpoint =
    env.CLOUDFLARE_R2_S3_API ||
    (env.CLOUDFLARE_R2_ACCOUNT_ID
      ? `https://${env.CLOUDFLARE_R2_ACCOUNT_ID}.r2.cloudflarestorage.com`
      : '');

  if (!supabaseUrl || !supabaseKey) {
    throw new Error('Missing VITE_SUPABASE_URL or SUPABASE_SECRET_KEY in .env / .env.local');
  }
  if (apply && (!r2Endpoint || !r2AccessKeyId || !r2SecretKey)) {
    throw new Error('Missing Cloudflare R2 S3 credentials for --apply mode.');
  }

  const sb = createClient(supabaseUrl, supabaseKey, { auth: { persistSession: false } });
  const r2 =
    r2Endpoint && r2AccessKeyId && r2SecretKey
      ? new S3Client({
          region: 'auto',
          endpoint: r2Endpoint,
          credentials: {
            accessKeyId: r2AccessKeyId,
            secretAccessKey: r2SecretKey,
          },
        })
      : null;

  const migratedUrls = new Map<string, string>();
  let totalBytesUploaded = 0;
  let totalObjectsUploaded = 0;
  let totalDbRowsUpdated = 0;
  const failures: Array<{ target: string; reason: string }> = [];

  async function migrateUrlToR2(sourceUrl: string, fallbackPrefix: string): Promise<string> {
    const cached = migratedUrls.get(sourceUrl);
    if (cached) return cached;

    const key = extractR2KeyFromSupabaseUrl(sourceUrl, fallbackPrefix);
    const streamingUrl = `/api/catalog-images?key=${encodeURIComponent(key)}`;

    if (!apply) {
      migratedUrls.set(sourceUrl, streamingUrl);
      return streamingUrl;
    }

    const res = await fetch(sourceUrl);
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} fetching source image`);
    }
    const contentType = res.headers.get('content-type') || 'image/webp';
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length === 0) {
      throw new Error('Empty image body from source');
    }

    await r2!.send(
      new PutObjectCommand({
        Bucket: r2Bucket,
        Key: key,
        Body: buf,
        ContentType: contentType,
        CacheControl: 'public, max-age=31536000, immutable',
      }),
    );

    const verified = await verifyStreamingEndpoint(key);
    if (!verified) {
      throw new Error(`HEAD verification failed at ${PUBLIC_ORIGIN}${streamingUrl}`);
    }

    totalBytesUploaded += buf.length;
    totalObjectsUploaded += 1;
    migratedUrls.set(sourceUrl, streamingUrl);
    return streamingUrl;
  }

  async function migrateBase64ToR2(dataUri: string, keyPrefix: string): Promise<string> {
    const cached = migratedUrls.get(dataUri);
    if (cached) return cached;

    const match = dataUri.match(/^data:([^;]+);base64,(.+)$/s);
    if (!match) {
      throw new Error('Invalid data:image base64 format');
    }
    const contentType = match[1];
    const buf = Buffer.from(match[2], 'base64');
    const ext = extensionFromContentType(contentType);
    const key = `${keyPrefix}.${ext}`;
    const streamingUrl = `/api/catalog-images?key=${encodeURIComponent(key)}`;

    if (!apply) {
      migratedUrls.set(dataUri, streamingUrl);
      return streamingUrl;
    }

    await r2!.send(
      new PutObjectCommand({
        Bucket: r2Bucket,
        Key: key,
        Body: buf,
        ContentType: contentType,
        CacheControl: 'public, max-age=31536000, immutable',
      }),
    );

    const verified = await verifyStreamingEndpoint(key);
    if (!verified) {
      throw new Error(`HEAD verification failed at ${PUBLIC_ORIGIN}${streamingUrl}`);
    }

    totalBytesUploaded += buf.length;
    totalObjectsUploaded += 1;
    migratedUrls.set(dataUri, streamingUrl);
    return streamingUrl;
  }

  const tableSpecs: Array<{
    table: string;
    cols: string[];
    keyPrefix: (id: string, col: string) => string;
  }> = [
    { table: 'stores', cols: ['logo', 'banner'], keyPrefix: (id, col) => `catalog/stores/${id}-${col}` },
    { table: 'products', cols: ['image_url'], keyPrefix: (id) => `catalog/products/${id}/migrated` },
    { table: 'catalog_products', cols: ['image_url'], keyPrefix: (id) => `catalog/products/${id}/migrated` },
    { table: 'categories', cols: ['image_url'], keyPrefix: (id) => `catalog/categories/${id}` },
    { table: 'profiles', cols: ['avatar_url'], keyPrefix: (id) => `catalog/avatars/${id}` },
    { table: 'notifications', cols: ['image_url'], keyPrefix: (id) => `catalog/notifications/${id}` },
    { table: 'store_offers', cols: ['custom_image_url'], keyPrefix: (id) => `catalog/offers/${id}` },
  ];

  for (const spec of tableSpecs) {
    const { data, error } = await sb
      .from(spec.table)
      .select(`id,${spec.cols.join(',')}`)
      .limit(2000);
    if (error) {
      console.log(`- [${spec.table}] skipped (${error.message})`);
      continue;
    }

    let tableMatches = 0;
    let tableUpdated = 0;

    for (const row of data || []) {
      const patch: Record<string, string> = {};
      for (const col of spec.cols) {
        const val = (row as any)[col];
        if (isSupabaseStorageUrl(val)) {
          tableMatches++;
          try {
            patch[col] = await migrateUrlToR2(val, spec.keyPrefix(String((row as any).id), col));
          } catch (err: any) {
            failures.push({ target: `${spec.table}.${col}:${(row as any).id}`, reason: err?.message || String(err) });
          }
        } else if (isDataImage(val)) {
          tableMatches++;
          try {
            patch[col] = await migrateBase64ToR2(val, spec.keyPrefix(String((row as any).id), col));
          } catch (err: any) {
            failures.push({ target: `${spec.table}.${col}:${(row as any).id}`, reason: err?.message || String(err) });
          }
        }
      }

      if (Object.keys(patch).length > 0 && apply) {
        const { error: updErr } = await sb
          .from(spec.table)
          .update(patch)
          .eq('id', (row as any).id);
        if (updErr) {
          failures.push({ target: `${spec.table}:${(row as any).id}`, reason: updErr.message });
        } else {
          tableUpdated++;
          totalDbRowsUpdated++;
        }
      }
    }

    console.log(
      `- [${spec.table}] scanned=${(data || []).length}, found=${tableMatches}${apply ? `, updatedRows=${tableUpdated}` : ''}`,
    );
  }

  // Deep-scan app_content JSON values
  const { data: acRows, error: acErr } = await sb.from('app_content').select('*').limit(100);
  if (acErr) {
    console.log(`- [app_content] skipped (${acErr.message})`);
  } else {
    let acRefCount = 0;
    let acRowsUpdated = 0;

    async function transformNode(node: unknown, pathLabel: string): Promise<{ value: unknown; changed: boolean }> {
      if (typeof node === 'string') {
        if (isSupabaseStorageUrl(node)) {
          acRefCount++;
          const next = await migrateUrlToR2(node, 'catalog/app-content');
          return { value: next, changed: next !== node };
        }
        if (isDataImage(node)) {
          acRefCount++;
          const hash = createHash('sha1').update(pathLabel).digest('hex').slice(0, 10);
          const next = await migrateBase64ToR2(node, `catalog/app-content/${hash}`);
          return { value: next, changed: next !== node };
        }
        return { value: node, changed: false };
      }
      if (Array.isArray(node)) {
        let changed = false;
        const out = [];
        for (let i = 0; i < node.length; i++) {
          const res = await transformNode(node[i], `${pathLabel}[${i}]`);
          if (res.changed) changed = true;
          out.push(res.value);
        }
        return { value: changed ? out : node, changed };
      }
      if (node && typeof node === 'object') {
        let changed = false;
        const out: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(node)) {
          const res = await transformNode(v, `${pathLabel}.${k}`);
          if (res.changed) changed = true;
          out[k] = res.value;
        }
        return { value: changed ? out : node, changed };
      }
      return { value: node, changed: false };
    }

    for (const row of acRows || []) {
      const pkCol = (row as any).id !== undefined ? 'id' : (row as any).key !== undefined ? 'key' : null;
      const pkVal = pkCol ? (row as any)[pkCol] : null;
      if (!pkCol) continue;

      const patch: Record<string, unknown> = {};
      for (const [col, val] of Object.entries(row)) {
        if (col === pkCol) continue;
        try {
          const res = await transformNode(val, `app_content.${String(pkVal)}.${col}`);
          if (res.changed) patch[col] = res.value;
        } catch (err: any) {
          failures.push({ target: `app_content.${String(pkVal)}.${col}`, reason: err?.message || String(err) });
        }
      }

      if (Object.keys(patch).length > 0 && apply) {
        const { error: updErr } = await sb.from('app_content').update(patch).eq(pkCol, pkVal);
        if (updErr) {
          failures.push({ target: `app_content:${String(pkVal)}`, reason: updErr.message });
        } else {
          acRowsUpdated++;
          totalDbRowsUpdated++;
        }
      }
    }

    console.log(
      `- [app_content] scanned=${(acRows || []).length}, foundRefs=${acRefCount}, uniqueUrls=${migratedUrls.size}${apply ? `, updatedRows=${acRowsUpdated}` : ''}`,
    );
  }

  console.log('\n=== Summary ===');
  console.log(`Mode: ${apply ? 'APPLIED' : 'DRY-RUN'}`);
  console.log(`Unique media items queued/migrated: ${migratedUrls.size}`);
  if (apply) {
    console.log(`Objects uploaded & verified (200 OK on R2): ${totalObjectsUploaded}`);
    console.log(`Total uploaded size: ${(totalBytesUploaded / 1024).toFixed(1)} KB`);
    console.log(`Database rows updated: ${totalDbRowsUpdated}`);
  }
  if (failures.length > 0) {
    console.error('Failures:', failures);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Migration failed:', err?.message || err);
  process.exit(1);
});
