import test from "node:test";
import assert from "node:assert/strict";
import { filterActivityTypes, storeActivityPresets } from "./storeActivityTypes";

test("without a query returns the selected category presets", () => {
  assert.deepEqual(filterActivityTypes("cafe", ""), storeActivityPresets.cafe);
  assert.deepEqual(filterActivityTypes("cafe", "   "), storeActivityPresets.cafe);
});

test("query searches all categories, selected category first", () => {
  const result = filterActivityTypes("restaurant", "صيدل");
  assert.deepEqual(result, ["صيدلية وعناية طبية"]);
  const mixed = filterActivityTypes("breakfast", "فطا");
  assert.equal(mixed[0], "فطار");
  assert.ok(mixed.includes("مطعم أكلات شعبية وفطار"));
});

test("matching ignores hamza and taa marbuta differences", () => {
  assert.ok(filterActivityTypes("supermarket", "اسماك").includes("مطعم أسماك ومأكولات بحرية"));
  assert.ok(filterActivityTypes("pharmacy", "صيدليه").includes("صيدلية وعناية طبية"));
});

test("every category has at least one preset and no duplicates", () => {
  for (const [key, list] of Object.entries(storeActivityPresets)) {
    assert.ok(list.length > 0, key);
    assert.equal(new Set(list).size, list.length, key);
  }
});
