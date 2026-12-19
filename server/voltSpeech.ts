// Spoken reply for the grouped order ("طلب مجمّع"). The app sends counts and
// a total, never free text, so the public endpoint cannot be used to voice
// arbitrary sentences; the sentence itself is built here.

export type VoltReplyInput = {
  store: string;
  items: number;
  missing: number;
  total: number;
};

const STORE_NAME = /^[\p{L}\p{N} .'&\-/()،]{1,60}$/u;

function count(value: unknown, max: number): number | null {
  return Number.isInteger(value) && (value as number) >= 0 && (value as number) <= max
    ? (value as number)
    : null;
}

export function parseVoltReply(body: any): VoltReplyInput | null {
  const items = count(body?.items, 99);
  const missing = count(body?.missing, 99);
  const total = typeof body?.total === "number" && Number.isFinite(body.total) ? body.total : NaN;
  const store = typeof body?.store === "string" ? body.store.trim().replace(/\s+/g, " ") : "";
  if (items === null || missing === null || items + missing === 0) return null;
  if (items > 0 && (!STORE_NAME.test(store) || !(total > 0 && total <= 100000))) return null;
  return { store, items, missing, total: items > 0 ? total : 0 };
}

/** 245.5 -> "245 جنيه و50 قرش"; whole amounts drop the piastres. */
export function spokenMoney(total: number): string {
  const piastres = Math.round(total * 100);
  const pounds = Math.floor(piastres / 100);
  const rest = piastres % 100;
  return rest ? `${pounds} جنيه و${rest} قرش` : `${pounds} جنيه`;
}

function itemsPhrase(items: number): string {
  if (items === 1) return "صنف واحد";
  if (items === 2) return "صنفين";
  return items <= 10 ? `${items} أصناف` : `${items} صنف`;
}

export function voltReplyText({ store, items, missing, total }: VoltReplyInput): string {
  if (items === 0) {
    return "أهلاً بك في سنجوب. للأسف الأصناف دي مش متاحة في المتاجر المفتوحة دلوقتي، لكن تقدر تخلّي مندوب سنجوب يجيبها لك من أي مكان.";
  }
  let text = `أهلاً بك في سنجوب. لقيت لك ${itemsPhrase(items)} من ${store}. الإجمالي ${spokenMoney(total)} شامل التوصيل والخدمة.`;
  if (missing === 1) text += " وفيه صنف مش لاقيينه، تقدر تخلّي مندوب سنجوب يجيبه.";
  else if (missing > 1) text += ` وفيه ${itemsPhrase(missing)} مش لاقيينهم، تقدر تخلّي مندوب سنجوب يجيبهم.`;
  text += " لو تمام، قول لي تمام أو اضغط تأكيد لإصدار الفاتورة.";
  return text;
}
