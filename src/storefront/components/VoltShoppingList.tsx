import { useEffect, useMemo, useRef, useState } from 'react';
import { Camera, Mic, Square, SendHorizontal } from 'lucide-react';
import { compressTransferReceipt } from '../../lib/transferReceiptImage';
import { getSupabaseProducts } from '../../lib/supabase';
import { voltMoney } from '../../lib/voltDelivery';
import type { Product } from '../../types';
import { normalizeArabicText } from '../../utils/categoryMatching';
import { readShoppingList, useVoiceRecorder } from '../../utils/geminiClient';
import { isProductOrderableNow, matchStoreId } from '../../utils/storeAssets';
import { useStore } from '../context/StoreContext';
import type { VoltShoppingDraft } from '../voltDraft';

type ListLine = { name: string; quantity: number };

function searchText(text: string) {
  return normalizeArabicText(text)
    .replace(/[٠-٩]/g, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)))
    .replace(/[۰-۹]/g, digit => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)));
}

const groceryAliases: Record<string, string> = {
  معكرونه: 'مكرونه', مكرونا: 'مكرونه', مكارونه: 'مكرونه',
  شعريه: 'شعيريه', شعيره: 'شعيريه', اسباجتي: 'اسباجيتي', سباجيتي: 'اسباجيتي', اسبجتي: 'اسباجيتي',
  رز: 'ارز', rice: 'ارز',
  pasta: 'مكرونه', vermicelli: 'شعيريه', spaghetti: 'اسباجيتي',
  ساندوتش: 'سندوتش', ساندويتش: 'سندوتش', سندويتش: 'سندوتش',
  ساندويش: 'سندوتش', سندويش: 'سندوتش', سندونتش: 'سندوتش',
  ساندوتشات: 'سندوتش', سندوتشات: 'سندوتش', ساندويتشات: 'سندوتش', سندويتشات: 'سندوتش',
  sandwich: 'سندوتش',
  فلافل: 'طعميه', falafel: 'طعميه',
  بتنجان: 'باذنجان', بذنجان: 'باذنجان',
  شاورمه: 'شاورما', جبن: 'جبنه',
  شيكولاته: 'شوكولاته', شكولاته: 'شوكولاته',
  فراخ: 'دجاج', لحم: 'لحمه', عيش: 'خبز', حليب: 'لبن',
};

function groceryWords(text: string) {
  return (searchText(text).replace(/ـ/g, '').match(/[a-z\u0621-\u064a]+/g) ?? [])
    .map(word => word.replace(/^ال(?=.{2})/, ''))
    .filter(word => !['علبه', 'كيس', 'كيلو', 'جرام', 'عبوه', 'عايز', 'عايزه', 'محتاج', 'محتاجه', 'ممكن', 'هات', 'عندكم', 'عندك', 'لو', 'سمحت'].includes(word))
    .map(word => groceryAliases[word] ?? word);
}

function parseLine(text: string): ListLine {
  const line = text.trim().replace(/^[-•*]\s*/, '');
  const match = /^([\d٠-٩۰-۹]+)\s*[×xX]\s*(.+)$/.exec(line);
  return match ? { name: match[2].trim(), quantity: Number(searchText(match[1])) } : { name: line, quantity: 1 };
}

function parseShoppingList(text: string) {
  return text.split(/[\n,،]+/).map(parseLine).filter(line => line.name);
}

export function VoltShoppingList({ draft, onDraft, onCart }: {
  draft: VoltShoppingDraft; onDraft: (update: (draft: VoltShoppingDraft) => VoltShoppingDraft) => void;
  onCart: () => void;
}) {
  const { products, stores, cartItems, addToCart } = useStore();
  const lines = draft.reviewing ? parseShoppingList(draft.text) : [];
  const { choices } = draft;
  const [followup, setFollowup] = useState('');
  const lastMessage = useRef<HTMLDivElement>(null);
  useEffect(() => { lastMessage.current?.scrollIntoView({ block: 'start' }); }, [draft.text, draft.reviewing]);
  const [error, setError] = useState('');
  const [readingPhoto, setReadingPhoto] = useState(false);
  const [photoNotice, setPhotoNotice] = useState('');
  const photoInput = useRef<HTMLInputElement>(null);
  const photoRequest = useRef<AbortController | null>(null);
  const draftInput = useRef<HTMLTextAreaElement>(null);

  function editDraft(text: string) {
    onDraft(() => ({ text, reviewing: false, choices: {} }));
    setError('');
  }

  function applyRecognition(text: string) {
    onDraft(current => ({
      text: [current.text.trim(), text.trim()].filter(Boolean).join('\n'), reviewing: true, choices: current.choices,
    }));
    setError('');
    draftInput.current?.focus();
  }

  const voice = useVoiceRecorder(applyRecognition, 'list-voice');
  const busy = voice.isStarting || voice.isRecording || voice.isTranscribing || readingPhoto;
  useEffect(() => () => photoRequest.current?.abort(), []);

  async function readPhoto(file: File) {
    setError('');
    voice.clearVoiceError();
    setReadingPhoto(true);
    const controller = new AbortController();
    photoRequest.current = controller;
    try {
      const jpeg = await (file.type === 'image/jpeg' && file.size <= 1024 * 1024
        ? new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = reject;
          reader.readAsDataURL(file);
        }) : compressTransferReceipt(file)).catch(() => {
        throw new Error('اختر صورة واضحة للقائمة بحجم 20 ميغابايت أو أقل.');
      });
      if (controller.signal.aborted) return;
      const { text, needsReview } = await readShoppingList(jpeg.slice('data:image/jpeg;base64,'.length), controller.signal);
      if (!text.trim()) throw new Error('القائمة غير واضحة. جرّب صورة أخرى أو اكتب الأصناف.');
      applyRecognition(text);
      setPhotoNotice(needsReview ? 'في الصورة كتابة غير واضحة أو مقصوصة. راجع الأصناف والكميات وأكمل الناقص قبل البحث.' : 'راجع الأصناف والكميات قبل البحث.');
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'تعذرت قراءة القائمة.');
    } finally {
      if (!controller.signal.aborted) setReadingPhoto(false);
    }
  }

  const [extraProducts, setExtraProducts] = useState<Product[]>([]);
  const [searchPending, setSearchPending] = useState(false);
  useEffect(() => {
    if (!draft.reviewing) return;
    let active = true;
    const stems = new Set<string>();
    for (const line of parseShoppingList(draft.text)) {
      const first = groceryWords(line.name.split('|')[0])[0];
      if (!first) continue;
      const variants = [first, ...Object.keys(groceryAliases).filter(key => groceryAliases[key] === first)];
      for (const word of variants) if (word.length >= 2) stems.add(word.slice(0, 4));
    }
    async function lookup() {
      setSearchPending(true);
      const terms = [...stems];
      const found: Product[] = [];
      try {
        for (let i = 0; active && i < terms.length; i += 8) {
          found.push(...await getSupabaseProducts(undefined, terms.slice(i, i + 8)));
        }
        if (active) setExtraProducts(found);
      } finally {
        if (active) setSearchPending(false);
      }
    }
    void lookup();
    return () => { active = false; };
  }, [draft.reviewing, draft.text]);
  const catalog = useMemo(() => [...new Map([...extraProducts, ...products].map(p => [p.id, p])).values()], [extraProducts, products]);
  const cartStoreId = cartItems[0]?.product.storeId;
  const available = useMemo(() => catalog.filter(product =>
    isProductOrderableNow(product, stores) && !product.optionGroups?.some(group => group.required) &&
    (!cartStoreId || matchStoreId(cartStoreId, product.storeId))
  ), [catalog, stores, cartStoreId]);
  const orderableIds = useMemo(() => new Set(available.map(product => product.id)), [available]);
  const indexed = useMemo(() => catalog.filter(product => !product.archived).map(product => ({
    product, words: new Set(groceryWords(product.name + ' ' + (product.nameEn || ''))),
    heads: new Set([...groceryWords(product.name).slice(0, 2), ...groceryWords(product.nameEn || '').slice(0, 2)])
  })), [catalog]);
  const selectedProducts = lines.flatMap((line, index) => {
    const product = available.find(product => product.id === choices[index]);
    return product ? [{ product, quantity: line.quantity, index }] : [];
  });
  const storeId = cartStoreId || selectedProducts[0]?.product.storeId;

  function suggestions(name: string, selectedId?: string) {
    const words = groceryWords(name.split('|')[0]);
    if (!words.length) return [];
    const matches = indexed.flatMap(({ product, words: label, heads }) => {
      if (product.id === selectedId) return [];
      const count = words.filter(word => label.has(word)).length;
      // The asked-for item has to lead the product name, so "سكر" does not
      // bring up "جهاز قياس سكر الدم". Same rule as the app.
      const head = heads.has(words[0]);
      if (!count || (!head && (words.length < 2 || count !== words.length))) return [];
      return [{ product, score: (orderableIds.has(product.id) ? 100 : 0) + count + (count === words.length ? 10 : 0) + (head ? 5 : 0) }];
    }).sort((a, b) => b.score - a.score).map(match => match.product);
    const selected = available.find(product => product.id === selectedId && matchStoreId(storeId, product.storeId));
    return selected ? [selected, ...matches] : matches;
  }

  function review() {
    const message = draft.reviewing ? followup.trim() : draft.text.trim();
    if (!message) return;
    const items = parseShoppingList(message);
    if (items.some(line => line.quantity < 1 || line.quantity > 99)) {
      setError('عدد العبوات لكل صنف من 1 إلى 99.');
      return;
    }
    setError('');
    voice.clearVoiceError();
    onDraft(current => ({ ...current, text: current.reviewing ? current.text + '\n' + message : message, reviewing: true }));
    setFollowup('');
    setPhotoNotice('');
  }

  function addSelection() {
    const totals = new Map<string, { product: Product; quantity: number }>();
    for (const { product, quantity } of selectedProducts) {
      if (!matchStoreId(product.storeId, storeId)) {
        setError('اختر الأصناف من متجر واحد في كل سلة.');
        return;
      }
      totals.set(product.id, { product, quantity: quantity + (totals.get(product.id)?.quantity ?? 0) });
    }
    for (const { product, quantity } of totals.values()) {
      const inCart = cartItems.reduce((count, item) => count + (item.product.id === product.id ? item.quantity : 0), 0);
      if (quantity + inCart > Math.min(product.maxPerOrder ?? 99, product.stockQuantity ?? Infinity)) {
        setError(`الكمية المطلوبة من «${product.name}» تتجاوز الحد المتاح. عدّلها في القائمة.`);
        return;
      }
    }
    if (!totals.size) return;
    for (const { product, quantity } of totals.values()) addToCart(product, quantity);
    const added = new Set(selectedProducts.map(item => item.index));
    editDraft(lines.filter((_, index) => !added.has(index)).map(line => `${line.quantity} × ${line.name}`).join('\n'));
    onCart();
  }

  return (
    <div className="volt-chat">
      <div className="volt-chat-thread">
        {!draft.reviewing && <p className="volt-chat-bubble">محتاج إيه؟ اكتب طلبك، سجّل بصوتك أو صوّر القائمة.</p>}
        {photoNotice && <p className="volt-chat-bubble" role="status">{photoNotice}</p>}
      {lines.length > 0 && <div className="space-y-3 border-t border-slate-200 pt-3">
        <h3 className="font-extrabold">اختر الأصناف للسلة</h3>
        {lines.map((line, index) => {
          const matches = suggestions(line.name, choices[index]);
          return <div key={index} ref={index === lines.length - 1 ? lastMessage : undefined} className="volt-turn">
            <button type="button" className="volt-chat-sent" title="تعديل قائمة الطلبات" onClick={() => { editDraft(draft.text); setFollowup(''); requestAnimationFrame(() => draftInput.current?.focus()); }}>{line.quantity > 1 ? line.quantity + ' × ' : ''}{line.name}</button>
            {!matches.length && <p className="volt-chat-bubble">{searchPending ? 'بدوّر في المتاجر…' : 'مالقيتش منتج مطابق. جرّب اسم الصنف أو الماركة.'}</p>}
            {matches.length > 0 && <div className="volt-offers" aria-label={'اقتراحات ' + line.name}>
              {matches.map(product => {
                const merchant = stores.find(store => store.id === product.storeId) ?? stores.find(store => matchStoreId(store.id, product.storeId));
                const selectable = orderableIds.has(product.id) && (!storeId || matchStoreId(product.storeId, storeId));
                const chosen = product.id === choices[index];
                return <button type="button" key={product.id} className="volt-offer" disabled={!selectable} aria-pressed={chosen}
                  onClick={() => onDraft(current => ({ ...current, choices: { ...current.choices, [index]: chosen ? '' : product.id } }))}>
                  {product.imageUrl && <img src={product.imageUrl} loading="lazy" alt="" onError={event => { event.currentTarget.hidden = true; }} />}
                  <strong>{product.name}</strong><span>{merchant?.name || product.storeName}</span>
                  <b>{voltMoney(product.price)}</b>
                  <small>{merchant?.deliveryTime ? 'التوصيل المتوقع: ' + merchant.deliveryTime : 'مدة التوصيل غير محددة'}</small>
                  <small>{chosen ? 'تم الاختيار ✓' : selectable ? 'اختَر المنتج' : 'غير متاح للإضافة لهذه السلة'}</small>
                </button>;
              })}
            </div>}
          </div>;
        })}
        <button type="button" className="min-h-11 w-full rounded-xl bg-[#a83800] px-4 text-sm font-bold text-white disabled:opacity-50"
          disabled={!selectedProducts.length || busy} onClick={addSelection}>أضف الأصناف المختارة إلى السلة</button>
      </div>}
      </div>
      <footer className="volt-chat-footer">
        {busy && <p role="status">{voice.isStarting ? 'اسمح باستخدام الميكروفون…' : voice.isRecording ? 'جارٍ التسجيل… اضغط المربع للإيقاف' : readingPhoto ? 'جارٍ قراءة الصورة…' : 'جارٍ تحويل الصوت إلى طلب…'}</p>}
        {(error || voice.voiceError) && <p role="alert">{error || voice.voiceError}</p>}
        <div className="volt-chat-controls">
          <div className="volt-chat-field">
            <textarea ref={draftInput} rows={1} enterKeyHint="send"
              onKeyDown={event => {
                if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
                event.preventDefault();
                if (!event.repeat && !busy) review();
              }} aria-label="اكتب طلبك" placeholder={draft.reviewing ? 'أضف صنفًا…' : 'اكتب طلبك…'}
              maxLength={16000} disabled={busy} value={draft.reviewing ? followup : draft.text}
              onChange={event => draft.reviewing ? setFollowup(event.target.value) : editDraft(event.target.value)} />
            <button type="button" title="صوّر القائمة" aria-label="صوّر القائمة" disabled={busy} onClick={() => photoInput.current?.click()}><Camera size={22} /></button>
            <input ref={photoInput} type="file" accept="image/*" capture="environment" hidden
              onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void readPhoto(file); }} />
          </div>
          {voice.isRecording ? <button className="volt-chat-stop" type="button" aria-label="إيقاف التسجيل" title="إيقاف التسجيل" onClick={voice.stopRecording}><Square size={19} fill="currentColor" /></button>
            : (draft.reviewing ? followup : draft.text).trim() ? <button className="volt-chat-action" type="button" aria-label="إرسال الطلب" title="إرسال الطلب" disabled={busy} onClick={review}><SendHorizontal size={21} style={{transform:'scaleX(-1)'}} /></button>
            : <button className="volt-chat-action" type="button" aria-label="سجّل بصوتك" title="سجّل بصوتك" disabled={busy} onClick={voice.startRecording}><Mic size={22} /></button>}
        </div>
      </footer>
    </div>
  );
}
