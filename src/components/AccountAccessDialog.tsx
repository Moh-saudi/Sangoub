import { useState } from 'react';
import {
  X,
  Copy,
  Check,
  Send,
  ExternalLink,
  ShieldCheck,
  Lock,
  Mail,
  Phone,
  User,
  Eye,
  EyeOff,
  Store,
  Sparkles,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import { adminApi } from '../lib/adminApi';

export interface AccountAccessDialogProps {
  uid?: string;
  email: string;
  role: string;
  duty?: string;
  fullName?: string;
  phone?: string;
  password?: string;
  storeName?: string;
  onClose: () => void;
}

function generateStrongPassword(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  const bytes = new Uint8Array(8);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let suffix = '';
  for (let i = 0; i < bytes.length; i += 1) {
    suffix += chars[bytes[i] % chars.length];
  }
  return `San@${suffix}`;
}

const roleNames: Record<string, string> = {
  employee: 'عميل متسوق / مستخدم المنظومة',
  restaurant: 'شريك تجاري / إدارة المتجر والطلبات',
  courier: 'كابتن / مندوب توصيل معتمد',
  admin: 'مدير المنظومة (إدارة عامة)',
};

const rolePortals: Record<string, { path: string; name: string }> = {
  employee: { path: '/', name: 'المتجر الرئيسي وسلة الطلبات' },
  restaurant: { path: '/merchant', name: 'بوابة الشريك والتاجر' },
  courier: { path: '/courier', name: 'بوابة كابتن التوصيل' },
  admin: { path: '/admin', name: 'لوحة الإدارة والتحكم' },
};

export function AccountAccessDialog({
  uid,
  email,
  role,
  duty = '',
  fullName = '',
  phone = '',
  password = '',
  storeName = '',
  onClose,
}: AccountAccessDialogProps) {
  const [savedPassword, setSavedPassword] = useState(password || '');
  const [draftPassword, setDraftPassword] = useState(password || '');
  const [isEditingPass, setIsEditingPass] = useState(!password);
  const [updating, setUpdating] = useState(false);
  const [updateMsg, setUpdateMsg] = useState<{ text: string; tone: 'success' | 'info' | 'error' } | null>(null);
  const [copiedPass, setCopiedPass] = useState(false);
  const [copiedMessage, setCopiedMessage] = useState(false);
  const [showPassword, setShowPassword] = useState(true);

  const portal =
    role === 'admin' && duty === 'call_center'
      ? { path: '/call', name: 'بوابة الكول سنتر ومتابعة الطلبات' }
      : role === 'admin' && duty === 'accountant'
      ? { path: '/finance', name: 'بوابة المحاسبة والتقارير المالية' }
      : rolePortals[role] || { path: '/', name: 'المنظومة الرئيسية' };
  const portalUrl = typeof window !== 'undefined' ? `${window.location.origin}${portal.path}` : portal.path;
  const roleTitle =
    role === 'admin' && duty === 'call_center'
      ? 'موظف كول سنتر — سنجوب لتكنولوجيا التوصيل'
      : role === 'admin' && duty === 'accountant'
      ? 'محاسب المنصة — سنجوب لتكنولوجيا التوصيل'
      : roleNames[role] || role;

  // Format phone to international WhatsApp format (e.g., 01012345678 -> 201012345678)
  const cleanPhone = phone.replace(/[^\d+]/g, '');
  let waPhone = cleanPhone;
  if (waPhone.startsWith('01')) {
    waPhone = '2' + waPhone;
  } else if (waPhone.startsWith('+')) {
    waPhone = waPhone.slice(1);
  }

  const passwordLine = savedPassword
    ? `كلمة المرور: ${savedPassword}`
    : 'كلمة المرور: (استخدم كلمة مرورك الحالية، أو اطلب من الإدارة إعادة تعيينها)';

  // Official secure WhatsApp welcome message
  const whatsappMessage = `مرحباً بك في سنجوب لتكنولوجيا التوصيل

تم تفعيل بيانات حسابك بنجاح. إليك بيانات تسجيل الدخول الرسمية الخاصة بك:

الاسم: ${fullName || 'فريق سنجوب'}
نوع الحساب: ${roleTitle}${storeName ? `\nالمتجر التابع له: ${storeName}` : ''}
البريد الإلكتروني: ${email}
رقم الهاتف: ${phone || 'المسجل بالنظام'}
${passwordLine}

رابط الدخول المباشر للبوابة:
${portalUrl}

تعليمات أمنية:
- يرجى الاحتفاظ بهذه البيانات وعدم مشاركتها مع أي جهة غير مخولة.
- يمكنك تسجيل الدخول بالبريد الإلكتروني وكلمة المرور مباشرة.

نتمنى لك تجربة موفقة ومتميزة مع فريق سنجوب لتكنولوجيا التوصيل!`;

  function handleOpenWhatsApp() {
    const encoded = encodeURIComponent(whatsappMessage);
    const url = waPhone ? `https://wa.me/${waPhone}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  }

  async function handleCopyMessage() {
    try {
      await navigator.clipboard.writeText(whatsappMessage);
      setCopiedMessage(true);
      setTimeout(() => setCopiedMessage(false), 3000);
    } catch {}
  }

  async function handleCopyPass() {
    if (!savedPassword) return;
    try {
      await navigator.clipboard.writeText(savedPassword);
      setCopiedPass(true);
      setTimeout(() => setCopiedPass(false), 2000);
    } catch {}
  }

  async function handleSaveNewPassword() {
    if (!uid) {
      setUpdateMsg({
        text: 'معرّف الحساب غير متاح لتحديث كلمة المرور مباشرة؛ استخدم زر "تعديل" بجانب الحساب.',
        tone: 'error',
      });
      return;
    }
    if (!draftPassword || draftPassword.length < 6 || draftPassword.length > 128) {
      setUpdateMsg({
        text: 'كلمة المرور يجب أن تكون بين 6 و128 حرفًا أو رقمًا.',
        tone: 'error',
      });
      return;
    }
    setUpdating(true);
    setUpdateMsg(null);
    try {
      await adminApi('users', {
        action: 'set-password',
        uid,
        password: draftPassword,
      });
      setSavedPassword(draftPassword);
      setIsEditingPass(false);
      setUpdateMsg({
        text: 'تم اعتماد وتحديث كلمة المرور بنجاح. يمكنك نسخها أو إرسالها عبر واتساب الآن.',
        tone: 'success',
      });
    } catch (e: any) {
      setUpdateMsg({
        text: 'تعذر التحديث: ' + (e?.message || 'خطأ غير معروف'),
        tone: 'error',
      });
    } finally {
      setUpdating(false);
    }
  }

  return (
    <div
      dir="rtl"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/65 backdrop-blur-xs animate-fadeIn"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-lg w-full overflow-hidden flex flex-col max-h-[92vh] animate-scaleUp">
        {/* Header */}
        <div className="bg-gradient-to-r from-teal-800 to-slate-900 text-white p-4 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-teal-600/60 border border-teal-400/40 flex items-center justify-center">
              <ShieldCheck size={20} className="text-teal-200" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-white flex items-center gap-2">
                <span>بيانات الحساب وتسجيل الدخول</span>
                <span className="text-[10px] bg-teal-500/30 text-teal-200 border border-teal-400/30 px-2 py-0.5 rounded-full font-medium">
                  {roleTitle}
                </span>
              </h2>
              <p className="text-[11px] text-teal-100/80">بيانات الاعتماد الرسمية للدخول للبوابة</p>
            </div>
          </div>
          <button
            onClick={onClose}
            type="button"
            className="text-slate-300 hover:text-white p-1 rounded-lg hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-4 overflow-y-auto">
          {/* Credentials Card */}
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2.5 text-xs">
            {fullName && (
              <div className="flex items-center justify-between py-1 border-b border-slate-200/60">
                <span className="text-slate-500 flex items-center gap-1.5">
                  <User size={13} className="text-slate-400" />
                  الاسم بالكامل:
                </span>
                <span className="font-bold text-slate-800">{fullName}</span>
              </div>
            )}

            <div className="flex items-center justify-between py-1 border-b border-slate-200/60">
              <span className="text-slate-500 flex items-center gap-1.5">
                <Mail size={13} className="text-slate-400" />
                البريد الإلكتروني:
              </span>
              <span className="font-mono text-slate-800 font-semibold" dir="ltr">
                {email}
              </span>
            </div>

            {phone && (
              <div className="flex items-center justify-between py-1 border-b border-slate-200/60">
                <span className="text-slate-500 flex items-center gap-1.5">
                  <Phone size={13} className="text-slate-400" />
                  رقم الهاتف (واتساب):
                </span>
                <span className="font-mono text-slate-800 font-semibold" dir="ltr">
                  {phone}
                </span>
              </div>
            )}

            {storeName && (
              <div className="flex items-center justify-between py-1 border-b border-slate-200/60">
                <span className="text-slate-500 flex items-center gap-1.5">
                  <Store size={13} className="text-amber-600" />
                  المتجر التابع له:
                </span>
                <span className="font-bold text-amber-900">{storeName}</span>
              </div>
            )}

            {/* Password Row with Edit & Generate options */}
            <div className="space-y-2 py-2.5 px-3 bg-amber-50/90 border border-amber-200/90 rounded-xl">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-amber-900 font-bold flex items-center gap-1.5 text-xs">
                  <Lock size={14} className="text-amber-700" />
                  <span>كلمة المرور (تعيين / تغيير):</span>
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      const generated = generateStrongPassword();
                      setDraftPassword(generated);
                      setShowPassword(true);
                      setIsEditingPass(true);
                      setUpdateMsg({
                        text: 'تم توليد كلمة مرور قوية، اضغط "حفظ واعتماد بالنظام" لتفعيلها فورًا.',
                        tone: 'info',
                      });
                    }}
                    className="px-2 py-0.5 bg-white border border-amber-300 hover:bg-amber-100 rounded text-[10px] font-bold text-amber-900 flex items-center gap-1 cursor-pointer shadow-2xs"
                    title="توليد كلمة مرور جديدة تلقائياً"
                  >
                    <Sparkles size={11} className="text-amber-600" />
                    <span>توليد كلمة مرور</span>
                  </button>
                  {savedPassword && (
                    <button
                      type="button"
                      onClick={() => {
                        setDraftPassword(savedPassword);
                        setIsEditingPass((prev) => !prev);
                      }}
                      className="px-2 py-0.5 bg-white border border-slate-300 hover:bg-slate-100 rounded text-[10px] font-bold text-slate-700 flex items-center gap-1 cursor-pointer"
                    >
                      <span>{isEditingPass ? 'إلغاء' : 'تغيير'}</span>
                    </button>
                  )}
                </div>
              </div>

              {!savedPassword && (
                <p className="text-[11px] leading-relaxed text-amber-900/90 bg-white/70 border border-amber-200/70 rounded-lg px-2.5 py-1.5">
                  كلمات المرور مشفرة في النظام ولا يمكن عرض كلمة المرور القديمة. اكتب كلمة مرور جديدة أو اضغط «توليد كلمة مرور» ثم «حفظ واعتماد بالنظام» لتفعيلها فورًا.
                </p>
              )}

              {isEditingPass ? (
                <div className="flex items-center gap-2 pt-1">
                  <div className="relative flex-1">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={draftPassword}
                      onChange={(e) => setDraftPassword(e.target.value)}
                      dir="ltr"
                      minLength={6}
                      maxLength={128}
                      autoComplete="new-password"
                      className="w-full h-8 pl-8 pr-2.5 bg-white border border-amber-400 rounded-lg text-xs font-mono font-bold text-slate-900 focus:outline-none focus:ring-1 focus:ring-amber-500"
                      placeholder="أدخل كلمة مرور جديدة (6 خانات فأكثر)"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                      title={showPassword ? 'إخفاء' : 'إظهار'}
                    >
                      {showPassword ? <EyeOff size={13} /> : <Eye size={13} />}
                    </button>
                  </div>
                  <button
                    type="button"
                    disabled={updating}
                    onClick={handleSaveNewPassword}
                    className="h-8 px-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[11px] font-bold cursor-pointer transition-colors shrink-0 disabled:opacity-50"
                  >
                    {updating ? 'جارٍ الحفظ...' : 'حفظ واعتماد بالنظام'}
                  </button>
                </div>
              ) : (
                <div className="flex items-center justify-between pt-1">
                  <span className="font-mono font-bold text-amber-950 text-sm tracking-wider" dir="ltr">
                    {showPassword ? savedPassword : '••••••••••••'}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      className="text-slate-500 hover:text-slate-700 p-1 cursor-pointer"
                      title={showPassword ? 'إخفاء' : 'إظهار'}
                    >
                      {showPassword ? <EyeOff size={14} /> : <Eye size={14} />}
                    </button>
                    <button
                      type="button"
                      onClick={handleCopyPass}
                      className="px-2.5 py-1 bg-white border border-amber-300 rounded-md text-[11px] font-bold text-amber-900 hover:bg-amber-100 flex items-center gap-1 cursor-pointer shadow-2xs"
                    >
                      {copiedPass ? <Check size={12} className="text-emerald-600" /> : <Copy size={12} />}
                      <span>{copiedPass ? 'تم النسخ' : 'نسخ الرقم السري'}</span>
                    </button>
                  </div>
                </div>
              )}

              {updateMsg && (
                <p
                  className={`text-[11px] font-medium pt-0.5 flex items-center gap-1 ${
                    updateMsg.tone === 'success'
                      ? 'text-emerald-700'
                      : updateMsg.tone === 'error'
                        ? 'text-rose-700'
                        : 'text-amber-800'
                  }`}
                >
                  {updateMsg.tone === 'success' ? (
                    <CheckCircle2 size={12} className="shrink-0" />
                  ) : updateMsg.tone === 'error' ? (
                    <AlertCircle size={12} className="shrink-0" />
                  ) : null}
                  <span>{updateMsg.text}</span>
                </p>
              )}
            </div>

            <div className="flex items-center justify-between pt-1 text-[11px]">
              <span className="text-slate-500">رابط البوابة المباشرة:</span>
              <a
                href={portal.path}
                target="_blank"
                rel="noreferrer"
                className="text-teal-700 hover:text-teal-900 font-bold underline flex items-center gap-1"
              >
                <span>{portal.name} ({portal.path})</span>
                <ExternalLink size={11} />
              </a>
            </div>
          </div>

          {/* Big WhatsApp Action Button */}
          <div className="space-y-2 pt-1">
            <button
              type="button"
              onClick={handleOpenWhatsApp}
              className="w-full py-3 px-4 bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white rounded-xl font-bold text-xs flex items-center justify-center gap-2 shadow-sm transition-all cursor-pointer"
            >
              <Send size={16} />
              <span>إرسال بيانات الدخول عبر واتساب مباشرة</span>
            </button>

            <button
              type="button"
              onClick={handleCopyMessage}
              className="w-full py-2 px-3 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 rounded-xl font-medium text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              {copiedMessage ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}
              <span>{copiedMessage ? 'تم نسخ رسالة الواتساب بالكامل للمحفظة!' : 'نسخ نص رسالة الواتساب'}</span>
            </button>
          </div>
        </div>

        {/* Footer */}
        <div className="bg-slate-50 p-3 border-t border-slate-200 flex justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 bg-slate-800 hover:bg-slate-900 text-white font-bold text-xs rounded-xl transition-colors cursor-pointer"
          >
            تم، إغلاق
          </button>
        </div>
      </div>
    </div>
  );
}
