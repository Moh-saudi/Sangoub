import { randomUUID } from 'node:crypto';
import { merchantReadModel } from './merchantReadModels.ts';
import { sharedCatalogPage, linkCatalogProduct, catalogDefinition } from './sharedCatalog.ts';
import { AdminError, validId } from './adminRequest.ts';
import { canPrepareOrder, resolveAuthorizedStoreId, type OperationIdentity } from './operations.ts';
import { supabaseAdminClient } from './supabaseAdmin.ts';
import { PRODUCT_TERMS, STORE_TERMS, withPrivateTerms } from '../src/utils/privateTerms.ts';
import { recordStaffEvent } from './staffLog.ts';

export const merchantActions = [
  'store-dashboard', 'store-products', 'shared-catalog', 'store-customers', 'store-payments', 'store-figures',
  'link-catalog-product', 'create-merchant-product', 'update-merchant-product', 'set-product-image',
  'set-product-archived', 'save-product', 'set-product-stock',
  'set-product-inventory', 'set-product-price', 'set-product-offer', 'set-store-status', 'legacy-prepare',
];

const storeView = (stored: any, row = withPrivateTerms(stored)) => ({
  id: row.id, name: row.name, nameEn: row.name_en || '', type: row.type || '', category: row.category || '',
  status: row.status || 'closed', minOrder: Number(row.min_order) || 0, deliveryFee: Number(row.delivery_fee) || 0,
  deliveryTime: row.delivery_time || '', locationInDistrict: row.location_in_district || '', logo: row.logo || '',
  banner: row.banner || '', imageUrl: row.logo || '', commissionRate: Number(row.commission_rate) || 0,
  taxRate: Number(row.tax_rate) || 0, taxRegistrationNumber: row.tax_registration_number || row.tax_number || '',
  pricesIncludeTax: row.prices_include_tax === true,
});

const productView = (stored: any, row = withPrivateTerms(stored)) => ({
  id: row.id, storeId: row.store_id, storeName: row.store_name || '', name: row.name, nameEn: row.name_en || '',
  description: row.description || '', price: Number(row.price) || 0,
  merchantPrice: row.merchant_price == null ? undefined : Number(row.merchant_price),
  originalPrice: row.original_price == null ? undefined : Number(row.original_price), category: row.category || 'عام',
  categoryId: row.category_id || undefined, barcode: row.barcode || '', merchantPosSku: row.merchant_pos_sku || '',
  verticalId: row.vertical_id || undefined, imageType: row.image_type || '', imageUrl: row.image_url || '',
  imageKey: row.image_key || undefined, inStock: row.is_available !== false, archived: row.archived === true,
  badge: row.badge || '', isPopular: row.is_popular === true, optionGroups: row.options || [],
  stockQuantity: Number(row.stock_quantity) || 0, minStockAlert: Number(row.min_stock_alert) || 0,
  maxPerOrder: Number(row.max_per_order) || 99, catalogProductId: row.catalog_product_id || undefined,
  offerTitle: row.offer_title || '', isOccasion: row.is_occasion === true, occasionName: row.occasion_name || '',
  offerStartDate: row.offer_start_date || '', offerEndDate: row.offer_end_date || '',
});

export async function merchantAction(input: any, context: OperationIdentity) {
  const { actor, staff, role } = context;
  if (!context.verified || !['restaurant', 'admin'].includes(role)) throw new AdminError(403, 'الحساب غير مرتبط بمتجر معتمد.');
  const storeId = resolveAuthorizedStoreId(context, input.storeId);
  validId(storeId);

  if (['store-customers', 'store-payments', 'store-figures'].includes(input.action)) return merchantReadModel(input, context);
  if (input.action === 'shared-catalog') {
    let storeType = typeof input.storeType === 'string' ? input.storeType : undefined;
    let storeCategory = typeof input.storeCategory === 'string' ? input.storeCategory : undefined;
    if (!input.includeAll && (!storeType && !storeCategory)) {
      try {
        const { data: st } = await supabaseAdminClient().from('stores').select('type, category').eq('id', storeId).maybeSingle();
        if (st) {
          storeType = st.type || undefined;
          storeCategory = st.category || undefined;
        }
      } catch {}
    }
    return sharedCatalogPage(undefined, input.cursor, input.query || '', {
      storeType,
      storeCategory,
      category: typeof input.category === 'string' ? input.category : undefined,
      includeAll: Boolean(input.includeAll),
    });
  }
  if (input.action === 'link-catalog-product') return linkCatalogProduct(input, context);

  const client = supabaseAdminClient();
  if (input.action === 'store-products' || input.action === 'store-dashboard') {
    const [{ data: store, error: storeError }, { data: rows, error: productsError }] = await Promise.all([
      client.from('stores').select(`*,${STORE_TERMS}`).eq('id', storeId).maybeSingle(),
      (() => {
        let query = client.from('products').select(`*,stores(name),${PRODUCT_TERMS}`).eq('store_id', storeId).order('id', { ascending: true }).limit(101);
        if (input.cursor !== undefined) {
          if (typeof input.cursor !== 'string' || !/^[0-9a-f-]{36}$/i.test(input.cursor)) throw new AdminError(400, 'مؤشر الصفحة غير صالح.');
          query = query.gt('id', input.cursor);
        }
        return query;
      })(),
    ]);
    if (productsError) throw new AdminError(503, 'تعذر تحميل منتجات المتجر.');
    if (input.action === 'store-products') {
      const products = rows || [];
      return { products: products.slice(0, 100).map((row: any) => productView({ ...row, store_name: row.stores?.name })), productsNextCursor: products.length > 100 ? products[99].id : null };
    }
    if (storeError) throw new AdminError(503, 'تعذر تحميل المتجر.');
    if (!store) throw new AdminError(404, 'المتجر غير موجود.');
    const products = rows || [];
    return {
      stores: [storeView(store)],
      products: products.slice(0, 100).map((row: any) => productView({ ...row, store_name: store.name })),
      productsNextCursor: products.length > 100 ? products[99].id : null,
      orders: [],
    };
  }

  if (input.action === 'legacy-prepare') {
    validId(input.id);
    if (!['preparing', 'ready'].includes(input.next)) throw new AdminError(400, 'مرحلة التحضير غير صالحة.');
    const { data: order, error } = await client.from('orders').select('id,status,store_id,store_ids,kitchen_status,payment_method,payment_status,payment_confirmed_at,fulfillment_version,updated_at')
      .eq('id', input.id).maybeSingle();
    if (error) throw new AdminError(503, 'تعذر قراءة الطلب.');
    if (!order || order.fulfillment_version === 2) throw new AdminError(403, 'الطلب غير متاح لهذا المسار.');
    const storeIds: string[] = order.store_ids?.length ? order.store_ids : [order.store_id];
    if (!storeIds.includes(storeId)) throw new AdminError(403, 'الطلب غير متاح لهذا المسار.');
    const mapped = { paymentMethod: order.payment_method, paymentStatus: order.payment_status, paymentConfirmedAt: order.payment_confirmed_at };
    if (!canPrepareOrder(mapped) || !['received', 'preparing'].includes(order.status)) throw new AdminError(409, 'الطلب غير متاح للتحضير.');
    const current = order.kitchen_status || {};
    const old = current[storeId] || (storeIds.length === 1 ? order.status : 'received');
    if (!((old === 'received' && input.next === 'preparing') || (old === 'preparing' && input.next === 'ready'))) throw new AdminError(409, 'راجع مرحلة التحضير الحالية.');
    const kitchenStatus = { ...current, [storeId]: input.next };
    const allReady = storeIds.every(id => kitchenStatus[id] === 'ready');
    const nextStatus = allReady ? 'ready' : 'preparing';
    const changedAt = new Date().toISOString();
    const update = client.from('orders').update({
      kitchen_status: kitchenStatus, status: nextStatus, updated_at: changedAt,
      ...(allReady ? { ready_at: changedAt } : {}),
    }).eq('id', input.id).eq('status', order.status);
    const conditionalUpdate = order.updated_at
      ? update.eq('updated_at', order.updated_at)
      : update.is('updated_at', null);
    const { data: updated, error: updateError } = await conditionalUpdate.select('id').maybeSingle();
    if (updateError) throw new AdminError(503, 'تعذر تحديث تحضير الطلب.');
    if (!updated) throw new AdminError(409, 'تغيرت حالة الطلب. حدّث القائمة وحاول مجددًا.');
    await recordStaffEvent({ storeId, orderId: input.id, actorId: actor.uid, action: input.next === 'ready' ? 'ready' : 'accepted' });
    return { ok: true, orderStatus: nextStatus } as const;
  }

  if (role !== 'admin' && staff?.duty !== 'manager') throw new AdminError(403, 'تعديل المنيو والمتجر متاح لمدير المتجر فقط.');
  if (input.action === 'create-merchant-product') {
    const name = typeof input.name === 'string' ? input.name.trim() : '';
    if (name.length < 2 || name.length > 120) throw new AdminError(400, 'اسم المنتج يجب أن يكون بين حرفين و120 حرفًا.');
    const nameEn = typeof input.nameEn === 'string' ? input.nameEn.trim().slice(0, 120) : '';
    const category = typeof input.category === 'string' && input.category.trim() ? input.category.trim().slice(0, 120) : 'أصناف متنوعة';
    const description = typeof input.description === 'string' ? input.description.trim().slice(0, 1000) : '';
    const rawPrice = Number(input.merchantPrice ?? input.price);
    if (!Number.isFinite(rawPrice) || rawPrice < 0 || rawPrice > 100000) throw new AdminError(400, 'أدخل سعر بيع صالح للمنتج.');
    const merchantPrice = Math.round(rawPrice * 100) / 100;
    const barcode = typeof input.barcode === 'string' ? input.barcode.trim().slice(0, 80) : '';
    const rawStock = input.stockQuantity === undefined ? 50 : Number(input.stockQuantity);
    if (!Number.isFinite(rawStock) || rawStock < 0 || rawStock > 1000000) throw new AdminError(400, 'الكمية المتوفرة غير صالحة.');
    const rawMax = input.maxPerOrder === undefined ? 20 : Number(input.maxPerOrder);
    if (!Number.isFinite(rawMax) || rawMax < 1 || rawMax > 1000) throw new AdminError(400, 'الحد الأقصى للطلب غير صالح.');
    const inStock = input.inStock !== false;

    let imageUrl = '';
    if (typeof input.imageUrl === 'string' && input.imageUrl.trim()) {
      const candidate = input.imageUrl.trim();
      if (candidate.length > 500 || (!candidate.startsWith('https://') && !candidate.startsWith('http://') && !candidate.startsWith('/'))) {
        throw new AdminError(400, 'رابط صورة المنتج غير صالح.');
      }
      imageUrl = candidate;
    }

    let optionGroups: any[] = [];
    if (Array.isArray(input.optionGroups) && input.optionGroups.length > 0) {
      optionGroups = catalogDefinition({ optionGroups: input.optionGroups }).optionGroups || [];
    }

    const { data: existingDup } = await client
      .from('products')
      .select('id, name')
      .eq('store_id', storeId)
      .eq('archived', false)
      .ilike('name', name)
      .limit(10);
    if (Array.isArray(existingDup) && existingDup.some((row: any) => String(row.name || '').trim().toLowerCase() === name.toLowerCase())) {
      throw new AdminError(409, 'يوجد منتج بنفس الاسم بالفعل في متجرك.');
    }

    const { data: storeRow } = await client.from('stores').select('name').eq('id', storeId).maybeSingle();
    const id = randomUUID();
    const now = new Date().toISOString();
    const { data: inserted, error: insertError } = await client
      .from('products')
      .insert({
        id,
        store_id: storeId,
        name,
        name_en: nameEn,
        description,
        merchant_price: merchantPrice,
        price: merchantPrice,
        category,
        barcode,
        stock_quantity: Math.floor(rawStock),
        max_per_order: Math.floor(rawMax),
        is_available: inStock,
        archived: false,
        image_url: imageUrl,
        merchant_options: optionGroups,
        updated_at: now,
      })
      .select('*')
      .single();

    if (insertError || !inserted) {
      throw new AdminError(503, 'تعذر إضافة المنتج الجديد. تأكد من الحقول وحاول مجددًا.');
    }

    try {
      await client.from('audit_logs').insert({
        actor_id: actor?.uid || null,
        actor_email: actor?.email || '',
        action: 'merchant-create-product',
        entity_type: 'products',
        entity_id: id,
        after_state: { storeId, name, category, merchantPrice },
        source: 'merchant-portal',
        status: 'success',
      });
    } catch {}

    return {
      ok: true,
      product: productView({ ...inserted, merchant_price: merchantPrice, options: optionGroups, store_name: storeRow?.name || '' }),
    };
  }
  if (input.action === 'set-store-status') {
    if (!['open', 'closed', 'busy'].includes(input.status)) throw new AdminError(400, 'حالة متجر غير صالحة.');
    const { error } = await client.from('stores').update({
      status: input.status, updated_at: new Date().toISOString(), stopped_at: input.status === 'closed' ? new Date().toISOString() : null,
    }).eq('id', storeId);
    if (error) throw new AdminError(503, 'تعذر تحديث حالة المتجر.');
    return { ok: true };
  }

  validId(input.id);
  const { data: product, error: productError } = await client.from('products').select(`*,${PRODUCT_TERMS}`).eq('id', input.id).eq('store_id', storeId).maybeSingle();
  if (productError) throw new AdminError(503, 'تعذر قراءة المنتج.');
  if (!product) throw new AdminError(404, 'المنتج غير موجود في متجرك.');
  if (input.action === 'save-product') throw new AdminError(409, 'اختر المنتج من الكتالوج العام بدل إنشاء نسخة جديدة.');
  const patch: Record<string, any> = { updated_at: new Date().toISOString() };
  if (input.action === 'update-merchant-product') {
    if (product.archived) throw new AdminError(400, 'المنتج المؤرشف غير متاح للتعديل.');
    const name = typeof input.name === 'string' ? input.name.trim() : '';
    if (name.length < 2 || name.length > 120) throw new AdminError(400, 'اسم المنتج يجب أن يكون بين حرفين و120 حرفًا.');
    const nameEn = typeof input.nameEn === 'string' ? input.nameEn.trim().slice(0, 120) : '';
    const category = typeof input.category === 'string' ? input.category.trim().slice(0, 120) : '';
    if (!category) throw new AdminError(400, 'يرجى تحديد القسم أو التصنيف.');
    const description = typeof input.description === 'string' ? input.description.trim().slice(0, 1000) : '';
    const rawPrice = Number(input.merchantPrice ?? input.price);
    if (!Number.isFinite(rawPrice) || rawPrice < 0 || rawPrice > 100000) throw new AdminError(400, 'أدخل سعر بيع صالح للمنتج.');
    const merchantPrice = Math.round(rawPrice * 100) / 100;

    const { data: existingDup } = await client
      .from('products')
      .select('id, name')
      .eq('store_id', storeId)
      .eq('archived', false)
      .neq('id', product.id)
      .ilike('name', name)
      .limit(10);
    if (Array.isArray(existingDup) && existingDup.some((row: any) => String(row.name || '').trim().toLowerCase() === name.toLowerCase())) {
      throw new AdminError(409, 'يوجد منتج بنفس الاسم بالفعل في متجرك.');
    }

    patch.name = name;
    patch.name_en = nameEn;
    patch.category = category;
    patch.description = description;
    patch.merchant_price = merchantPrice;
    if (product.original_price != null && Number(product.original_price) < merchantPrice) {
      patch.original_price = null;
    }
    if (Array.isArray(input.optionGroups)) {
      patch.merchant_options = input.optionGroups.length > 0
        ? (catalogDefinition({ optionGroups: input.optionGroups }).optionGroups || [])
        : [];
    }

    const { data: updated, error: updateError } = await client
      .from('products')
      .update(patch)
      .eq('id', input.id)
      .eq('store_id', storeId)
      .select('*')
      .single();
    if (updateError || !updated) throw new AdminError(503, 'تعذر حفظ تعديلات المنتج.');

    const { data: storeRow } = await client.from('stores').select('name').eq('id', storeId).maybeSingle();
    try {
      await client.from('audit_logs').insert({
        actor_id: actor?.uid || null,
        actor_email: actor?.email || '',
        action: 'merchant-update-product',
        entity_type: 'products',
        entity_id: input.id,
        after_state: { storeId, name, category, merchantPrice, optionGroupsCount: Array.isArray(patch.merchant_options) ? patch.merchant_options.length : undefined },
        source: 'merchant-portal',
        status: 'success',
      });
    } catch {}

    return {
      ok: true,
      product: productView({ ...updated, merchant_price: merchantPrice, options: patch.merchant_options ?? withPrivateTerms(product).options, store_name: storeRow?.name || '' }),
    };
  }
  if (input.action === 'set-product-archived') {
    if (typeof input.archived !== 'boolean') throw new AdminError(400, 'حالة الأرشفة غير صالحة.');
    patch.archived = input.archived;
    if (input.archived) patch.is_available = false;
  } else if (input.action === 'set-product-stock') {
    if (typeof input.inStock !== 'boolean' || product.archived) throw new AdminError(400, 'المنتج غير متاح للتعديل.');
    patch.is_available = input.inStock;
  } else if (input.action === 'set-product-inventory') {
    if (product.archived) throw new AdminError(400, 'المنتج غير متاح للتعديل.');
    for (const [source, target, max] of [['stockQuantity','stock_quantity',1000000],['minStockAlert','min_stock_alert',10000],['maxPerOrder','max_per_order',1000]] as const) {
      const value = input[source];
      if (value === undefined) continue;
      if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > max || (source === 'maxPerOrder' && value < 1)) throw new AdminError(400, 'قيمة المخزون غير صالحة.');
      patch[target] = Math.floor(value);
    }
    if (typeof input.inStock === 'boolean') patch.is_available = input.inStock;
  } else if (input.action === 'set-product-image') {
    const candidate = typeof input.imageUrl === 'string' ? input.imageUrl.trim() : '';
    if (!candidate || candidate.length > 500 || (!candidate.startsWith('https://') && !candidate.startsWith('http://') && !candidate.startsWith('/'))) {
      throw new AdminError(400, 'رابط الصورة غير صالح.');
    }
    patch.image_url = candidate;
    if (typeof input.imageKey === 'string' && input.imageKey.trim()) {
      patch.image_key = input.imageKey.trim().slice(0, 300);
    }
  } else if (input.action === 'set-product-price') {
    if (!Number.isFinite(input.price) || input.price < 0 || input.price > 100000) throw new AdminError(400, 'سعر غير صالح.');
    // The merchant's own price; the database derives the app price.
    patch.merchant_price = input.price;
    if (Number(product.original_price) < input.price) patch.original_price = null;
  } else if (input.action === 'set-product-offer') {
    const allowedKeys = [
      'price', 'original_price', 'is_available', 'badge', 'offer_title',
      'offer_status', 'offer_proposed_price', 'offer_rejection_reason',
      'offer_start_date', 'offer_end_date',
    ] as const;
    const rawFields = (input.fields && typeof input.fields === 'object') ? input.fields : {};
    for (const key of allowedKeys) {
      if (Object.prototype.hasOwnProperty.call(rawFields, key)) {
        patch[key] = rawFields[key];
      }
    }
    const remaining: Record<string, any> = { ...patch };
    for (let attempt = 0; attempt < 8; attempt++) {
      const { error: offerErr } = await client.from('products').update(remaining).eq('id', input.id).eq('store_id', storeId);
      if (!offerErr) return { ok: true };
      const missingCol = String(offerErr.message || '').match(/Could not find the '([^']+)' column/)?.[1];
      if (missingCol && Object.prototype.hasOwnProperty.call(remaining, missingCol)) {
        delete remaining[missingCol];
        continue;
      }
      throw new AdminError(503, 'تعذر حفظ العرض.');
    }
    throw new AdminError(503, 'تعذر حفظ العرض.');
  } else {
    throw new AdminError(400, 'عملية غير صالحة.');
  }
  const { error: updateError } = await client.from('products').update(patch).eq('id', input.id).eq('store_id', storeId);
  if (updateError) throw new AdminError(503, 'تعذر حفظ تعديل المنتج.');
  if (input.action === 'set-product-image') {
    return { ok: true, imageUrl: patch.image_url };
  }
  return { ok: true };
}
