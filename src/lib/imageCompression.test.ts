import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX_IMAGE_SIDE, targetSize, webpName, compressImageForUpload } from "./imageCompression.ts";

test("large photos are scaled down to the collection's longest side", () => {
  assert.deepEqual(targetSize(4000, 3000, MAX_IMAGE_SIDE.products), { width: 1080, height: 810 });
  assert.deepEqual(targetSize(3000, 4000, MAX_IMAGE_SIDE.stores), { width: 480, height: 640 });
});

test("small images are never upscaled", () => {
  assert.deepEqual(targetSize(300, 200, MAX_IMAGE_SIDE.banners), { width: 300, height: 200 });
});

test("compressed files get a .webp name", () => {
  assert.equal(webpName("burger.final.PNG"), "burger.final.webp");
  assert.equal(webpName(".png"), "image.webp");
});

test("without a browser canvas the original file is kept", async () => {
  const file = new File([new Uint8Array([1, 2, 3])], "a.png", { type: "image/png" });
  assert.equal(await compressImageForUpload(file, "products"), file);
});
