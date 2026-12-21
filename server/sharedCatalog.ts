import { createHash } from 'node:crypto';
import { AdminError, validId } from './adminRequest.ts';
import { resolveAuthorizedStoreId } from './operations.ts';
import { supabaseAdminClient } from './supabaseAdmin.ts';
import {
  isCategoryAllowedForStore,
  normalizeStoreVertical,
} from '../src/utils/catalogFiltering.ts';

export { isCategoryAllowedForStore, normalizeStoreVertical };

const definitionFields = ['name','description','category','imageType','imageUrl','optionGroups'] as const;
export const catalogOfferKey = (storeId: string, catalogId: string) => createHash('sha256').update(storeId+'\0'+catalogId).digest('hex');

export function catalogDefinition(data: any) {
  const definition: any = Object.fromEntries(definitionFields.filter(key => data[key] !== undefined).map(key => [key,data[key]]));
  if (data.optionGroups !== undefined) {
    if (!Array.isArray(data.optionGroups) || data.optionGroups.length > 20) throw new AdminError(400,'مجموعات خيارات المنتج غير صالحة.');
    definition.optionGroups = data.optionGroups.map((group: any,index: number) => {
      if (typeof group?.title !== 'string' || !group.title.trim() || group.title.length > 120 || !Array.isArray(group.options) || group.options.length < 1 || group.options.length > 40) throw new AdminError(400,'راجع خيارات المنتج العام.');
      const groupType = ['bread','size','style','custom'].includes(group.groupType) ? group.groupType : undefined;
      const selectionType = ['single','multiple'].includes(group.selectionType) ? group.selectionType : undefined;
      const type = ['radio','checkbox'].includes(group.type) ? group.type : (selectionType === 'multiple' ? 'checkbox' : selectionType === 'single' ? 'radio' : undefined);
      return {
        id: typeof group.id === 'string' ? group.id.slice(0,128) : 'group-'+index,
        title: group.title.trim(),
        required: group.required === true,
        ...(group.multiple === true ? { multiple: true } : {}),
        ...(groupType ? { groupType } : {}),
        ...(selectionType ? { selectionType } : {}),
        ...(type ? { type } : {}),
        ...(typeof group.sortOrder === 'number' && Number.isFinite(group.sortOrder) ? { sortOrder: group.sortOrder } : {}),
        ...(group.isAddonGroup === true ? { isAddonGroup: true } : {}),
        ...(typeof group.addonGroupCode === 'string' && group.addonGroupCode.trim() ? { addonGroupCode: group.addonGroupCode.trim().slice(0,120) } : {}),
        ...(Array.isArray(group.allowedCategories) ? { allowedCategories: group.allowedCategories.filter((c: any) => typeof c === 'string').slice(0,30) } : {}),
        options: group.options.map((option: any, optIdx: number) => {
          if (typeof option?.name !== 'string' || !option.name.trim() || option.name.length > 120 || typeof option.price !== 'number' || !Number.isFinite(option.price) || option.price < 0 || option.price > 100000) throw new AdminError(400,'اسم أو سعر إضافة غير صالح.');
          const pricingMode = option.pricingMode === 'override' || option.pricingMode === 'delta' ? option.pricingMode : undefined;
          const priceValue = typeof option.priceValue === 'number' && Number.isFinite(option.priceValue) && option.priceValue >= 0 && option.priceValue <= 100000 ? option.priceValue : undefined;
          return {
            ...(typeof option.id === 'string' && option.id.trim() ? { id: option.id.trim().slice(0,128) } : {}),
            name: option.name.trim(),
            price: option.price,
            ...(priceValue !== undefined ? { priceValue } : {}),
            ...(pricingMode ? { pricingMode } : {}),
            ...(typeof option.skuSuffix === 'string' && option.skuSuffix.trim() ? { skuSuffix: option.skuSuffix.trim().slice(0,40) } : {}),
            ...(option.isDefault === true ? { isDefault: true } : {}),
            ...(option.isAvailable === false ? { isAvailable: false } : {}),
            ...(typeof option.sortOrder === 'number' && Number.isFinite(option.sortOrder) ? { sortOrder: option.sortOrder } : { sortOrder: optIdx }),
          };
        }),
      };
    });
  }
  return definition;
}

function publishedDefinition(product: any) {
  if (typeof product.name !== 'string' || !product.name.trim()) throw new AdminError(400,'اسم المنتج المنشور غير مكتمل.');
  return catalogDefinition({ ...product, name: product.name.trim().slice(0,120), description: typeof product.description === 'string' ? product.description.slice(0,1000) : '', category: typeof product.category === 'string' && product.category.trim() ? product.category.trim().slice(0,120) : 'غير مصنف' });
}

const catalogView = (row: any, legacy = false) => ({
  id: row.id, name: row.name, description: row.description || '', category: row.category || 'غير مصنف',
  imageType: row.image_type || '', imageUrl: row.image_url || '', optionGroups: row.option_groups || [], legacy,
});

export interface SharedCatalogOptions {
  storeType?: string;
  storeCategory?: string;
  category?: string;
  includeAll?: boolean;
}

export async function sharedCatalogPage(
  _context?: unknown,
  cursor?: string,
  search = '',
  options?: SharedCatalogOptions,
) {
  if (cursor !== undefined && (typeof cursor !== 'string' || cursor.length > 180)) throw new AdminError(400,'مؤشر غير صالح.');
  if (typeof search !== 'string' || search.length > 120) throw new AdminError(400,'بحث غير صالح.');
  let source = 'catalog', after = '';
  if (cursor) { const split = cursor.indexOf(':'); source = cursor.slice(0,split); after = cursor.slice(split+1); if (!['catalog','legacy'].includes(source)) throw new AdminError(400,'مؤشر غير صالح.'); if (after) validId(after); }
  const client = supabaseAdminClient();
  const hasFilter = Boolean(
    (!options?.includeAll && (options?.storeType || options?.storeCategory)) ||
    options?.category?.trim(),
  );
  const categoryFilter = options?.category?.trim().toLowerCase() || '';

  const matchesOptions = (item: any) => {
    if (!options?.includeAll && (options?.storeType || options?.storeCategory)) {
      if (!isCategoryAllowedForStore(item.category, options.storeType, options.storeCategory)) {
        return false;
      }
    }
    if (categoryFilter) {
      if (String(item.category || '').trim().toLowerCase() !== categoryFilter) {
        return false;
      }
    }
    return true;
  };

  const read = async (kind: string, position: string) => {
    let query: any;
    if (kind === 'catalog') {
      query = client.from('catalog_products').select('*').eq('active',true).order('id',{ascending:true}).limit(51);
      if (position) query = query.gt('id',position);
      if (search.trim()) query = query.or(`name.ilike.%${search.trim().replace(/[,%()]/g,' ')}%,description.ilike.%${search.trim().replace(/[,%()]/g,' ')}%`);
    } else {
      query = client.from('products').select('id,name,description,category,image_type,image_url,options,catalog_product_id').eq('is_available',true).eq('archived',false).is('catalog_product_id',null).order('id',{ascending:true}).limit(51);
      if (position) query = query.gt('id',position);
      if (search.trim()) query = query.or(`name.ilike.%${search.trim().replace(/[,%()]/g,' ')}%,description.ilike.%${search.trim().replace(/[,%()]/g,' ')}%`);
    }
    const {data,error} = await query;
    if (error) throw new AdminError(503,'تعذر تحميل الكتالوج العام.');
    const rows = data || [], eligible = rows.slice(0,50);
    const items = eligible.flatMap((row: any) => {
      try {
        const mapped = kind === 'legacy'
          ? { ...catalogView({ ...row, option_groups: row.options },true), ...publishedDefinition({ ...row, optionGroups: row.options }) }
          : catalogView(row);
        return matchesOptions(mapped) ? [mapped] : [];
      } catch { return []; }
    });
    return {items,nextCursor: rows.length > 50 ? kind+':'+eligible.at(-1)!.id : kind === 'catalog' ? 'legacy:' : null};
  };

  const collected: any[] = [];
  let currentSource = source;
  let currentAfter = after;
  let nextCursor: string | null = null;
  const maxHops = hasFilter ? 4 : 2;

  for (let hop = 0; hop < maxHops; hop++) {
    const page = await read(currentSource, currentAfter);
    collected.push(...page.items);
    nextCursor = page.nextCursor;

    if (!nextCursor) break;
    if (collected.length >= 24 && nextCursor !== 'legacy:') break;
    if (!hasFilter && nextCursor !== 'legacy:') break;

    const split = nextCursor.indexOf(':');
    currentSource = nextCursor.slice(0, split);
    currentAfter = nextCursor.slice(split + 1);
  }

  return { items: collected, nextCursor };
}

export async function publishCatalogProduct(id: string, context: any) {
  validId(id);
  const client = supabaseAdminClient();
  const {data,error} = await client.rpc('publish_sangoub_catalog_product',{p_product_id:id,p_actor_id:context.actor.uid});
  if (error) {
    if (error.message?.includes('CATALOG_PRODUCT_NOT_FOUND')) throw new AdminError(404,'المنتج غير موجود أو مؤرشف.');
    if (error.code === '23505') throw new AdminError(409,'المنتج منشور بالفعل أو يوجد تعارض في الكتالوج.');
    throw new AdminError(503,'تعذر نشر المنتج في الكتالوج.');
  }
  try {
    const { data: prod } = await client.from('products').select('image_url').eq('id', id).maybeSingle();
    if (prod?.image_url) {
      await client.from('catalog_products').update({ image_url: prod.image_url }).eq('id', data?.catalogProductId || id);
    }
  } catch {}
  return data;
}

export async function linkCatalogProduct(input: any, context: any) {
  if (!context.verified || context.role !== 'restaurant' || (context.staff?.duty || 'manager') !== 'manager') throw new AdminError(403,'تعديل عروض المتجر متاح لمديره المعتمد فقط.');
  const storeId = resolveAuthorizedStoreId(context, input.storeId);
  validId(storeId); validId(input.catalogProductId);
  if (typeof input.price !== 'number' || !Number.isFinite(input.price) || input.price < 0 || input.price > 100000) throw new AdminError(400,'سعر العرض غير صالح.');
  if (input.existingProductId !== undefined) validId(input.existingProductId);
  const {data,error} = await supabaseAdminClient().rpc('link_sangoub_catalog_product',{
    p_store_id:storeId,p_catalog_product_id:input.catalogProductId,p_price:input.price,p_existing_product_id:input.existingProductId || null,p_actor_id:context.actor.uid,
  });
  if (error) {
    if (error.message?.includes('CATALOG_PRODUCT_NOT_FOUND')) throw new AdminError(404,'المنتج العام غير متاح.');
    if (error.message?.includes('PRODUCT_NOT_OWNED')) throw new AdminError(403,'اختر منتجًا قائمًا من متجرك فقط.');
    if (error.code === '23505') throw new AdminError(409,'المنتج العام مرتبط بعرض آخر في متجرك.');
    throw new AdminError(503,'تعذر ربط المنتج بالمتجر.');
  }
  return data;
}
