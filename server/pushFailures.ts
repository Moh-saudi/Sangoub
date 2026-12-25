// Turns Firebase's per-device failures into one short Arabic line for the
// administration. Holds no token and no account.

export type PushFailure = { platform: string; code: string; detail?: string };

const PLATFORMS: Record<string, string> = { ios: 'آيفون', android: 'أندرويد', web: 'متصفح' };

const REASONS: Record<string, string> = {
  'third-party-auth-error': 'Firebase لا يستطيع الإرسال عبر Apple: راجع مفتاح APNs في إعدادات Firebase',
  'registration-token-not-registered': 'التطبيق حُذف من الجهاز أو أُوقفت إشعاراته',
  'invalid-registration-token': 'تسجيل الجهاز لم يعد صالحًا',
  'mismatched-credential': 'الجهاز مسجّل على مشروع Firebase آخر',
  'invalid-argument': 'رفض Firebase محتوى الإشعار',
  'server-unavailable': 'خدمة Firebase غير متاحة مؤقتًا',
  'message-rate-exceeded': 'عدد الإشعارات المرسلة أكبر من المسموح',
};

const shortCode = (code: string) => code.replace(/^messaging\//, '') || 'unknown';

/** For the person who sent it: which kind of device failed, and why. */
export function describePushFailures(failures: PushFailure[]): string {
  const counts = new Map<string, number>();
  for (const { platform, code } of failures) {
    const short = shortCode(code);
    const line = `${PLATFORMS[platform] || platform}: ${REASONS[short] || 'سبب غير معروف'} (${short})`;
    counts.set(line, (counts.get(line) || 0) + 1);
  }
  return [...counts].map(([line, count]) => (count > 1 ? `${line} × ${count}` : line)).join('، ');
}

/** For the campaign record: the same, with Firebase's own words. */
export function pushFailureRecord(failures: PushFailure[]): string | null {
  if (!failures.length) return null;
  const details = failures.map(({ platform, code, detail }) =>
    `${platform} ${shortCode(code)}: ${(detail || '').replace(/[\w-]{20,}:[\w-]{60,}/g, '[token]')}`);
  return [...new Set(details)].join(' | ').slice(0, 500);
}
