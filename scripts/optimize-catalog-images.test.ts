import { test } from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import {
  collectStrings,
  isConvertible,
  maxSideForPath,
  replaceUrls,
  storagePathFromUrl,
  toWebp,
  webpPath,
} from "./optimize-catalog-images.ts";

const BASE = "https://example.supabase.co";
const url = (p: string) => `${BASE}/storage/v1/object/public/catalog-images/${p}`;

test("only public catalog-images URLs map to storage paths", () => {
  assert.equal(storagePathFromUrl(url("catalog/stores/a/1.png?v=2"), BASE), "catalog/stores/a/1.png");
  assert.equal(storagePathFromUrl(url("catalog/x%20y.jpg"), BASE + "/"), "catalog/x y.jpg");
  assert.equal(storagePathFromUrl("https://images.unsplash.com/photo-1", BASE), null);
  assert.equal(
    storagePathFromUrl(`${BASE}/storage/v1/object/public/other/a.png`, BASE),
    null,
  );
});

test("each folder gets the size its largest slot needs", () => {
  assert.equal(maxSideForPath("catalog/stores/s1-logo/1.png"), 640);
  assert.equal(maxSideForPath("catalog/banners/slider/1.jpeg"), 1600);
  assert.equal(maxSideForPath("catalog/products/p/1.jpeg"), 1080);
  assert.equal(webpPath("catalog/banners/slider/1.jpeg"), "catalog/banners/slider/1.webp");
  assert.ok(isConvertible("a/b.JPG"));
  assert.ok(!isConvertible("a/b.webp"));
});

test("URLs are swapped deep inside app content without touching other text", () => {
  const map = new Map([[url("a.png"), url("a.webp")]]);
  const content = { campaigns: [{ image: url("a.png"), title: url("a.png") + " text" }], n: 3 };
  assert.deepEqual(replaceUrls(content, map), {
    campaigns: [{ image: url("a.webp"), title: url("a.png") + " text" }],
    n: 3,
  });
  assert.deepEqual(collectStrings(content), [url("a.png"), url("a.png") + " text"]);
});

test("a large PNG becomes a much smaller WebP within the size limit", async () => {
  const png = await sharp({
    create: { width: 3000, height: 1500, channels: 3, background: { r: 240, g: 90, b: 20 } },
  })
    .composite([
      {
        input: Buffer.from(
          '<svg width="3000" height="1500"><circle cx="900" cy="700" r="500" fill="#123"/><text x="1600" y="800" font-size="200">Sangoub</text></svg>',
        ),
      },
    ])
    .png()
    .toBuffer();
  const webp = await toWebp(png, 1600);
  assert.equal(webp.width, 1600);
  assert.equal(webp.height, 800);
  assert.ok(webp.data.length < png.length / 2);
  assert.equal((await sharp(webp.data).metadata()).format, "webp");
});
