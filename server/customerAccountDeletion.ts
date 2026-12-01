export class CustomerAccountError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
export interface CustomerAccountDeletionGateway {
  authenticate(token: string): Promise<{ id: string } | null>;
  assertDeletable(owner: string): Promise<void>;
  revokeSessions(token: string): Promise<void>;
  deleteAccount(owner: string): Promise<void>;
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Account id is verified against Auth; no caller can name another target. */
export async function deleteOwnCustomerAccount(gateway: CustomerAccountDeletionGateway,
  token: string | undefined, input: unknown) {
  if (!token) throw new CustomerAccountError(401, 'يرجى تسجيل الدخول.');
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw new CustomerAccountError(400, 'بيانات التأكيد غير صالحة.');
  const body = input as Record<string, unknown>;
  if (Object.keys(body).some(key => !['action', 'userId', 'confirmation'].includes(key)) ||
    body.action !== 'delete-account' || body.confirmation !== 'DELETE_MY_ACCOUNT' ||
    typeof body.userId !== 'string' || !UUID.test(body.userId))
    throw new CustomerAccountError(400, 'تأكيد حذف الحساب مطلوب.');
  const user = await gateway.authenticate(token);
  if (!user) throw new CustomerAccountError(401, 'جلسة الدخول غير صالحة.');
  if (user.id !== body.userId) throw new CustomerAccountError(409, 'تغيّر الحساب. أعد فتح صفحة بيانات الحساب.');
  await gateway.assertDeletable(user.id);
  await gateway.revokeSessions(token);
  await gateway.deleteAccount(user.id);
  return { ok: true, userId: user.id };
}
