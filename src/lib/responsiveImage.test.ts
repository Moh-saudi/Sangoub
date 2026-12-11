import { test } from "node:test";
import assert from "node:assert/strict";
import { IMAGE_WIDTHS, responsiveImage, sizedImageUrl } from "./responsiveImage.ts";

const photo = "https://images.unsplash.com/photo-1?w=600&auto=format&fit=crop&q=80";

test("unsplash photos get a srcset of every width at lean quality", () => {
  const image = responsiveImage(photo, "45vw");
  assert.equal(image.sizes, "45vw");
  assert.equal(new URL(image.src).searchParams.get("w"), "480");
  const entries = image.srcSet!.split(", ");
  assert.equal(entries.length, IMAGE_WIDTHS.length);
  assert.ok(entries[0].endsWith(" 96w"));
  assert.equal(new URL(entries[0].split(" ")[0]).searchParams.get("q"), "70");
  assert.equal(new URL(entries[0].split(" ")[0]).searchParams.get("auto"), "format");
});

test("other images are passed through untouched", () => {
  assert.deepEqual(responsiveImage("/brand/logo.jpg", "40px"), { src: "/brand/logo.jpg" });
  const stored = "https://x.supabase.co/storage/v1/object/public/catalog-images/a.webp";
  assert.deepEqual(responsiveImage(stored, "40px"), { src: stored });
  assert.equal(sizedImageUrl("not a url", 100), "not a url");
});
