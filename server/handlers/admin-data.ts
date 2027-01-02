import { catalogDefinition, publishCatalogProduct } from '../sharedCatalog.ts';
import { courierAccountsList, courierLedger, recordCourierSettlement, setCourierCommission } from '../courierAccounts.ts';
import { courierApprovalError } from '../../src/validation/accounts.ts';
import {settlementAction} from '../settlements.ts';
import { adminSangoubRequests } from '../sangoubRequests.ts';
import { requireAdmin, AdminError, adminError, validId } from '../adminRequest.ts';
import { PRODUCT_TERMS, STORE_TERMS, withPrivateTerms } from '../../src/utils/privateTerms.ts';
import { mobileCors } from '../mobileCors.ts';
import { supabaseAdminClient } from '../supabaseAdmin.ts';
import { instapayPaymentLink, isTransferPayment, readTransferReceipt, walletPaymentNumber } from '../transferPayments.ts';
import { readServiceZonesConfig } from '../../src/utils/serviceZones.ts';
import { sendCustomerOrderStage } from './notifications.ts';
import { notifyOfferClosed } from '../dispatchClosed.ts';

const fields:Record<string,string[]>={
  products:['id','storeId','storeName','name','nameEn','description','price','merchantPrice','originalPrice','category','categoryId','barcode','merchantPosSku','verticalId','imageType','imageUrl','imageKey','inStock','archived','badge','isPopular','optionGroups','stockQuantity','minStockAlert','maxPerOrder','catalogProductId','offerTitle','isOccasion','occasionName','offerStartDate','offerEndDate'],
  stores:['commissionRate','taxRate','taxRegistrationNumber','pricesIncludeTax','id','name','nameEn','locationInDistrict','address','type','category','status','deliveryTime','minOrder','deliveryFee','imageUrl','bannerUrl','logoUrl','logoKey','bannerKey','imageKey','logo','banner','rating','ratingCount','updatedAt','stoppedAt','latitude','longitude','preciseAddress','coordinates'],
  coupons:['code','discountType','value','minOrder','title','description'],staff:['role','name','phone','storeId'],partnerApplications:['status'],jobApplications:['status'],
  orders:['orderStatus','courierId','courierName','courierPhone'],
};
const dbFields:Record<string,Record<string,string>>={
  products:{storeId:'store_id',name:'name',nameEn:'name_en',description:'description',price:'price',merchantPrice:'merchant_price',originalPrice:'original_price',category:'category',categoryId:'category_id',barcode:'barcode',merchantPosSku:'merchant_pos_sku',verticalId:'vertical_id',imageType:'image_type',imageUrl:'image_url',imageKey:'image_key',inStock:'is_available',archived:'archived',badge:'badge',isPopular:'is_popular',optionGroups:'merchant_options',stockQuantity:'stock_quantity',minStockAlert:'min_stock_alert',maxPerOrder:'max_per_order',catalogProductId:'catalog_product_id',offerTitle:'offer_title',isOccasion:'is_occasion',occasionName:'occasion_name',offerStartDate:'offer_start_date',offerEndDate:'offer_end_date'},
  stores:{name:'name',nameEn:'name_en',locationInDistrict:'location_in_district',address:'location_in_district',type:'type',category:'category',status:'status',deliveryTime:'delivery_time',minOrder:'min_order',deliveryFee:'delivery_fee',imageUrl:'banner',bannerUrl:'banner',banner:'banner',logoUrl:'logo',logo:'logo',commissionRate:'commission_rate',taxRate:'tax_rate',taxRegistrationNumber:'tax_number',pricesIncludeTax:'prices_include_tax',rating:'rating',ratingCount:'rating_count',updatedAt:'updated_at',latitude:'latitude',longitude:'longitude',preciseAddress:'precise_address'},
  coupons:{code:'code',discountType:'discount_type',value:'value',minOrder:'min_order',title:'title',description:'description'},
};
const bad=(message='بيانات غير صالحة.')=>{throw new AdminError(400,message);};
const str=(v:any,max:number,required=false)=>(!required&&(v===undefined||v===null||v===''))||(typeof v==='string'&&v.length<=max&&(!required||v.trim().length>0));
const num=(v:any,max:number)=>(typeof v==='number'||(typeof v==='string'&&v.trim()!==''&&!isNaN(Number(v))))&&Number.isFinite(Number(v))&&Number(v)>=0&&Number(v)<=max;
function validate(type:string,id:string,d:any){
  if(type==='products'&&(!str(d.name,120,true)||!str(d.description,1000)||!num(d.price,100000)||typeof d.inStock!=='boolean'||!str(d.storeId,128,true)||!str(d.category,120,true)))bad('راجع اسم الصنف وسعره ومتجره.');
  if(type==='products'&&d.merchantPrice!==undefined&&d.merchantPrice!==null&&!num(d.merchantPrice,100000))bad('سعر التاجر غير صالح.');
  if(type==='products'&&d.originalPrice!==undefined&&d.originalPrice!==null&&(!num(d.originalPrice,100000)||d.originalPrice<d.price))bad('السعر قبل الخصم غير صالح.');
  if(type==='products'&&d.archived===true&&d.inStock!==false)bad('المنتج المؤرشف لا يمكن إتاحته.');
  if(type==='products'&&d.stockQuantity!==undefined&&!num(d.stockQuantity,1000000))bad('الكمية بالمخزن غير صالحة.');
  if(type==='products'&&d.minStockAlert!==undefined&&!num(d.minStockAlert,10000))bad('حد التنبيه غير صالح.');
  if(type==='products'&&d.maxPerOrder!==undefined&&!num(d.maxPerOrder,1000))bad('الحد الأقصى للطلب غير صالح.');
  if(type==='products'&&d.catalogProductId!==undefined&&d.catalogProductId!==null&&!str(d.catalogProductId,128))bad('معرف الكتالوج العام غير صالح.');
  if(type==='stores'&&d.commissionRate!==undefined&&d.commissionRate!==null&&d.commissionRate!==''&&!num(d.commissionRate,10))bad('نسبة سنجوب يجب أن تكون بين 0 و10%.');
  if(type==='stores'&&(!str(d.name,120,true)||!num(d.minOrder,100000)||!num(d.deliveryFee,1000)||!['open','closed','busy'].includes(d.status)))bad('راجع بيانات المتجر ورسومه.');
  if(type==='stores'&&((d.taxRate!==undefined&&d.taxRate!==null&&d.taxRate!==''&&!num(d.taxRate,100))||(d.pricesIncludeTax!==undefined&&typeof d.pricesIncludeTax!=='boolean')||(d.taxRegistrationNumber!==undefined&&!str(d.taxRegistrationNumber,60))))bad('راجع نسبة الضريبة ورقم تسجيل المتجر.');
  if(type==='staff'&&(!['restaurant','courier'].includes(d.role)||!str(d.name,120,true)||!str(d.phone,30)))bad('راجع دور الموظف وبياناته.');
  if(type==='coupons'&&(d.code!==id||!['fixed','percent'].includes(d.discountType)||!num(d.value,d.discountType==='percent'?100:10000)||!num(d.minOrder,100000)))bad('راجع قيمة الخصم والحد الأدنى.');
  if(['partnerApplications','jobApplications'].includes(type)&&!['pending','contacted','approved','rejected'].includes(d.status))bad();
  for(const key of ['imageUrl','bannerUrl','logoUrl']) {
    if(d[key] && typeof d[key] === 'string' && d[key].trim()) {
      let val = d[key].trim();
      if(val.startsWith('/') || val.startsWith('data:')) continue;
      if(val.startsWith('photo-')) { val = 'https://images.unsplash.com/' + val; d[key] = val; }
      else if(val.startsWith('//')) { val = 'https:' + val; d[key] = val; }
      try {
        const u = new URL(val);
        if(u.protocol !== 'https:' && u.protocol !== 'http:') bad('رابط الصورة يجب أن يستخدم HTTPS.');
      } catch {
        if(!val.includes(':')) continue;
        bad('رابط الصورة يجب أن يستخدم HTTPS.');
      }
    }
  }
}
const toApp=(type:string,row:any):any=>type==='products'?{
  ...row,id:row.id,storeId:row.store_id,storeName:row.store_name,nameEn:row.name_en,originalPrice:row.original_price,merchantPrice:row.merchant_price==null?undefined:Number(row.merchant_price),categoryId:row.category_id,
  merchantPosSku:row.merchant_pos_sku,verticalId:row.vertical_id,imageType:row.image_type,imageUrl:row.image_url,imageKey:row.image_key,
  inStock:row.is_available,isPopular:row.is_popular,optionGroups:row.options,stockQuantity:row.stock_quantity,minStockAlert:row.min_stock_alert,
  maxPerOrder:row.max_per_order,catalogProductId:row.catalog_product_id,offerTitle:row.offer_title,isOccasion:row.is_occasion,
  occasionName:row.occasion_name,offerStartDate:row.offer_start_date,offerEndDate:row.offer_end_date,
}:type==='stores'?{
  ...row,id:row.id,nameEn:row.name_en,locationInDistrict:row.location_in_district,deliveryTime:row.delivery_time,
  minOrder:Number(row.min_order)||0,deliveryFee:Number(row.delivery_fee)||0,imageUrl:row.logo_url||row.logo,bannerUrl:row.banner_url||row.banner,
  logoUrl:row.logo_url||row.logo,commissionRate:row.commission_rate!=null?Number(row.commission_rate):undefined,taxRate:row.tax_rate!=null?Number(row.tax_rate):0,
  taxRegistrationNumber:row.tax_registration_number||row.tax_number,pricesIncludeTax:row.prices_include_tax!==false,rating:Number(row.rating)||5,ratingCount:Number(row.rating_count)||0,
  latitude:row.latitude!=null?Number(row.latitude):undefined,longitude:row.longitude!=null?Number(row.longitude):undefined,preciseAddress:row.precise_address||'',
  coordinates:row.latitude!=null&&row.longitude!=null?{latitude:Number(row.latitude),longitude:Number(row.longitude)}:undefined,
}:type==='coupons'?{...row,discountType:row.discount_type,minOrder:row.min_order}:row;

const CENTRAL_STORE_IDS = new Set([
  'a0000000-0000-0000-0000-000000000001',
  '54a6c2f6-6c29-4177-ac65-32fadddea83d',
]);
const STORE_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isMissingSchemaObject(error: any): boolean {
  const code = String(error?.code || '');
  return code === 'PGRST205' || code === 'PGRST204' || code === '42703' || code === '42P01';
}

async function readAppContentDoc(client: ReturnType<typeof supabaseAdminClient>) {
  const { data, error } = await client.from('app_content').select('content').eq('id', true).maybeSingle();
  if (error && !isMissingSchemaObject(error)) {
    throw new AdminError(503, 'تعذر قراءة إعدادات الأرشفة من Supabase.');
  }
  const content = data?.content && typeof data.content === 'object' ? { ...data.content } : {};
  const archivedStoreIds = Array.isArray(content.archivedStoreIds)
    ? Array.from(new Set(content.archivedStoreIds.map((v: unknown) => String(v || '').trim()).filter(Boolean)))
    : [];
  return { content, archivedStoreIds };
}

async function writeArchivedStoreIds(client: ReturnType<typeof supabaseAdminClient>, archivedStoreIds: string[]) {
  const { content } = await readAppContentDoc(client);
  const nextContent = { ...content, archivedStoreIds };
  const { error } = await client
    .from('app_content')
    .upsert({ id: true, content: nextContent, updated_at: new Date().toISOString() });
  if (error) {
    throw new AdminError(503, 'تعذر تحديث قائمة المتاجر المؤرشفة في Supabase.');
  }
  return archivedStoreIds;
}

async function deleteStoreSafely(client: ReturnType<typeof supabaseAdminClient>, id: string, actor: any) {
  if (CENTRAL_STORE_IDS.has(id)) {
    throw new AdminError(409, 'لا يمكن حذف المتجر المركزي الافتراضي للمنصة.');
  }
  const { data: storeRow, error: storeReadError } = await client
    .from('stores')
    .select('id,name')
    .eq('id', id)
    .maybeSingle();
  if (storeReadError) throw new AdminError(503, 'تعذر التحقق من بيانات المتجر في Supabase.');
  if (!storeRow) throw new AdminError(404, 'المتجر غير موجود أو تم حذفه مسبقًا.');

  const countOrders = async () => {
    const base = client.from('orders').select('id', { count: 'exact', head: true });
    let res = STORE_UUID_RE.test(id)
      ? await base.or(`store_id.eq.${id},store_ids.cs.{${id}}`)
      : await base.eq('store_id', id);
    if (res.error && STORE_UUID_RE.test(id) && isMissingSchemaObject(res.error)) {
      res = await client.from('orders').select('id', { count: 'exact', head: true }).eq('store_id', id);
    }
    return res;
  };

  const countByStore = (table: string, selectCol = 'id') =>
    client
      .from(table)
      .select(selectCol, { count: 'exact', head: true })
      .eq('store_id', id)
      .then(
        (res) => res,
        (err: any) => ({ count: 0, error: err }),
      );

  const [ordersRes, fulfillmentsRes, settlementsRes, claimsRes] = await Promise.all([
    countOrders(),
    countByStore('order_fulfillments', 'order_id'),
    countByStore('merchant_settlements'),
    countByStore('merchant_settlement_claims'),
  ]);

  if (ordersRes.error) {
    throw new AdminError(503, 'تعذر التحقق من ارتباط المتجر بالطلبات.');
  }
  for (const checkRes of [fulfillmentsRes, settlementsRes, claimsRes]) {
    if (checkRes.error && !isMissingSchemaObject(checkRes.error)) {
      throw new AdminError(503, 'تعذر التحقق من السجلات المالية للمتجر.');
    }
  }

  const ordersCount = (ordersRes.count || 0) + (fulfillmentsRes.error ? 0 : fulfillmentsRes.count || 0);
  const settlementsCount =
    (settlementsRes.error ? 0 : settlementsRes.count || 0) +
    (claimsRes.error ? 0 : claimsRes.count || 0);

  if (ordersCount > 0 || settlementsCount > 0) {
    throw Object.assign(
      new AdminError(
        409,
        'لا يمكن حذف هذا المتجر نهائيًا لوجود طلبات أو تسويات مالية مرتبطة به. استخدم «أرشفة وإخفاء» لإخفائه عن العملاء مع الحفاظ على السجلات.',
      ),
      {
        fields: {
          code: 'STORE_HAS_HISTORY',
          ordersCount,
          settlementsCount,
        },
      },
    );
  }

  // Detach staff accounts linked to this store before deleting it
  await client.from('profiles').update({ role: 'employee', store_id: null }).eq('store_id', id).eq('role', 'restaurant');
  await client.from('profiles').update({ store_id: null }).eq('store_id', id);
  await client.from('user_roles').delete().eq('store_id', id);
  const { error: productsDelErr } = await client.from('products').delete().eq('store_id', id);
  if (productsDelErr && productsDelErr.code === '23503') {
    throw Object.assign(
      new AdminError(409, 'لا يمكن حذف المتجر لأن بعض أصنافه مرتبطة بفواتير سابقة؛ استخدم «أرشفة وإخفاء».'),
      { fields: { code: 'STORE_HAS_HISTORY' } },
    );
  }

  const { error: deleteErr } = await client.from('stores').delete().eq('id', id);
  if (deleteErr) {
    if (deleteErr.code === '23503') {
      throw Object.assign(
        new AdminError(409, 'لا يمكن حذف المتجر لوجود سجلات مرتبطة به؛ استخدم «أرشفة وإخفاء» لإخفائه عن العملاء.'),
        { fields: { code: 'STORE_HAS_HISTORY' } },
      );
    }
    throw new AdminError(503, `تعذر حذف المتجر من Supabase (${deleteErr.code || 'STORE_DEL'}).`);
  }

  try {
    const { archivedStoreIds } = await readAppContentDoc(client);
    if (archivedStoreIds.includes(id)) {
      await writeArchivedStoreIds(client, archivedStoreIds.filter((entry) => entry !== id));
    }
  } catch {
    // Non-blocking cleanup after successful store deletion
  }

  try {
    await client.from('audit_logs').insert({
      actor_id: actor.uid,
      actor_email: actor.email || '',
      action: 'store.deleted',
      entity_type: 'stores',
      entity_id: id,
      before_state: { name: storeRow.name },
      after_state: null,
      source: 'admin-data-api',
    });
  } catch {
    // Audit logging is best-effort
  }

  return { ok: true, deleted: true, id };
}

async function supabaseCatalogMutation(input:any,actor:any){
  const type=input.collection,id=input.id,client=supabaseAdminClient();
  if(!['save','delete'].includes(input.action)||!['products','stores','coupons'].includes(type))bad('المجموعة غير متاحة من هذه الواجهة.');
  validId(id);
  if(input.action==='delete'){
    if(type==='stores') return deleteStoreSafely(client,id,actor);
    if(type!=='coupons')bad('هذه البيانات تُؤرشف ولا تُحذف.');
    const {error}=await client.from('coupons').delete().eq('code',id);
    if(error)throw new AdminError(503,'تعذر حذف القسيمة.');
    return {ok:true};
  }
  const patch=input.data||{};
  if(!patch||typeof patch!=='object'||Array.isArray(patch)||Object.keys(patch).some(key=>!fields[type].includes(key)))bad('تتضمن العملية حقولًا غير مسموحة.');
  const idColumn=type==='coupons'?'code':'id';
  const terms=type==='products'?`,${PRODUCT_TERMS}`:type==='stores'?`,${STORE_TERMS}`:'';
  const {data:stored,error:readError}=await client.from(type).select('*'+terms).eq(idColumn,id).maybeSingle();
  const current=withPrivateTerms(stored);
  if(readError) {
    console.error('Supabase catalog read error for', type, id, readError);
    throw new AdminError(503, `تعذر تحميل السجل: ${readError.message || ''}`);
  }
  const merged={...(current?toApp(type,current):{}),...patch,id,...(type==='coupons'?{code:id}:{})};
  validate(type,id,merged);
  const columns=dbFields[type];
  const values:any={...(type==='coupons'?{code:id}:{id})};
  for(const [key,value] of Object.entries(patch))if(columns[key])values[columns[key]]=value;
  if(type==='products'&&Array.isArray(patch.optionGroups)){
    values.merchant_options=patch.optionGroups.length>0
      ?(catalogDefinition({optionGroups:patch.optionGroups}).optionGroups||[])
      :[];
  }
  if(type==='products'){
    values.updated_at=new Date().toISOString();
  }
  if(type==='products'&&patch.archived===true)values.is_available=false;
  if(type==='stores'){
    if(patch.taxRegistrationNumber!==undefined) {
      values.tax_number=patch.taxRegistrationNumber;
      values.tax_registration_number=patch.taxRegistrationNumber;
    }
    if(patch.logoUrl || patch.logo) {
      values.logo = patch.logoUrl || patch.logo;
      values.logo_url = patch.logoUrl || patch.logo;
    }
    if(patch.bannerUrl || patch.banner) {
      values.banner = patch.bannerUrl || patch.banner;
      values.banner_url = patch.bannerUrl || patch.banner;
    }
    if(patch.address || patch.locationInDistrict) {
      values.location_in_district = patch.address || patch.locationInDistrict;
    }
    if(patch.pricesIncludeTax !== undefined) {
      values.prices_include_tax = Boolean(patch.pricesIncludeTax);
    }
    if(!current) {
      values.rating = values.rating ?? 5.0;
      values.rating_count = values.rating_count ?? 120;
      values.delivery_time = values.delivery_time || '15-25 دقيقة';
    }
    values.updated_at = new Date().toISOString();
  }
  if(current){
    if(type==='products'){
      const {data:savedRow,error}=await client.from(type).update(values).eq(idColumn,id).select('*').single();
      if(error){
        console.error('Supabase catalog update error for', type, id, error);
        throw new AdminError(503, `تعذر حفظ التعديل: ${error.message || ''}`);
      }
      return {ok:true,product:toApp('products',{...savedRow,merchant_price:'merchant_price' in values?values.merchant_price:current?.merchant_price,options:values.merchant_options??current?.options??savedRow.options})};
    }
    const {error}=await client.from(type).update(values).eq(idColumn,id);
    if(error){
      console.error('Supabase catalog update error for', type, id, error);
      throw new AdminError(503, `تعذر حفظ التعديل: ${error.message || ''}`);
    }
  }else{
    if(type==='products'){
      const {data:savedRow,error}=await client.from(type).insert(values).select('*').single();
      if(error){
        console.error('Supabase catalog insert error for', type, id, error);
        throw new AdminError(503, `تعذر إنشاء السجل: ${error.message || ''}`);
      }
      return {ok:true,product:toApp('products',{...savedRow,merchant_price:'merchant_price' in values?values.merchant_price:current?.merchant_price,options:values.merchant_options??current?.options??savedRow.options})};
    }
    const {error}=await client.from(type).insert(values);
    if(error){
      console.error('Supabase catalog insert error for', type, id, error);
      throw new AdminError(503, `تعذر إنشاء السجل: ${error.message || ''}`);
    }
  }
  return {ok:true};
}
async function supabaseOrderMutation(req:any,input:any,actor:any){
  const client=supabaseAdminClient();
  if(input.action!=='save'||typeof input.id!=='string'||!/^([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/i.test(input.id))bad('مرجع الطلب غير صالح.');
  const patch=input.data||{};
  const allowed=new Set(['orderStatus','courierId','courierName','courierPhone']);
  if(!patch||typeof patch!=='object'||Array.isArray(patch)||Object.keys(patch).some(key=>!allowed.has(key))||Object.keys(patch).length===0)bad('تتضمن العملية حقولًا غير مسموحة.');
  if(patch.orderStatus!==undefined&&patch.orderStatus!=='cancelled')throw new AdminError(409,'الحالة الإدارية المسموحة هي الإلغاء فقط؛ استخدم مسار التحضير أو التوصيل للمراحل الأخرى.');
  let courierId:string|null=null;
  if(patch.courierId!==undefined){
    if(typeof patch.courierId!=='string'||!/^([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/i.test(patch.courierId))bad('معرّف المندوب غير صالح.');
    const [{data:{user},error:userError},{data:assignments,error:rolesError},{data:profile,error:profileError},{data:verification,error:verificationError}]=await Promise.all([
      client.auth.admin.getUserById(patch.courierId),
      client.from('user_roles').select('roles(name_en,name_ar)').eq('user_id',patch.courierId),
      client.from('profiles').select('full_name,email,phone,role,courier_status,vehicle_type,vehicle_plate,has_thermal_box,has_thermal_backpack').eq('id',patch.courierId).maybeSingle(),
      client.from('courier_verification').select('*').eq('user_id',patch.courierId).maybeSingle(),
    ]);
    if(userError||!user)throw new AdminError(404,'حساب المندوب غير موجود.');
    if(rolesError||profileError||(verificationError&&verificationError.code!=='PGRST205'))throw new AdminError(503,'تعذر التحقق من اعتماد المندوب.');
    if(!profile)throw new AdminError(409,'ملف اعتماد المندوب غير مكتمل.');
    const hasCourierRole=(assignments||[]).some((row:any)=>{
      const relation=Array.isArray(row.roles)?row.roles[0]:row.roles;
      return ['fleet courier','store in-house courier','courier','store_courier','مندوب توصيل','مندوب أسطول','مندوب سنجوب','مندوب متجر'].includes(String(relation?.name_en||relation?.name_ar||'').trim().toLowerCase());
    })||['courier','store_courier'].includes(String(profile.role||'').trim().toLowerCase());
    if(!hasCourierRole||(user.banned_until&&new Date(user.banned_until).getTime()>Date.now()))bad('المندوب غير متاح أو لا يملك دور التوصيل.');
    const approval=courierApprovalError({courierStatus:profile?.courier_status},profile?{
      fullName:profile.full_name||user.user_metadata?.full_name||'',
      email:profile.email||user.email||'',
      phone:profile.phone||user.phone||'',
      courierStatus:profile.courier_status,vehicleType:profile.vehicle_type,vehiclePlate:profile.vehicle_plate,
      hasThermalBox:profile.has_thermal_box,hasThermalBackpack:profile.has_thermal_backpack,
      nationalId:verification?.national_id,emergencyPhone:verification?.emergency_phone,currentAddress:verification?.current_address,
      idCardAddress:verification?.id_card_address,drivingLicenseNumber:verification?.driving_license_number,
      licenseIssueDate:verification?.license_issue_date,licenseExpiryDate:verification?.license_expiry_date,
      vehicleYear:verification?.vehicle_year,drugTestStatus:verification?.drug_test_status,drugTestDate:verification?.drug_test_date,
      criminalRecordStatus:verification?.criminal_record_status,criminalRecordDate:verification?.criminal_record_date,
    }:null);
    if(approval)throw new AdminError(409,approval);
    courierId=patch.courierId;
  }
  const {data,error}=await client.rpc('admin_update_sangoub_order',{
    p_order_id:input.id,p_actor_id:actor.uid,p_order_status:patch.orderStatus||null,p_courier_id:courierId,
  });
  if(error){
    if(error.message?.includes('ORDER_NOT_FOUND'))throw new AdminError(404,'الطلب غير موجود.');
    if(error.code==='23514')throw new AdminError(409,'تغيرت حالة الطلب أو لا تسمح قواعد التشغيل بهذا التعديل.');
    throw new AdminError(503,'تعذر تحديث الطلب.');
  }
  if(patch.orderStatus==='cancelled'){
    const notice=sendCustomerOrderStage(input.id,'cancelled')
      .catch(err=>console.warn('Admin cancellation notification failed:',err));
    if(req.waitUntil)req.waitUntil(notice);
    else await notice;
  }
  if(courierId||patch.orderStatus==='cancelled'){
    // The couriers still being asked about this order stop ringing.
    const ended=notifyOfferClosed(client,input.id,patch.orderStatus==='cancelled'?'cancelled':'taken',courierId||undefined)
      .catch(err=>console.warn('Ending the offers failed:',err));
    if(req.waitUntil)req.waitUntil(ended);
    else await ended;
  }
  return {ok:true,order:data};
}
export default async function handler(req:any,res:any){
  res.setHeader('Cache-Control','no-store');if(mobileCors(req,res))return;
  if(req.method!=='POST')return res.status(405).json({error:'Method not allowed'});
  try{
    const input=req.body||{};
    if(input.action==='application-list'){
      const {actor}=await requireAdmin(req);
      const tables:Record<string,string>={coupons:'coupons',partnerApplications:'partner_applications',jobApplications:'job_applications'};
      const table=tables[input.collection];if(!table)bad('نوع القائمة غير مدعوم.');
      const {data,error}=await supabaseAdminClient().from(table).select('*').order('created_at',{ascending:false}).limit(500);
      if(error)throw new AdminError(503,'تعذر تحميل القائمة.');
      const rows=(data||[]).map((row:any)=>input.collection==='coupons'?{
        code:row.code,title:row.title||row.code,description:row.description||'',discountType:row.discount_type,value:Number(row.value),minOrder:Number(row.min_order),active:row.active,
      }:input.collection==='partnerApplications'?{
        id:row.id,businessName:row.business_name,partnerType:row.partner_type,contactName:row.contact_name,phone:row.phone,
        branchesCount:row.branches_count,locationInCapital:row.location_in_capital,notes:row.notes,status:row.status,storeId:row.store_id,createdAt:row.created_at,
      }:{...(row.payload||{}),id:row.id,status:row.status,createdAt:row.created_at});
      return res.status(200).json({items:rows,actor:actor.uid});
    }
    if(input.action==='application-status'&&['partnerApplications','jobApplications'].includes(input.collection)){
      const {actor}=await requireAdmin(req);validId(input.id);
      if(!['pending','contacted','approved','rejected'].includes(input.status))bad();
      const table=input.collection==='partnerApplications'?'partner_applications':'job_applications';
      const {data,error}=await supabaseAdminClient().from(table).update({status:input.status,updated_at:new Date().toISOString()}).eq('id',input.id).select('id').maybeSingle();
      if(error)throw new AdminError(503,'تعذر تحديث الطلب.');if(!data)throw new AdminError(404,'الطلب غير موجود.');
      return res.status(200).json({ok:true,actor:actor.uid});
    }
    if(['sangoub-list','sangoub-update'].includes(input.action)){
      const context=await requireAdmin(req);
      return res.status(200).json(await adminSangoubRequests(input,context));
    }
    if(input.action==='approve'&&input.collection==='partnerApplications'){
      const {actor}=await requireAdmin(req);validId(input.id);validId(input.store?.id);
      const allowedStore=new Set(fields.stores);if(!input.store||Object.keys(input.store).some((key:string)=>!allowedStore.has(key)))bad();
      validate('stores',input.store.id,{...input.store,status:'closed'});
      const {data,error}=await supabaseAdminClient().rpc('approve_sangoub_partner',{p_partner_id:input.id,p_store:input.store});
      if(error){if(error.code==='23505')throw new AdminError(409,'معرّف المتجر مستخدم بالفعل.');throw new AdminError(503,'تعذر اعتماد الشريك.');}
      return res.status(200).json({...(data||{ok:true}),actor:actor.uid});
    }
    if(input.action==='catalog-publish'){
      const {actor}=await requireAdmin(req);
      return res.status(200).json(await publishCatalogProduct(input.id,{actor}));
    }
    if(['save','delete'].includes(input.action)&&['products','stores','coupons'].includes(input.collection)){
      const {actor}=await requireAdmin(req);
      return res.status(200).json(await supabaseCatalogMutation(input,actor));
    }
    if (input.action === 'store-product-counts') {
      // The admin's product list is loaded in part; count each store's
      // products in the database instead.
      await requireAdmin(req);
      const client = supabaseAdminClient();
      const { data: storeRows, error: storesError } = await client.from('stores').select('id');
      if (storesError) throw new AdminError(503, 'تعذر قراءة المتاجر.');
      const counts: Record<string, number> = {};
      await Promise.all((storeRows || []).map(async (row: any) => {
        const { count, error } = await client.from('products').select('id', { count: 'exact', head: true })
          .eq('store_id', row.id).or('archived.is.null,archived.eq.false');
        if (!error && typeof count === 'number') counts[String(row.id)] = count;
      }));
      return res.status(200).json({ counts });
    }
    if (input.action === 'archived-stores') {
      await requireAdmin(req);
      const client = supabaseAdminClient();
      const { archivedStoreIds } = await readAppContentDoc(client);
      const merged = new Set(archivedStoreIds);
      const { data: archivedRows, error: colErr } = await client.from('stores').select('id').eq('archived', true);
      if (!colErr && Array.isArray(archivedRows)) {
        for (const row of archivedRows) if (row?.id) merged.add(String(row.id));
      }
      return res.status(200).json({ archivedStoreIds: Array.from(merged) });
    }
    if (input.action === 'archive-store') {
      const { actor } = await requireAdmin(req);
      validId(input.id);
      if (typeof input.archived !== 'boolean') bad('حدد حالة الأرشفة.');
      if (CENTRAL_STORE_IDS.has(input.id)) {
        throw new AdminError(409, 'لا يمكن أرشفة المتجر المركزي الافتراضي للمنصة.');
      }
      const client = supabaseAdminClient();
      const { data: storeRow, error: storeErr } = await client
        .from('stores')
        .select('id,name,status')
        .eq('id', input.id)
        .maybeSingle();
      if (storeErr) throw new AdminError(503, 'تعذر قراءة بيانات المتجر من Supabase.');
      if (!storeRow) throw new AdminError(404, 'المتجر غير موجود.');

      const updatePayload: Record<string, any> = {
        updated_at: new Date().toISOString(),
        ...(input.archived ? { status: 'closed' } : {}),
        archived: input.archived,
      };
      let { error: updateErr } = await client.from('stores').update(updatePayload).eq('id', input.id);
      if (updateErr && isMissingSchemaObject(updateErr)) {
        const { archived: _ignored, ...fallbackPayload } = updatePayload;
        const retry = await client.from('stores').update(fallbackPayload).eq('id', input.id);
        updateErr = retry.error;
      }
      if (updateErr) throw new AdminError(503, 'تعذر تحديث حالة أرشفة المتجر في Supabase.');

      const { archivedStoreIds } = await readAppContentDoc(client);
      const nextIds = input.archived
        ? Array.from(new Set([...archivedStoreIds, input.id]))
        : archivedStoreIds.filter((entry) => entry !== input.id);
      await writeArchivedStoreIds(client, nextIds);

      try {
        await client.from('audit_logs').insert({
          actor_id: actor.uid,
          actor_email: actor.email || '',
          action: input.archived ? 'store.archived' : 'store.restored',
          entity_type: 'stores',
          entity_id: input.id,
          before_state: { name: storeRow.name, status: storeRow.status },
          after_state: { archived: input.archived, status: input.archived ? 'closed' : storeRow.status },
          source: 'admin-data-api',
        });
      } catch {
        // Best-effort audit logging
      }

      return res.status(200).json({ ok: true, id: input.id, archived: input.archived, archivedStoreIds: nextIds });
    }
    if(input.action==='save'&&input.collection==='orders'){
      const {actor}=await requireAdmin(req);
      return res.status(200).json(await supabaseOrderMutation(req,input,actor));
    }
    const {actor}=await requireAdmin(req);
    const client=supabaseAdminClient();
    if (input.action === 'save-service-coverage') {
      const config = readServiceZonesConfig(input.config);
      if (!config || typeof input.expectedUpdatedAt !== 'string' || !Number.isFinite(Date.parse(input.expectedUpdatedAt))) {
        bad('راجع أسماء المناطق وحدود الدوائر والمضلعات قبل الحفظ.');
      }
      const { data, error } = await client.from('delivery_service_coverage')
        .update({ config })
        .eq('id', true).eq('updated_at', input.expectedUpdatedAt).select('config,updated_at').maybeSingle();
      if (error) throw new AdminError(503, 'تعذر حفظ مناطق التغطية.');
      if (!data) throw new AdminError(409, 'تغيّرت التغطية في جلسة أخرى. أعد فتح الصفحة قبل الحفظ.');
      return res.status(200).json({ config: data.config, updatedAt: data.updated_at });
    }
    if (input.action === 'courier-accounts') {
      return res.status(200).json(await courierAccountsList(client));
    }
    if (input.action === 'courier-ledger') {
      validId(input.courierId);
      return res.status(200).json(await courierLedger(client, input.courierId, input.before));
    }
    if (input.action === 'record-courier-settlement') {
      return res.status(200).json(await recordCourierSettlement(client, actor.uid, input));
    }
    if (input.action === 'set-courier-commission') {
      return res.status(200).json(await setCourierCommission(client, actor, input));
    }
    if (input.action === 'view-transfer-receipt') {
      validId(input.orderId);
      const { data, error } = await client.from('orders').select('id,payment_method,receipt_url').eq('id', input.orderId).maybeSingle();
      if (error) throw new AdminError(503, 'تعذر تحميل الإيصال.');
      const receipt = data && isTransferPayment(data.payment_method)
        ? await readTransferReceipt(req.receiptBucket, data.id, data.receipt_url) : null;
      if (!receipt) throw new AdminError(404, 'إيصال التحويل غير متاح.');
      return res.status(200).json({ receipt });
    }
    if (input.action === 'review-transfer-receipt') {
      validId(input.orderId);
      if (typeof input.reference !== 'string' || !input.reference.trim() || input.reference.length > 120) {
        bad('أدخل الرقم المرجعي للتحويل الذي راجعته.');
      }
      const { data, error } = await client.rpc('review_sangoub_transfer_receipt', {
        p_order_id: input.orderId, p_reviewer_id: actor.uid, p_reference: input.reference.trim(),
      });
      if (error) throw new AdminError(503, 'تعذر اعتماد التحويل.');
      if (data !== true) throw new AdminError(409, 'تغيّرت حالة سداد الطلب. حدّث الطلب أولًا.');
      return res.status(200).json({ ok: true });
    }
    if (input.action === 'transfer-settings') {
      validId(input.storeId);
      const settings = client.from('store_transfer_payment_settings');
      if (input.settings === undefined) {
        const { data, error } = await settings.select('instapay_link,instapay_handle,wallet_phone')
          .eq('store_id', input.storeId).maybeSingle();
        if (error) throw new AdminError(503, 'تعذر تحميل إعدادات التحويل.');
        return res.status(200).json({ settings: data && {
          instapayLink: data.instapay_link || '', instapayHandle: data.instapay_handle || '', walletPhone: data.wallet_phone || '',
        } });
      }
      const { instapayLink, instapayHandle, walletPhone } = input.settings || {};
      if (typeof instapayLink !== 'string' || typeof walletPhone !== 'string' ||
        typeof instapayHandle !== 'string' || instapayHandle.length > 120) bad();
      const link = instapayPaymentLink(instapayLink);
      const phone = walletPaymentNumber(walletPhone);
      if (instapayLink.trim() && !link) bad('أدخل رابط استلام إنستاباي الكامل من التطبيق.');
      if (walletPhone.trim() && !phone) bad('أدخل رقم محفظة مصريًا من 11 رقمًا.');
      const { error } = await settings.upsert({
        store_id: input.storeId, instapay_link: link,
        instapay_handle: instapayHandle.trim() || null, wallet_phone: phone,
      }, { onConflict: 'store_id' });
      if (error) throw new AdminError(503, 'تعذر حفظ إعدادات التحويل.');
      return res.status(200).json({ ok: true });
    }
    if(input.action==='contract-list'){
      const {data,error}=await client.from('stores').select('id,name,updated_at,store_terms(commission_rate)').order('name').limit(500);
      if(error)throw new AdminError(503,'تعذر تحميل عقود المتاجر.');
      return res.status(200).json({contracts:(data||[]).map((row:any)=>({id:row.id,storeId:row.id,storeName:row.name,commissionRate:Number(row.store_terms?.commission_rate)||0,updatedAt:row.updated_at}))});
    }
    if(['settlement-list','settlement-figures','settlement-preview','settlement-save'].includes(input.action))return res.status(200).json(await settlementAction(input,{actor}));
    if(input.action==='session'){
      if(!['open','logout'].includes(input.event))bad();
      const {error}=await client.from('audit_logs').insert({actor_id:actor.uid,actor_email:actor.email||'',action:'admin.workspace.'+input.event,entity_type:'admins',entity_id:actor.uid,after_state:{event:input.event},source:'admin-data-api'});
      if(error)throw new AdminError(503,'تعذر تسجيل العملية.');
      return res.status(200).json({ok:true});
    }
    if(input.action==='audit-export'){
      const {error}=await client.from('audit_logs').insert({actor_id:actor.uid,actor_email:actor.email||'',action:'audit.export',entity_type:'audit_logs',entity_id:'export',after_state:{clientReportedCount:Number(input.count)||0,filters:input.filters||{}},source:'admin-data-api'});
      if(error)throw new AdminError(503,'تعذر تسجيل التصدير.');
      return res.status(200).json({ok:true});
    }
    if(input.action==='audit'){
      const columns:Record<string,string>={actorUid:'actor_id',actorEmail:'actor_email',action:'action',entityType:'entity_type',status:'status',entityId:'entity_id'};
      let query:any=client.from('audit_logs').select('*').order('created_at',{ascending:false}).order('id',{ascending:false}).limit(51);
      if(input.filterValue){if(!columns[input.filterBy]||!str(input.filterValue,256))bad();query=query.eq(columns[input.filterBy],input.filterValue);}
      if(input.from){const date=new Date(input.from);if(!Number.isFinite(date.getTime()))bad();query=query.gte('created_at',date.toISOString());}
      if(input.to){const date=new Date(input.to);if(!Number.isFinite(date.getTime()))bad();query=query.lte('created_at',date.toISOString());}
      if(input.cursor){
        validId(input.cursor);
        const {data:cursor,error:cursorError}=await client.from('audit_logs').select('id,created_at').eq('id',input.cursor).maybeSingle();
        if(cursorError)throw new AdminError(503,'تعذر قراءة مؤشر سجل التدقيق.');
        if(!cursor)throw new AdminError(400,'مؤشر الصفحة غير موجود.');
        const stamp=new Date(cursor.created_at).toISOString();query=query.or(`created_at.lt.${stamp},and(created_at.eq.${stamp},id.lt.${input.cursor})`);
      }
      const {data,error}=await query;
      if(error)throw new AdminError(503,'تعذر تحميل سجل التدقيق.');
      const rows=data||[],events=rows.slice(0,50).map((row:any)=>({id:row.id,actorUid:row.actor_id||'',actorEmail:row.actor_email||'',action:row.action,entityType:row.entity_type,entityId:row.entity_id,before:row.before_state,after:row.after_state,reason:row.reason||'',source:row.source,status:row.status,createdAt:row.created_at,changedFields:[],request:{}}));
      return res.status(200).json({events,nextCursor:rows.length>50?events.at(-1)?.id||null:null});
    }
    throw new AdminError(400,'هذه العملية غير متاحة؛ استخدم الشاشة المناسبة.');
  }catch(error){
    return adminError(res,error);
  }
}
