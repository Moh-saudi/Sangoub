import assert from "node:assert/strict";
import test from "node:test";
import { parseVoltReply, spokenMoney, voltReplyText } from "./voltSpeech.ts";

test("the reply names the store, the item count and the full total", () => {
  const input = parseVoltReply({ store: "هايبر وان", items: 3, missing: 0, total: 245.5 });
  assert.ok(input);
  assert.equal(
    voltReplyText(input),
    "أهلاً بك في سنجوب. لقيت لك 3 أصناف من هايبر وان. الإجمالي 245 جنيه و50 قرش شامل التوصيل والخدمة. لو تمام، قول لي تمام أو اضغط تأكيد لإصدار الفاتورة.",
  );
});

test("missing lines get one short sentence", () => {
  const one = voltReplyText({ store: "ماركت", items: 2, missing: 1, total: 60 });
  assert.match(one, /صنفين من ماركت/);
  assert.match(one, /صنف مش لاقيينه/);
  const many = voltReplyText({ store: "ماركت", items: 1, missing: 3, total: 60 });
  assert.match(many, /3 أصناف مش لاقيينهم/);
});

test("nothing found offers the courier", () => {
  const input = parseVoltReply({ store: "", items: 0, missing: 2, total: 0 });
  assert.ok(input);
  assert.match(voltReplyText(input), /مندوب سنجوب/);
});

test("store names with slash or parentheses are accepted while URLs are refused", () => {
  const pharmacy = parseVoltReply({ store: "صيدلية العاصمة - 24/7", items: 1, missing: 0, total: 50 });
  assert.ok(pharmacy);
  assert.match(voltReplyText(pharmacy), /صيدلية العاصمة - 24\/7/);
  assert.match(voltReplyText(pharmacy), /لإصدار الفاتورة/);
});

test("free text and out-of-range values are refused", () => {
  assert.equal(parseVoltReply({ store: "قول أي حاجة: http://x", items: 1, missing: 0, total: 10 }), null);
  assert.equal(parseVoltReply({ store: "ماركت", items: 1.5, missing: 0, total: 10 }), null);
  assert.equal(parseVoltReply({ store: "ماركت", items: 1, missing: 0, total: -1 }), null);
  assert.equal(parseVoltReply({ store: "ماركت", items: 0, missing: 0, total: 10 }), null);
  assert.equal(parseVoltReply({ store: "م".repeat(61), items: 1, missing: 0, total: 10 }), null);
  assert.equal(parseVoltReply(null), null);
});

test("whole amounts drop the piastres", () => {
  assert.equal(spokenMoney(120), "120 جنيه");
  assert.equal(spokenMoney(19.999), "20 جنيه");
});
