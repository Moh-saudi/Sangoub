import React, { useEffect, useState } from 'react';
import { Eye, EyeOff, KeyRound, Loader2 } from 'lucide-react';
import {
  PASSWORD_RECOVERY_EVENT,
  clearPasswordRecovery,
  isPasswordRecoveryPending,
  supabase,
} from '../lib/supabase';

const MIN_LENGTH = 6;

// Opens when someone arrives from a "reset password" email, on any page of
// the site, and asks for the new password before anything else.
export function PasswordRecoveryDialog() {
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (isPasswordRecoveryPending()) setOpen(true);
    const onRecovery = () => setOpen(true);
    window.addEventListener(PASSWORD_RECOVERY_EVENT, onRecovery);
    return () => window.removeEventListener(PASSWORD_RECOVERY_EVENT, onRecovery);
  }, []);

  if (!open) return null;

  const close = () => {
    clearPasswordRecovery();
    setOpen(false);
    setPassword('');
    setConfirm('');
    setError('');
    setDone(false);
  };

  const cancel = async () => {
    setBusy(true);
    try {
      // The reset link signs the user in; leaving without a new password
      // must not keep that session.
      await supabase.auth.signOut({ scope: 'local' });
    } finally {
      setBusy(false);
      close();
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (password.length < MIN_LENGTH) {
      setError(`كلمة المرور ${MIN_LENGTH} خانات على الأقل.`);
      return;
    }
    if (password !== confirm) {
      setError('كلمتا المرور غير متطابقتين.');
      return;
    }
    setBusy(true);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      if (!sessionData.session) {
        setError('انتهت صلاحية الرابط. اطلب رابطاً جديداً من "نسيت كلمة المرور؟".');
        return;
      }
      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) {
        setError(
          /different from the old/i.test(updateError.message)
            ? 'اختر كلمة مرور مختلفة عن القديمة.'
            : 'تعذر تغيير كلمة المرور. اطلب رابطاً جديداً وحاول مرة أخرى.'
        );
        return;
      }
      clearPasswordRecovery();
      setDone(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[1000] flex items-center justify-center bg-slate-900/50 p-4"
      dir="rtl"
      role="dialog"
      aria-modal="true"
      aria-labelledby="password-recovery-title"
    >
      <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl">
        <div className="flex items-center gap-3">
          <span className="w-10 h-10 rounded-xl bg-orange-50 text-[#FF5900] flex items-center justify-center shrink-0">
            <KeyRound size={20} />
          </span>
          <h2 id="password-recovery-title" className="m-0 text-base font-black text-slate-900">
            {done ? 'تم تغيير كلمة المرور' : 'اختر كلمة مرور جديدة'}
          </h2>
        </div>

        {done ? (
          <>
            <p className="m-0 mt-3 text-sm text-slate-600">
              استخدم كلمة المرور الجديدة في المرة القادمة. أنت مسجّل الدخول الآن.
            </p>
            <button
              type="button"
              onClick={close}
              className="mt-4 w-full h-11 rounded-xl bg-[#FF5900] border-0 text-white"
            >
              <span className="text-sm font-bold">متابعة</span>
            </button>
          </>
        ) : (
          <form onSubmit={submit} className="mt-4 space-y-3">
            <label className="block">
              <span className="block text-xs font-bold text-slate-700 mb-1">كلمة المرور الجديدة</span>
              <span className="relative block">
                <input
                  type={show ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoFocus
                  className="w-full h-11 rounded-xl border border-slate-200 text-sm outline-none focus:border-[#FF5900]"
                  style={{ paddingInlineStart: 12, paddingInlineEnd: 44 }}
                />
                <button
                  type="button"
                  onClick={() => setShow((v) => !v)}
                  aria-label={show ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                  className="absolute left-1 top-1/2 -translate-y-1/2 w-9 h-9 border-0 bg-transparent text-slate-500 inline-flex items-center justify-center"
                >
                  {show ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </span>
            </label>
            <label className="block">
              <span className="block text-xs font-bold text-slate-700 mb-1">أعد كتابتها</span>
              <input
                type={show ? 'text' : 'password'}
                autoComplete="new-password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                className="w-full h-11 px-3 rounded-xl border border-slate-200 text-sm outline-none focus:border-[#FF5900]"
              />
            </label>
            {error && (
              <p role="alert" className="m-0 text-xs font-bold text-rose-700">
                {error}
              </p>
            )}
            <button
              type="submit"
              disabled={busy}
              className="w-full h-11 rounded-xl bg-[#FF5900] border-0 text-white inline-flex items-center justify-center gap-2 disabled:opacity-60"
            >
              {busy && <Loader2 size={16} className="animate-spin" />}
              <span className="text-sm font-bold">حفظ كلمة المرور</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void cancel()}
              className="w-full h-10 border-0 bg-transparent text-slate-600"
            >
              <span className="text-xs font-bold">إلغاء</span>
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
