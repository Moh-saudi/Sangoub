-- Call Center Operations & Follow-Up System
-- Adds admin specialization (`staff_duty`), per-order call tasks (Call #1 & Call #2),
-- three-party interaction logs (customer / merchant / courier), and editable WhatsApp templates.

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS staff_duty text;

CREATE TABLE IF NOT EXISTS public.order_call_tasks (
  order_id uuid PRIMARY KEY REFERENCES public.orders(id) ON DELETE CASCADE,
  assigned_agent_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  assigned_agent_name text,
  assigned_at timestamptz,
  confirm_status text NOT NULL DEFAULT 'pending'
    CHECK (confirm_status IN ('pending', 'in_progress', 'confirmed', 'no_answer', 'cancelled_by_customer')),
  address_verified boolean NOT NULL DEFAULT false,
  items_verified boolean NOT NULL DEFAULT false,
  amount_verified boolean NOT NULL DEFAULT false,
  payment_verified boolean NOT NULL DEFAULT false,
  confirm_attempts integer NOT NULL DEFAULT 0,
  confirmed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  confirmed_by_name text,
  confirmed_at timestamptz,
  confirm_notes text,
  followup_status text NOT NULL DEFAULT 'pending'
    CHECK (followup_status IN ('pending', 'completed', 'no_answer', 'skipped')),
  service_rating smallint CHECK (service_rating IS NULL OR (service_rating BETWEEN 1 AND 5)),
  courier_rating smallint CHECK (courier_rating IS NULL OR (courier_rating BETWEEN 1 AND 5)),
  order_rating smallint CHECK (order_rating IS NULL OR (order_rating BETWEEN 1 AND 5)),
  issue_category text DEFAULT 'none',
  needs_escalation boolean NOT NULL DEFAULT false,
  escalation_resolved boolean NOT NULL DEFAULT false,
  followup_attempts integer NOT NULL DEFAULT 0,
  followup_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  followup_by_name text,
  followup_at timestamptz,
  followup_notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_order_call_tasks_assigned_agent
  ON public.order_call_tasks(assigned_agent_id);
CREATE INDEX IF NOT EXISTS idx_order_call_tasks_confirmed_by
  ON public.order_call_tasks(confirmed_by);
CREATE INDEX IF NOT EXISTS idx_order_call_tasks_followup_by
  ON public.order_call_tasks(followup_by);
CREATE INDEX IF NOT EXISTS idx_order_call_tasks_confirm_queue
  ON public.order_call_tasks(confirm_status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_order_call_tasks_followup_queue
  ON public.order_call_tasks(followup_status, updated_at DESC);

CREATE TABLE IF NOT EXISTS public.call_center_interactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  agent_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  agent_name text NOT NULL,
  target_type text NOT NULL CHECK (target_type IN ('customer', 'merchant', 'courier')),
  target_name text,
  target_phone text,
  channel text NOT NULL CHECK (channel IN ('phone_call', 'whatsapp')),
  stage text NOT NULL CHECK (stage IN ('confirmation', 'operations', 'followup')),
  outcome text NOT NULL CHECK (outcome IN ('answered', 'no_answer', 'busy', 'whatsapp_sent', 'issue_reported')),
  template_key text,
  message_preview text,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_call_interactions_order_created
  ON public.call_center_interactions(order_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_call_interactions_agent_created
  ON public.call_center_interactions(agent_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_call_interactions_created_at
  ON public.call_center_interactions(created_at DESC);

CREATE TABLE IF NOT EXISTS public.call_center_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key text UNIQUE NOT NULL,
  title text NOT NULL,
  target_type text NOT NULL CHECK (target_type IN ('customer', 'merchant', 'courier')),
  stage text NOT NULL CHECK (stage IN ('confirmation', 'operations', 'followup')),
  body text NOT NULL,
  sort_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_call_templates_updated_by
  ON public.call_center_templates(updated_by);

ALTER TABLE public.order_call_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.call_center_interactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.call_center_templates ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins manage order call tasks" ON public.order_call_tasks;
CREATE POLICY "Admins manage order call tasks"
  ON public.order_call_tasks
  FOR ALL
  TO authenticated
  USING ((SELECT sangoub_private.is_system_admin()))
  WITH CHECK ((SELECT sangoub_private.is_system_admin()));

DROP POLICY IF EXISTS "Admins manage call center interactions" ON public.call_center_interactions;
CREATE POLICY "Admins manage call center interactions"
  ON public.call_center_interactions
  FOR ALL
  TO authenticated
  USING ((SELECT sangoub_private.is_system_admin()))
  WITH CHECK ((SELECT sangoub_private.is_system_admin()));

DROP POLICY IF EXISTS "Admins manage call center templates" ON public.call_center_templates;
CREATE POLICY "Admins manage call center templates"
  ON public.call_center_templates
  FOR ALL
  TO authenticated
  USING ((SELECT sangoub_private.is_system_admin()))
  WITH CHECK ((SELECT sangoub_private.is_system_admin()));

INSERT INTO public.call_center_templates (key, title, target_type, stage, body, sort_order)
VALUES
  (
    'cust_confirm_order',
    'تأكيد الطلب والعنوان',
    'customer',
    'confirmation',
    'أهلاً بحضرتك يا {العميل}، معاك فريق سنجوب لتكنولوجيا التوصيل بخصوص طلب رقم {رقم_الطلب} من {المتجر} بقيمة {المبلغ} ({طريقة_الدفع}). نرجو تأكيد العنوان: {العنوان}.',
    10
  ),
  (
    'cust_transfer_review',
    'مراجعة التحويل المالي / إنستاباي',
    'customer',
    'confirmation',
    'أهلاً {العميل}، معاك فريق سنجوب لتكنولوجيا التوصيل بخصوص طلبك رقم {رقم_الطلب} بقيمة {المبلغ} ({طريقة_الدفع}). يرجى إرسال صورة إيصال التحويل أو الرقم المرجعي لتأكيد السداد واستمرار التحضير.',
    20
  ),
  (
    'cust_on_the_way',
    'الطلب في الطريق مع المندوب',
    'customer',
    'operations',
    'سنجوب لتكنولوجيا التوصيل: طلبك رقم {رقم_الطلب} خرج الآن من {المتجر} مع الكابتن {المندوب} وفي طريقه إليك على {العنوان}. الإجمالي: {المبلغ}.',
    30
  ),
  (
    'cust_followup_rating',
    'متابعة ما بعد التسليم والتقييم',
    'customer',
    'followup',
    'أهلاً {العميل}، معاك فريق سنجوب لتكنولوجيا التوصيل. نتمنى يكون طلبك رقم {رقم_الطلب} من {المتجر} وصل على أكمل وجه، ويسعدنا تقييمك للخدمة والمندوب {المندوب} وجودة الطلب.',
    40
  ),
  (
    'merchant_confirm_prep',
    'تأكيد استلام وتجهيز الطلب',
    'merchant',
    'confirmation',
    'أهلاً فريق {المتجر}، معكم فريق سنجوب لتكنولوجيا التوصيل. يرجى تأكيد استلام وبدء تجهيز طلب رقم {رقم_الطلب} للعميل {العميل} بقيمة {المبلغ}.',
    50
  ),
  (
    'merchant_prep_delay',
    'استعجال وتأكيد الجاهزية',
    'merchant',
    'operations',
    'متابعة من سنجوب لتكنولوجيا التوصيل بخصوص طلب رقم {رقم_الطلب} من {المتجر}: هل الطلب جاهز للاستلام لأن الكابتن في طريقه إليكم؟',
    60
  ),
  (
    'courier_pickup_details',
    'بيانات الاستلام وعنوان العميل',
    'courier',
    'operations',
    'سنجوب لتكنولوجيا التوصيل — كابتن {المندوب}، بخصوص طلب رقم {رقم_الطلب} من {المتجر} إلى {العميل} ({العنوان}) — المطلوب تحصيله: {المبلغ} ({طريقة_الدفع}).',
    70
  ),
  (
    'courier_delivery_check',
    'متابعة التسليم والتحصيل',
    'courier',
    'operations',
    'سنجوب لتكنولوجيا التوصيل — كابتن {المندوب}، نتابع معك تسليم طلب رقم {رقم_الطلب} للعميل {العميل} وتأكيد التحصيل ({المبلغ}). طمّنّا عند الوصول.',
    80
  )
ON CONFLICT (key) DO NOTHING;
