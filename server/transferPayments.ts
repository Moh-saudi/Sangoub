import { Buffer } from 'node:buffer';
import { randomUUID } from 'node:crypto';

export { instapayPaymentLink } from '../src/lib/instapayPaymentLink.ts';

export const transferReceiptLimit = 1024 * 1024;

export function walletPaymentNumber(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const phone = value.trim();
  return /^01[0125][0-9]{8}$/.test(phone) ? phone : null;
}

export function isTransferPayment(method: unknown): method is 'instapay' | 'vodafone_cash' {
  return method === 'instapay' || method === 'vodafone_cash';
}

export type TransferReceiptBucket = {
  put(key: string, bytes: Uint8Array, options: { httpMetadata: { contentType: string, cacheControl: string } }): Promise<unknown>;
  get(key: string): Promise<{ size: number, arrayBuffer(): Promise<ArrayBuffer> } | null>;
  delete(key: string): Promise<void>;
};

export function decodeTransferReceipt(value: unknown) {
  if (typeof value !== 'string' || value.length > 4 * Math.ceil(transferReceiptLimit / 3) + 23) return null;
  const match = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+=*)$/.exec(value);
  if (!match) return null;
  const [, type, encoded] = match;
  const bytes = Buffer.from(encoded, 'base64');
  if (bytes.length < 16 || bytes.length > transferReceiptLimit || bytes.toString('base64') !== encoded) return null;
  const valid = type === 'jpeg' ? bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255 &&
    bytes[bytes.length - 2] === 255 && bytes[bytes.length - 1] === 217
    : type === 'png' ? bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) &&
      bytes.toString('ascii', 12, 16) === 'IHDR'
    : bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP' &&
      bytes.readUInt32LE(4) + 8 === bytes.length;
  return valid ? { bytes, contentType: `image/${type}`, extension: type === 'jpeg' ? 'jpg' : type } : null;
}

export async function putTransferReceipt(bucket: TransferReceiptBucket, orderId: string, image: NonNullable<ReturnType<typeof decodeTransferReceipt>>) {
  const key = `receipts/${orderId.toLowerCase()}/${randomUUID()}.${image.extension}`;
  await bucket.put(key, image.bytes, { httpMetadata: { contentType: image.contentType, cacheControl: 'private, no-store' } });
  return key;
}

export async function readTransferReceipt(bucket: TransferReceiptBucket | undefined, orderId: string, reference: unknown) {
  if (typeof reference !== 'string') return null;
  if (reference.startsWith('data:')) return decodeTransferReceipt(reference) ? reference : null;

  const prefix = `receipts/${orderId.toLowerCase()}/`;
  const match = /^[a-f0-9-]{36}\.(jpg|png|webp)$/.exec(reference.slice(prefix.length));
  if (!reference.startsWith(prefix) || !match) return null;
  if (!bucket) throw new Error('Missing private receipt bucket');
  const object = await bucket.get(reference);
  if (!object || object.size > transferReceiptLimit) return null;
  const type = match[1] === 'jpg' ? 'jpeg' : match[1];
  const image = `data:image/${type};base64,${Buffer.from(await object.arrayBuffer()).toString('base64')}`;
  return decodeTransferReceipt(image) ? image : null;
}
