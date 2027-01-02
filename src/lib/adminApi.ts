import { authenticatedApi } from './authenticatedApi';
import { sendOrderStageNotice } from './orderStageNotice';
import { serverOrderWorkflow } from './apiUrl';
import { supabase, resolveSupabaseStoreUuid } from './supabase';

export async function adminApi(endpoint: 'users' | 'data', body: any) {
  if (serverOrderWorkflow && endpoint === 'data' && body.collection === 'orders') {
    return authenticatedApi('/api/admin-data', body);
  }
  if (endpoint === 'users') {
    try {
      return await authenticatedApi('/api/admin-users', body);
    } catch (err: any) {
      const status = typeof err?.status === 'number' ? err.status : 0;
      if (status && status !== 404) {
        throw err;
      }
      // fallback to direct Supabase only on network failure or 404
    }
  }
  if (
    endpoint === 'data' &&
    (['application-list', 'application-status', 'approve', 'archived-stores', 'archive-store',
      'settlement-list', 'settlement-figures', 'settlement-preview', 'settlement-save'].includes(body?.action) ||
      (body?.action === 'delete' && ['stores', 'coupons'].includes(body?.collection)))
  ) {
    return await authenticatedApi('/api/admin-data', body);
  }
  const isStaticWeb = typeof window !== 'undefined' && 
    (window.location.hostname.includes('el7lm.com') || window.location.hostname.includes('pages.dev') || window.location.hostname.includes('workers.dev'));

  // 1. Try server endpoint first only if running with Node/local backend
  if (!isStaticWeb) {
    try {
      return await authenticatedApi('/api/admin-' + endpoint, body);
    } catch {
      // fallback to Supabase direct client below
    }
  }

  // 2. Direct Supabase Implementation for Static Web / Cloudflare
  if (endpoint === 'users') {
    if (body.action === 'list') {
      const { data: profiles, error } = await supabase
        .from('profiles')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(200);
      if (error) console.warn('[adminApi] users.list error:', error);
      
      const { data: storesList } = await supabase.from('stores').select('id, name, logo, logo_url, owner_id');
      const storeMap = new Map((storesList || []).map(s => [s.id, s]));
      const storeOwnerMap = new Map((storesList || []).filter(s => s.owner_id).map(s => [s.owner_id, s.id]));

      return {
        users: (profiles || []).map(p => {
          const sId = p.store_id || storeOwnerMap.get(p.id) || '';
          const st = storeMap.get(sId);
          const resolvedAvatar = p.avatar_url || (p.role === 'restaurant' && st ? (st.logo_url || st.logo) : null);

          return {
            uid: p.id,
            id: p.id,
            fullName: p.full_name,
            email: p.email,
            phone: p.phone,
            role: p.role,
            duty: p.staff_duty || '',
            avatarUrl: resolvedAvatar || null,
            storeId: sId,
            courierStatus: p.courier_status || 'active',
            vehicleType: p.vehicle_type,
            vehiclePlate: p.vehicle_plate,
            vehicleMake: p.vehicle_make,
            vehicleModel: p.vehicle_model,
            hasThermalBox: p.has_thermal_box,
            hasThermalBackpack: p.has_thermal_backpack,
            disabled: p.courier_status === 'suspended',
            emailVerified: true,
            walletBalance: Number(p.wallet_balance || 0),
            ministry: p.ministry,
            floorNumber: p.floor_number,
            roomNumber: p.room_number,
            createdAt: p.created_at,
          };
        })
      };
    }

    if (body.action === 'create') {
      const cleanEmail = body.email ? String(body.email).trim().toLowerCase() : '';
      if (!cleanEmail) throw new Error('البريد الإلكتروني مطلوب لإنشاء الحساب.');

      let targetUid: string | null = null;

      // 1. Check if user already exists in profiles
      const { data: existingProfile } = await supabase
        .from('profiles')
        .select('id')
        .eq('email', cleanEmail)
        .maybeSingle();

      if (existingProfile?.id) {
        targetUid = existingProfile.id;
      } else {
        // 2. Native, clean Supabase Auth SignUp
        const { data: signUpData, error: signUpErr } = await supabase.auth.signUp({
          email: cleanEmail,
          password: body.password || 'San@123456!',
          options: {
            data: {
              full_name: body.fullName || body.name || 'مستخدم جديد',
              role: body.role || 'employee',
              phone: body.phone || '',
              store_id: body.storeId || null
            }
          }
        });

        if (signUpData?.user?.id) {
          targetUid = signUpData.user.id;
        } else if (signUpErr) {
          // If already registered, fetch profile again
          const { data: retryProfile } = await supabase
            .from('profiles')
            .select('id')
            .eq('email', cleanEmail)
            .maybeSingle();
          if (retryProfile?.id) {
            targetUid = retryProfile.id;
          } else {
            console.error('[adminApi] auth.signUp error:', signUpErr);
            throw new Error('تعذر إنشاء الحساب: ' + signUpErr.message);
          }
        }
      }

      if (!targetUid) {
        throw new Error('تعذر الحصول على معرف المستخدم المعتمد.');
      }

      // Update / Sync Profile attributes
      const profilePatch: Record<string, any> = {
        full_name: body.fullName || body.name || 'مستخدم جديد',
        phone: body.phone || '',
        role: body.role || 'employee',
        courier_status: body.role === 'courier' ? (body.courierStatus || 'active') : null,
        ...(body.duty ? { staff_duty: body.duty } : {}),
        vehicle_type: body.vehicleType || null,
        vehicle_plate: body.vehiclePlate || null,
        vehicle_make: body.vehicleMake || null,
        vehicle_model: body.vehicleModel || null,
        has_thermal_box: Boolean(body.hasThermalBox),
        has_thermal_backpack: Boolean(body.hasThermalBackpack),
        avatar_url: body.avatarUrl || null,
        updated_at: new Date().toISOString()
      };

      if (body.storeId) {
        profilePatch.store_id = body.storeId;
      }

      const { error: patchErr } = await supabase
        .from('profiles')
        .update(profilePatch)
        .eq('id', targetUid);

      if (patchErr) {
        console.warn('[adminApi] profiles sync warning:', patchErr);
      }

      // If restaurant owner, link store immediately
      if (body.role === 'restaurant' && body.storeId) {
        await supabase
          .from('stores')
          .update({ owner_id: targetUid })
          .eq('id', body.storeId);
      }

      return { ok: true, id: targetUid };
    }

    if (body.action === 'update') {
      const uid = body.uid || body.id;
      if (!uid) throw new Error('معرف الحساب مطلوب للتحديث.');

      const patch: Record<string, any> = {
        full_name: body.fullName || body.name,
        phone: body.phone,
        role: body.role,
        avatar_url: body.avatarUrl || null,
        vehicle_type: body.vehicleType || null,
        has_thermal_box: Boolean(body.hasThermalBox),
        has_thermal_backpack: Boolean(body.hasThermalBackpack),
        courier_status: body.role === 'courier' ? (body.courierStatus || 'active') : null,
        ...(body.duty !== undefined ? { staff_duty: body.duty || null } : {}),
        updated_at: new Date().toISOString()
      };

      if (body.storeId !== undefined) {
        patch.store_id = body.storeId;
      }

      const { error: profileErr } = await supabase.from('profiles').update(patch).eq('id', uid);
      if (profileErr) throw profileErr;

      if (body.role === 'restaurant' && body.storeId) {
        await supabase.from('stores').update({ owner_id: uid }).eq('id', body.storeId);
      }

      return { ok: true, id: uid, uid };
    }

    if (body.action === 'enable' || body.action === 'disable') {
      const newStatus = body.action === 'enable' ? 'active' : 'suspended';
      const { error } = await supabase.from('profiles').update({ courier_status: newStatus }).eq('id', body.uid);
      if (error) {
        console.error('[adminApi] enable/disable error:', error);
        throw new Error(error.message || 'تعذر تعديل حالة الحساب في قاعدة البيانات');
      }
      return { ok: true };
    }

    if (body.action === 'delete') {
      await supabase.from('profiles').delete().eq('id', body.uid);
      return { ok: true };
    }
  }

  if (endpoint === 'data') {
    if (body.action === 'session') return { ok: true };
    if (body.action === 'application-list') {
      const tables: Record<string, string> = {
        coupons: 'coupons',
        partnerApplications: 'partner_applications',
        jobApplications: 'job_applications',
      };
      const table = tables[body.collection];
      if (!table) return { items: [] };
      const { data, error } = await supabase
        .from(table)
        .select('*')
        .order('created_at', { ascending: false })
        .limit(500);
      if (error) {
        return authenticatedApi('/api/admin-data', body).catch(() => ({ items: [] }));
      }
      const items = (data || []).map((row: any) =>
        body.collection === 'coupons'
          ? {
              code: row.code,
              title: row.title || row.code,
              description: row.description || '',
              discountType: row.discount_type,
              value: Number(row.value),
              minOrder: Number(row.min_order),
              active: row.active,
            }
          : body.collection === 'partnerApplications'
            ? {
                id: row.id,
                businessName: row.business_name,
                partnerType: row.partner_type,
                contactName: row.contact_name,
                phone: row.phone,
                branchesCount: row.branches_count,
                locationInCapital: row.location_in_capital,
                notes: row.notes,
                status: row.status,
                storeId: row.store_id,
                createdAt: row.created_at,
              }
            : {
                ...(row.payload || {}),
                id: row.id,
                status: row.status,
                createdAt: row.created_at,
              }
      );
      return { items };
    }

    if (body.action === 'application-status') {
      const table = body.collection === 'partnerApplications' ? 'partner_applications' : 'job_applications';
      const { data, error } = await supabase
        .from(table)
        .update({ status: body.status, updated_at: new Date().toISOString() })
        .eq('id', body.id)
        .select('id')
        .maybeSingle();
      if (error || !data) {
        return authenticatedApi('/api/admin-data', body);
      }
      return { ok: true };
    }

    if (body.action === 'save' && body.collection === 'orders') {
      const orderId = body.id;
      const changes = body.data || {};
      if (changes.courierId) {
        const { data: order, error: lookupError } = await supabase.from('orders')
          .select('client_request_id').eq('id', orderId).maybeSingle();
        if (lookupError || !order) throw new Error('تعذر التحقق من الطلب قبل تعيين المندوب.');
        if (order.client_request_id?.startsWith('api-ord-')) {
          return authenticatedApi('/api/admin-data', body);
        }
      }
      const patch: Record<string, any> = { updated_at: new Date().toISOString() };
      
      if (changes.orderStatus || changes.status) {
        const st = changes.orderStatus || changes.status;
        patch.status = st === 'received' ? 'pending' : st;
      }
      if (changes.courierId !== undefined) patch.courier_id = changes.courierId || null;
      if (changes.courierName !== undefined) patch.courier_name = changes.courierName || null;
      if (changes.courierPhone !== undefined) patch.courier_phone = changes.courierPhone || null;
      if (changes.paymentStatus !== undefined) patch.payment_status = changes.paymentStatus;
      if (changes.paymentReference !== undefined) patch.payment_reference = changes.paymentReference;
      if (changes.paymentConfirmedAt !== undefined) patch.payment_confirmed_at = changes.paymentConfirmedAt;

      const { data, error } = await supabase.from('orders').update(patch).eq('id', orderId).select().maybeSingle();
      if (error) {
        console.error('[adminApi] order update error:', error);
        throw error;
      }
      if (patch.status) sendOrderStageNotice(orderId);
      return { ok: true, data };
    }

    if (body.action === 'save' && body.collection === 'stores') {
      const raw = body.data || {};
      const patch: Record<string, any> = {
        updated_at: new Date().toISOString()
      };

      if (raw.name !== undefined) patch.name = raw.name;
      if (raw.nameEn !== undefined || raw.name_en !== undefined) patch.name_en = raw.nameEn || raw.name_en || null;
      if (raw.type !== undefined) patch.type = raw.type;
      if (raw.category !== undefined) patch.category = raw.category;
      if (raw.logo !== undefined || raw.logoUrl !== undefined) patch.logo = raw.logo || raw.logoUrl;
      if (raw.banner !== undefined || raw.bannerUrl !== undefined) patch.banner = raw.banner || raw.bannerUrl;
      if (raw.status !== undefined) patch.status = raw.status;
      if (raw.deliveryTime !== undefined || raw.delivery_time !== undefined) patch.delivery_time = raw.deliveryTime || raw.delivery_time;
      if (raw.minOrder !== undefined || raw.min_order !== undefined) patch.min_order = Number(raw.minOrder ?? raw.min_order);
      if (raw.deliveryFee !== undefined || raw.delivery_fee !== undefined) patch.delivery_fee = Number(raw.deliveryFee ?? raw.delivery_fee);
      if (raw.preciseAddress !== undefined || raw.precise_address !== undefined) patch.precise_address = raw.preciseAddress || raw.precise_address;
      if (raw.locationInDistrict !== undefined || raw.location_in_district !== undefined) patch.location_in_district = raw.locationInDistrict || raw.location_in_district;
      if (raw.latitude !== undefined) patch.latitude = Number(raw.latitude);
      if (raw.longitude !== undefined) patch.longitude = Number(raw.longitude);
      if (raw.commissionRate !== undefined || raw.commission_rate !== undefined) patch.commission_rate = Number(raw.commissionRate ?? raw.commission_rate);
      if (raw.taxRate !== undefined || raw.tax_rate !== undefined) patch.tax_rate = Number(raw.taxRate ?? raw.tax_rate);

      const storeId = resolveSupabaseStoreUuid(body.id);
      const { error } = await supabase.from('stores').update(patch).eq('id', storeId);
      if (error) {
        console.warn('[adminApi] store update error:', error);
        throw error;
      }
      return { ok: true, id: storeId };
    }

    if (body.action === 'save' && body.collection === 'products') {
      const raw = body.data || {};
      const patch: Record<string, any> = {
        updated_at: new Date().toISOString()
      };

      if (raw.name !== undefined) patch.name = raw.name;
      if (raw.nameEn !== undefined || raw.name_en !== undefined) patch.name_en = raw.nameEn || raw.name_en || null;
      if (raw.description !== undefined) patch.description = raw.description || '';
      if (raw.price !== undefined && raw.price !== null) patch.price = Number(raw.price);
      if (raw.merchantPrice !== undefined) patch.merchant_price = raw.merchantPrice === null ? null : Number(raw.merchantPrice);
      if (raw.originalPrice !== undefined || raw.original_price !== undefined) {
        const orig = raw.originalPrice ?? raw.original_price;
        patch.original_price = orig ? Number(orig) : null;
      }
      if (raw.category !== undefined) patch.category = raw.category || 'عام';
      if (raw.categoryId !== undefined || raw.category_id !== undefined) patch.category_id = raw.categoryId || raw.category_id || null;
      if (raw.barcode !== undefined) patch.barcode = raw.barcode || null;
      if (raw.merchantPosSku !== undefined || raw.merchant_pos_sku !== undefined) patch.merchant_pos_sku = raw.merchantPosSku || raw.merchant_pos_sku || null;
      if (raw.badge !== undefined || raw.offerBadge !== undefined) patch.badge = raw.badge || raw.offerBadge || null;
      if (raw.imageUrl !== undefined || raw.image_url !== undefined) patch.image_url = raw.imageUrl || raw.image_url || null;
      if (raw.inStock !== undefined || raw.is_available !== undefined) patch.is_available = Boolean(raw.inStock ?? raw.is_available);
      if (raw.archived !== undefined) patch.archived = Boolean(raw.archived);
      if (raw.optionGroups !== undefined) patch.merchant_options = raw.optionGroups;
      if (raw.offerTitle !== undefined || raw.offer_title !== undefined) patch.offer_title = raw.offerTitle || raw.offer_title || null;
      if (raw.offerStatus !== undefined || raw.offer_status !== undefined) patch.offer_status = raw.offerStatus || raw.offer_status || null;
      if (raw.offerProposedPrice !== undefined || raw.offer_proposed_price !== undefined) {
        const op = raw.offerProposedPrice ?? raw.offer_proposed_price;
        patch.offer_proposed_price = op ? Number(op) : null;
      }
      if (raw.offerRejectionReason !== undefined || raw.offer_rejection_reason !== undefined) patch.offer_rejection_reason = raw.offerRejectionReason || raw.offer_rejection_reason || null;
      if (raw.offerStartDate !== undefined || raw.offer_start_date !== undefined) patch.offer_start_date = raw.offerStartDate || raw.offer_start_date || null;
      if (raw.offerEndDate !== undefined || raw.offer_end_date !== undefined) patch.offer_end_date = raw.offerEndDate || raw.offer_end_date || null;

      if (raw.storeId || raw.store_id) {
        patch.store_id = resolveSupabaseStoreUuid(raw.storeId || raw.store_id);
      }

      const { data: saved, error } = await supabase.from('products').update(patch).eq('id', body.id).select('id');
      if (error) {
        console.warn('[adminApi] products update error:', error);
        throw error;
      }
      // A new product: the server creates it.
      if (!saved?.length) return await authenticatedApi('/api/admin-data', body);
      return { ok: true, id: body.id };
    }
  }

  // On static web (Cloudflare Pages), there is no backend API endpoint so never call /api/*
  if (isStaticWeb) {
    console.warn(`[adminApi] Handled unmapped static request for ${endpoint}:`, body?.action);
    return { ok: true, items: [] };
  }

  return await authenticatedApi('/api/admin-' + endpoint, body);
}
