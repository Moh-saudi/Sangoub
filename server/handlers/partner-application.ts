import { createHash } from 'node:crypto';
import { requireSameOriginJson } from '../publicRequest.ts';
import { AdminError, adminError } from '../adminRequest.ts';
import { supabaseAdminClient } from '../supabaseAdmin.ts';

const fields = ['id','businessName','partnerType','contactName','phone','branchesCount','locationInCapital','notes','status','createdAt'];
const types = new Set(['supermarket', 'produce', 'bakery', 'butchery', 'restaurant', 'cafe', 'roastery', 'other']);
const partnerId = /^partner-(?:[0-9]{10,16}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i;
export default async function handler(req: any, res: any) {
  res.setHeader('Cache-Control','no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  try {
    requireSameOriginJson(req);
    const input=req.body;
    if(!input||Object.keys(input).some(key=>!fields.includes(key))||typeof input.id!=='string'||!partnerId.test(input.id))
      throw new AdminError(400,'بيانات طلب الشراكة غير صالحة.');
    const requiredLimits = { businessName: 120, partnerType: 80, contactName: 120, phone: 30 };
    const optionalLimits = { branchesCount: 20, locationInCapital: 240, notes: 1000 };
    const payload: Record<string, string> = { status: 'pending' };
    for (const [field, limit] of Object.entries({ ...requiredLimits, ...optionalLimits })) {
      const value = input[field] ?? '';
      if (typeof value !== 'string' || value.length > limit || (field in requiredLimits && !value.trim())) {
        throw new AdminError(400, 'راجع بيانات النشاط ووسيلة التواصل.');
      }
      payload[field] = value.trim();
    }
    if (!types.has(payload.partnerType)) throw new AdminError(400, 'اختر نوع النشاط.');
    payload.branchesCount ||= '1';
    if (!/^(?:[1-9][0-9]?|100)$/.test(payload.branchesCount)) {
      throw new AdminError(400, 'عدد الفروع من 1 إلى 100.');
    }
    payload.locationInCapital ||= 'العاصمة الإدارية';
    const phone = /^(?:\+20|0)?(1[0125][0-9]{8})$/.exec(payload.phone);
    if (!phone) throw new AdminError(400, 'رقم الهاتف غير صالح.');
    const normalizedPhone = '0' + phone[1];
    payload.phone = normalizedPhone;
    const phoneHash=createHash('sha256').update(normalizedPhone).digest('hex');
    const {data,error}=await supabaseAdminClient().rpc('create_sangoub_partner_application',{p_id:input.id,p_payload:payload,p_phone_hash:phoneHash});
    if(error){
      if(error.message?.includes('PARTNER_APPLICATION_RATE_LIMIT'))throw new AdminError(429,'بلغت الحد اليومي لطلبات الشراكة.');
      if(error.code==='23505')return res.status(200).json({ok:true,id:input.id});
      throw new AdminError(503,'تعذر حفظ طلب الشراكة في Supabase.');
    }
    return res.status(200).json({ok:true,id:data?.id||input.id});
  } catch(error){ return adminError(res,error); }
}
