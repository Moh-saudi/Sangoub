import { AdminError, adminError, requireAdmin, validId } from '../adminRequest.ts';
import { mobileCors } from '../mobileCors.ts';
import { supabaseAdminClient } from '../supabaseAdmin.ts';
import {
  DEFAULT_CALL_CENTER_TEMPLATES,
  distributeOrdersRoundRobin,
  type AdminStaffDuty,
  type CallCenterAgent,
  type CallChannel,
  type CallConfirmStatus,
  type CallFollowupStatus,
  type CallInteraction,
  type CallOutcome,
  type CallStage,
  type CallTargetType,
  type CallTemplate,
  type OrderCallTask,
} from '../../src/utils/callCenter.ts';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CONFIRM_STATUSES: CallConfirmStatus[] = [
  'pending',
  'in_progress',
  'confirmed',
  'no_answer',
  'cancelled_by_customer',
];
const FOLLOWUP_STATUSES: CallFollowupStatus[] = ['pending', 'completed', 'no_answer', 'skipped'];
const TARGET_TYPES: CallTargetType[] = ['customer', 'merchant', 'courier'];
const CHANNELS: CallChannel[] = ['phone_call', 'whatsapp'];
const STAGES: CallStage[] = ['confirmation', 'operations', 'followup'];
const OUTCOMES: CallOutcome[] = ['answered', 'no_answer', 'busy', 'whatsapp_sent', 'issue_reported'];

function isMissingCallCenterSchema(error: any): boolean {
  const code = String(error?.code || '');
  const msg = String(error?.message || '').toLowerCase();
  return (
    code === 'PGRST205' ||
    code === '42P01' ||
    code === '42703' ||
    msg.includes('order_call_tasks') ||
    msg.includes('call_center_interactions') ||
    msg.includes('call_center_templates')
  );
}

function mapTaskRow(row: any): OrderCallTask {
  return {
    orderId: row.order_id,
    assignedAgentId: row.assigned_agent_id || null,
    assignedAgentName: row.assigned_agent_name || null,
    assignedAt: row.assigned_at || null,
    confirmStatus: (row.confirm_status as CallConfirmStatus) || 'pending',
    addressVerified: Boolean(row.address_verified),
    itemsVerified: Boolean(row.items_verified),
    amountVerified: Boolean(row.amount_verified),
    paymentVerified: Boolean(row.payment_verified),
    confirmAttempts: Number(row.confirm_attempts) || 0,
    confirmedBy: row.confirmed_by || null,
    confirmedByName: row.confirmed_by_name || null,
    confirmedAt: row.confirmed_at || null,
    confirmNotes: row.confirm_notes || '',
    followupStatus: (row.followup_status as CallFollowupStatus) || 'pending',
    serviceRating: row.service_rating == null ? null : Number(row.service_rating),
    courierRating: row.courier_rating == null ? null : Number(row.courier_rating),
    orderRating: row.order_rating == null ? null : Number(row.order_rating),
    issueCategory: row.issue_category || 'none',
    needsEscalation: Boolean(row.needs_escalation),
    escalationResolved: Boolean(row.escalation_resolved),
    followupAttempts: Number(row.followup_attempts) || 0,
    followupBy: row.followup_by || null,
    followupByName: row.followup_by_name || null,
    followupAt: row.followup_at || null,
    followupNotes: row.followup_notes || '',
    createdAt: row.created_at || null,
    updatedAt: row.updated_at || null,
  };
}

function mapInteractionRow(row: any): CallInteraction {
  return {
    id: row.id,
    orderId: row.order_id,
    agentId: row.agent_id || null,
    agentName: row.agent_name || 'موظف الإدارة',
    targetType: (row.target_type as CallTargetType) || 'customer',
    targetName: row.target_name || '',
    targetPhone: row.target_phone || '',
    channel: (row.channel as CallChannel) || 'phone_call',
    stage: (row.stage as CallStage) || 'confirmation',
    outcome: (row.outcome as CallOutcome) || 'answered',
    templateKey: row.template_key || null,
    messagePreview: row.message_preview || null,
    notes: row.notes || '',
    createdAt: row.created_at || new Date().toISOString(),
  };
}

function mapTemplateRow(row: any): CallTemplate {
  return {
    id: row.id,
    key: row.key,
    title: row.title,
    targetType: (row.target_type as CallTargetType) || 'customer',
    stage: (row.stage as CallStage) || 'confirmation',
    body: row.body,
    sortOrder: Number(row.sort_order) || 0,
    isActive: row.is_active !== false,
    updatedAt: row.updated_at || null,
  };
}

function normalizeDuty(raw: unknown): AdminStaffDuty {
  const clean = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (clean === 'call_center' || clean === 'كول سنتر') return 'call_center';
  if (clean === 'accountant' || clean === 'محاسب') return 'accountant';
  return 'super_admin';
}

async function listAdminAgents(client: ReturnType<typeof supabaseAdminClient>): Promise<CallCenterAgent[]> {
  const [{ data: profiles }, authRes] = await Promise.all([
    client.from('profiles').select('id,full_name,email,phone,role,staff_duty').eq('role', 'admin'),
    client.auth.admin.listUsers({ page: 1, perPage: 200 }).catch(() => ({ data: { users: [] } })),
  ]);

  let rows = profiles || [];
  if (!rows.length) {
    // Fallback without staff_duty in case staff_duty column wasn't added yet
    const fallback = await client.from('profiles').select('id,full_name,email,phone,role').eq('role', 'admin');
    rows = fallback.data || [];
  }

  const authMetaById = new Map<string, any>();
  for (const u of authRes?.data?.users || []) {
    if (u?.id) authMetaById.set(u.id, u);
  }

  return rows
    .map((p: any) => {
      const authUser = authMetaById.get(p.id);
      const duty = normalizeDuty(p.staff_duty || authUser?.user_metadata?.staff_duty);
      return {
        id: p.id,
        name: String(p.full_name || authUser?.user_metadata?.full_name || p.email || 'موظف الإدارة').trim(),
        email: p.email || authUser?.email || '',
        phone: p.phone || '',
        staffDuty: duty,
        isCallCenter: duty === 'call_center',
      };
    })
    .sort((a, b) => Number(b.isCallCenter) - Number(a.isCallCenter) || a.name.localeCompare(b.name, 'ar'));
}

function cleanRating(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const num = Number(value);
  if (!Number.isInteger(num) || num < 1 || num > 5) {
    throw new AdminError(400, 'التقييم يجب أن يكون رقماً بين 1 و5.');
  }
  return num;
}

export default async function handler(req: any, res: any) {
  res.setHeader('Cache-Control', 'no-store');
  if (mobileCors(req, res)) return;
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  try {
    const { actor } = await requireAdmin(req);
    const input = req.body || {};
    const action = typeof input.action === 'string' ? input.action : '';
    const client = supabaseAdminClient();
    const actorName = actor.name || actor.email || 'موظف الكول سنتر';

    if (action === 'bootstrap') {
      const [tasksRes, interactionsRes, templatesRes, agents] = await Promise.all([
        client
          .from('order_call_tasks')
          .select('*')
          .order('updated_at', { ascending: false })
          .limit(500),
        client
          .from('call_center_interactions')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(400),
        client
          .from('call_center_templates')
          .select('*')
          .order('sort_order', { ascending: true }),
        listAdminAgents(client),
      ]);

      const schemaMissing =
        isMissingCallCenterSchema(tasksRes.error) ||
        isMissingCallCenterSchema(interactionsRes.error) ||
        isMissingCallCenterSchema(templatesRes.error);

      if (schemaMissing) {
        return res.status(200).json({
          schemaReady: false,
          tasks: [],
          interactions: [],
          templates: DEFAULT_CALL_CENTER_TEMPLATES,
          agents,
          actor: { id: actor.uid, name: actorName },
        });
      }

      if (tasksRes.error) throw new AdminError(503, 'تعذر تحميل مهام الكول سنتر.');
      if (interactionsRes.error) throw new AdminError(503, 'تعذر تحميل سجل المكالمات.');
      if (templatesRes.error) throw new AdminError(503, 'تعذر تحميل قوالب الرسائل.');

      const templates = (templatesRes.data || []).length
        ? (templatesRes.data || []).map(mapTemplateRow)
        : DEFAULT_CALL_CENTER_TEMPLATES;

      return res.status(200).json({
        schemaReady: true,
        tasks: (tasksRes.data || []).map(mapTaskRow),
        interactions: (interactionsRes.data || []).map(mapInteractionRow),
        templates,
        agents,
        actor: { id: actor.uid, name: actorName },
      });
    }

    if (action === 'claim') {
      validId(input.orderId);
      const release = input.agentId === null;
      const requestedAgentId = release ? null : validId(input.agentId || actor.uid);
      const agents = await listAdminAgents(client);
      const targetAgent = requestedAgentId
        ? agents.find((a) => a.id === requestedAgentId) || { id: requestedAgentId, name: actorName }
        : null;

      const { data: existing, error: existingErr } = await client
        .from('order_call_tasks')
        .select('order_id,assigned_agent_id,assigned_agent_name')
        .eq('order_id', input.orderId)
        .maybeSingle();
      if (existingErr) {
        if (isMissingCallCenterSchema(existingErr)) {
          throw new AdminError(503, 'جدول مهام الكول سنتر غير مفعّل بعد في قاعدة البيانات.');
        }
        throw new AdminError(503, 'تعذر قراءة حالة إسناد الطلب.');
      }

      if (
        !release &&
        !input.force &&
        existing?.assigned_agent_id &&
        existing.assigned_agent_id !== requestedAgentId &&
        requestedAgentId === actor.uid
      ) {
        throw new AdminError(
          409,
          `هذا الطلب مستلم حالياً بواسطة ${existing.assigned_agent_name || 'زميل آخر'}.`
        );
      }

      const nowIso = new Date().toISOString();
      const upsertRow = {
        order_id: input.orderId,
        assigned_agent_id: release ? null : targetAgent!.id,
        assigned_agent_name: release ? null : targetAgent!.name,
        assigned_at: release ? null : nowIso,
        updated_at: nowIso,
      };
      const { data: saved, error: saveErr } = await client
        .from('order_call_tasks')
        .upsert(upsertRow, { onConflict: 'order_id' })
        .select('*')
        .single();
      if (saveErr) throw new AdminError(503, 'تعذر تحديث إسناد الطلب.');
      return res.status(200).json({ ok: true, task: mapTaskRow(saved) });
    }

    if (action === 'auto-assign') {
      const stage: 'confirmation' | 'followup' = input.stage === 'followup' ? 'followup' : 'confirmation';
      const orderIds: string[] = Array.isArray(input.orderIds)
        ? input.orderIds.filter((id: unknown) => typeof id === 'string' && UUID_RE.test(id)).slice(0, 100)
        : [];
      if (!orderIds.length) {
        return res.status(200).json({ ok: true, assignedCount: 0, tasks: [] });
      }

      const allAgents = await listAdminAgents(client);
      const requestedAgentIds = Array.isArray(input.agentIds)
        ? new Set(input.agentIds.filter((id: unknown) => typeof id === 'string' && UUID_RE.test(id)))
        : null;
      const callCenterAgents = allAgents.filter((a) => a.isCallCenter);
      const candidatePool =
        requestedAgentIds && requestedAgentIds.size > 0
          ? allAgents.filter((a) => requestedAgentIds.has(a.id))
          : callCenterAgents.length > 0
          ? callCenterAgents
          : allAgents;

      if (!candidatePool.length) {
        throw new AdminError(400, 'لا يوجد موظفو كول سنتر متاحون للتوزيع.');
      }

      const { data: existingTasks, error: tasksErr } = await client
        .from('order_call_tasks')
        .select('order_id,assigned_agent_id,confirm_status,followup_status');
      if (tasksErr) {
        if (isMissingCallCenterSchema(tasksErr)) {
          throw new AdminError(503, 'جداول الكول سنتر غير مفعّلة بعد في قاعدة البيانات.');
        }
        throw new AdminError(503, 'تعذر قراءة أحمال فريق الكول سنتر.');
      }

      const alreadyAssigned = new Set<string>();
      const loadByAgent = new Map<string, number>();
      for (const t of existingTasks || []) {
        if (t.assigned_agent_id) {
          alreadyAssigned.add(t.order_id);
          const isOpen =
            stage === 'confirmation'
              ? t.confirm_status !== 'confirmed' && t.confirm_status !== 'cancelled_by_customer'
              : t.followup_status !== 'completed' && t.followup_status !== 'skipped';
          if (isOpen) {
            loadByAgent.set(t.assigned_agent_id, (loadByAgent.get(t.assigned_agent_id) || 0) + 1);
          }
        }
      }

      const unassignedOrderIds = orderIds.filter((id) => !alreadyAssigned.has(id));
      const distribution = distributeOrdersRoundRobin(
        unassignedOrderIds,
        candidatePool.map((a) => ({ id: a.id, name: a.name, currentLoad: loadByAgent.get(a.id) || 0 }))
      );
      if (!distribution.length) {
        return res.status(200).json({ ok: true, assignedCount: 0, tasks: [] });
      }

      const nowIso = new Date().toISOString();
      const rows = distribution.map((item) => ({
        order_id: item.orderId,
        assigned_agent_id: item.agentId,
        assigned_agent_name: item.agentName,
        assigned_at: nowIso,
        updated_at: nowIso,
      }));
      const { data: savedRows, error: upsertErr } = await client
        .from('order_call_tasks')
        .upsert(rows, { onConflict: 'order_id' })
        .select('*');
      if (upsertErr) throw new AdminError(503, 'تعذر حفظ توزيع الطلبات على الفريق.');

      return res.status(200).json({
        ok: true,
        assignedCount: (savedRows || []).length,
        tasks: (savedRows || []).map(mapTaskRow),
      });
    }

    if (action === 'save-confirmation') {
      validId(input.orderId);
      const confirmStatus = input.confirmStatus as CallConfirmStatus;
      if (!CONFIRM_STATUSES.includes(confirmStatus)) {
        throw new AdminError(400, 'حالة المكالمة الأولى غير صالحة.');
      }

      const { data: existing, error: existingErr } = await client
        .from('order_call_tasks')
        .select('confirm_attempts,assigned_agent_id,assigned_agent_name,assigned_at')
        .eq('order_id', input.orderId)
        .maybeSingle();
      if (existingErr) {
        if (isMissingCallCenterSchema(existingErr)) {
          throw new AdminError(503, 'جداول الكول سنتر غير مفعّلة بعد في قاعدة البيانات.');
        }
        throw new AdminError(503, 'تعذر قراءة بيانات تأكيد الطلب.');
      }

      const nowIso = new Date().toISOString();
      const nextAttempts =
        (Number(existing?.confirm_attempts) || 0) + (input.incrementAttempt ? 1 : 0);
      const confirmNotes =
        typeof input.confirmNotes === 'string' ? input.confirmNotes.trim().slice(0, 1500) : '';

      const row = {
        order_id: input.orderId,
        assigned_agent_id: existing?.assigned_agent_id || actor.uid,
        assigned_agent_name: existing?.assigned_agent_name || actorName,
        assigned_at: existing?.assigned_at || nowIso,
        confirm_status: confirmStatus,
        address_verified: Boolean(input.addressVerified),
        items_verified: Boolean(input.itemsVerified),
        amount_verified: Boolean(input.amountVerified),
        payment_verified: Boolean(input.paymentVerified),
        confirm_attempts: nextAttempts,
        confirmed_by: confirmStatus === 'confirmed' ? actor.uid : null,
        confirmed_by_name: confirmStatus === 'confirmed' ? actorName : null,
        confirmed_at: confirmStatus === 'confirmed' ? nowIso : null,
        confirm_notes: confirmNotes,
        updated_at: nowIso,
      };

      const { data: saved, error: saveErr } = await client
        .from('order_call_tasks')
        .upsert(row, { onConflict: 'order_id' })
        .select('*')
        .single();
      if (saveErr) throw new AdminError(503, 'تعذر حفظ نتيجة المكالمة الأولى.');

      return res.status(200).json({ ok: true, task: mapTaskRow(saved) });
    }

    if (action === 'save-followup') {
      validId(input.orderId);
      const followupStatus = input.followupStatus as CallFollowupStatus;
      if (!FOLLOWUP_STATUSES.includes(followupStatus)) {
        throw new AdminError(400, 'حالة مكالمة المتابعة غير صالحة.');
      }

      const serviceRating = cleanRating(input.serviceRating);
      const courierRating = cleanRating(input.courierRating);
      const orderRating = cleanRating(input.orderRating);
      const issueCategory =
        typeof input.issueCategory === 'string' ? input.issueCategory.trim().slice(0, 80) : 'none';
      const followupNotes =
        typeof input.followupNotes === 'string' ? input.followupNotes.trim().slice(0, 1500) : '';

      const { data: existing, error: existingErr } = await client
        .from('order_call_tasks')
        .select('followup_attempts,assigned_agent_id,assigned_agent_name,assigned_at')
        .eq('order_id', input.orderId)
        .maybeSingle();
      if (existingErr) {
        if (isMissingCallCenterSchema(existingErr)) {
          throw new AdminError(503, 'جداول الكول سنتر غير مفعّلة بعد في قاعدة البيانات.');
        }
        throw new AdminError(503, 'تعذر قراءة بيانات المتابعة.');
      }

      const nowIso = new Date().toISOString();
      const nextAttempts =
        (Number(existing?.followup_attempts) || 0) + (input.incrementAttempt ? 1 : 0);

      const row = {
        order_id: input.orderId,
        assigned_agent_id: existing?.assigned_agent_id || actor.uid,
        assigned_agent_name: existing?.assigned_agent_name || actorName,
        assigned_at: existing?.assigned_at || nowIso,
        followup_status: followupStatus,
        service_rating: serviceRating,
        courier_rating: courierRating,
        order_rating: orderRating,
        issue_category: issueCategory || 'none',
        needs_escalation: Boolean(input.needsEscalation),
        escalation_resolved: Boolean(input.escalationResolved),
        followup_attempts: nextAttempts,
        followup_by: followupStatus === 'completed' ? actor.uid : null,
        followup_by_name: followupStatus === 'completed' ? actorName : null,
        followup_at: followupStatus === 'completed' ? nowIso : null,
        followup_notes: followupNotes,
        updated_at: nowIso,
      };

      const { data: saved, error: saveErr } = await client
        .from('order_call_tasks')
        .upsert(row, { onConflict: 'order_id' })
        .select('*')
        .single();
      if (saveErr) throw new AdminError(503, 'تعذر حفظ نتيجة مكالمة المتابعة والتقييم.');

      return res.status(200).json({ ok: true, task: mapTaskRow(saved) });
    }

    if (action === 'log-interaction') {
      validId(input.orderId);
      const targetType = input.targetType as CallTargetType;
      const channel = input.channel as CallChannel;
      const stage = input.stage as CallStage;
      const outcome = input.outcome as CallOutcome;
      if (!TARGET_TYPES.includes(targetType)) throw new AdminError(400, 'الطرف المستهدف غير صالح.');
      if (!CHANNELS.includes(channel)) throw new AdminError(400, 'قناة التواصل غير صالحة.');
      if (!STAGES.includes(stage)) throw new AdminError(400, 'مرحلة المتابعة غير صالحة.');
      if (!OUTCOMES.includes(outcome)) throw new AdminError(400, 'نتيجة التواصل غير صالحة.');

      const nowIso = new Date().toISOString();
      const interactionRow = {
        order_id: input.orderId,
        agent_id: actor.uid,
        agent_name: actorName,
        target_type: targetType,
        target_name: typeof input.targetName === 'string' ? input.targetName.trim().slice(0, 120) : '',
        target_phone: typeof input.targetPhone === 'string' ? input.targetPhone.trim().slice(0, 40) : '',
        channel,
        stage,
        outcome,
        template_key: typeof input.templateKey === 'string' ? input.templateKey.trim().slice(0, 80) : null,
        message_preview:
          typeof input.messagePreview === 'string' ? input.messagePreview.trim().slice(0, 1000) : null,
        notes: typeof input.notes === 'string' ? input.notes.trim().slice(0, 1000) : '',
      };

      const { data: savedInteraction, error: intErr } = await client
        .from('call_center_interactions')
        .insert(interactionRow)
        .select('*')
        .single();
      if (intErr) {
        if (isMissingCallCenterSchema(intErr)) {
          throw new AdminError(503, 'جداول الكول سنتر غير مفعّلة بعد في قاعدة البيانات.');
        }
        throw new AdminError(503, 'تعذر تسجيل المكالمة في السجل.');
      }

      const { data: existingTask } = await client
        .from('order_call_tasks')
        .select('order_id,assigned_agent_id,assigned_agent_name,assigned_at,confirm_attempts,followup_attempts')
        .eq('order_id', input.orderId)
        .maybeSingle();

      const taskPatch: Record<string, any> = {
        order_id: input.orderId,
        assigned_agent_id: existingTask?.assigned_agent_id || actor.uid,
        assigned_agent_name: existingTask?.assigned_agent_name || actorName,
        assigned_at: existingTask?.assigned_at || nowIso,
        updated_at: nowIso,
      };
      if (stage === 'confirmation') {
        taskPatch.confirm_attempts = (Number(existingTask?.confirm_attempts) || 0) + 1;
      } else if (stage === 'followup') {
        taskPatch.followup_attempts = (Number(existingTask?.followup_attempts) || 0) + 1;
      }
      const { data: savedTask } = await client
        .from('order_call_tasks')
        .upsert(taskPatch, { onConflict: 'order_id' })
        .select('*')
        .single();

      return res.status(200).json({
        ok: true,
        interaction: mapInteractionRow(savedInteraction),
        task: savedTask ? mapTaskRow(savedTask) : undefined,
      });
    }

    if (action === 'save-template') {
      const title = typeof input.title === 'string' ? input.title.trim().slice(0, 120) : '';
      const body = typeof input.body === 'string' ? input.body.trim().slice(0, 1200) : '';
      const targetType = input.targetType as CallTargetType;
      const stage = input.stage as CallStage;
      if (!title || !body) throw new AdminError(400, 'عنوان القالب ونص الرسالة مطلوبان.');
      if (!TARGET_TYPES.includes(targetType)) throw new AdminError(400, 'الطرف المستهدف للقالب غير صالح.');
      if (!STAGES.includes(stage)) throw new AdminError(400, 'مرحلة القالب غير صالحة.');

      const key =
        typeof input.key === 'string' && /^[a-z0-9_]{3,60}$/i.test(input.key.trim())
          ? input.key.trim().toLowerCase()
          : `tpl_${Date.now().toString(36)}`;

      const row = {
        key,
        title,
        target_type: targetType,
        stage,
        body,
        sort_order: Number(input.sortOrder) || 90,
        is_active: input.isActive !== false,
        updated_by: actor.uid,
        updated_at: new Date().toISOString(),
      };

      const { data: saved, error: tplErr } = await client
        .from('call_center_templates')
        .upsert(row, { onConflict: 'key' })
        .select('*')
        .single();
      if (tplErr) {
        if (isMissingCallCenterSchema(tplErr)) {
          throw new AdminError(503, 'جدول قوالب الكول سنتر غير مفعّل بعد في قاعدة البيانات.');
        }
        throw new AdminError(503, 'تعذر حفظ القالب.');
      }

      return res.status(200).json({ ok: true, template: mapTemplateRow(saved) });
    }

    if (action === 'delete-template') {
      validId(input.id);
      const { error } = await client.from('call_center_templates').delete().eq('id', input.id);
      if (error) throw new AdminError(503, 'تعذر حذف القالب.');
      return res.status(200).json({ ok: true, id: input.id });
    }

    if (action === 'reset-default-templates') {
      const nowIso = new Date().toISOString();
      const rows = DEFAULT_CALL_CENTER_TEMPLATES.map((tpl) => ({
        key: tpl.key,
        title: tpl.title,
        target_type: tpl.targetType,
        stage: tpl.stage,
        body: tpl.body,
        sort_order: tpl.sortOrder,
        is_active: true,
        updated_by: actor.uid,
        updated_at: nowIso,
      }));
      const { data: savedRows, error: resetErr } = await client
        .from('call_center_templates')
        .upsert(rows, { onConflict: 'key' })
        .select('*')
        .order('sort_order', { ascending: true });
      if (resetErr) {
        if (isMissingCallCenterSchema(resetErr)) {
          throw new AdminError(503, 'جدول قوالب الكول سنتر غير مفعّل بعد في قاعدة البيانات.');
        }
        throw new AdminError(503, 'تعذر تحديث القوالب الافتراضية.');
      }
      return res.status(200).json({
        ok: true,
        templates: (savedRows || []).map(mapTemplateRow),
      });
    }

    throw new AdminError(400, 'إجراء الكول سنتر غير معروف.');
  } catch (error) {
    return adminError(res, error);
  }
}
