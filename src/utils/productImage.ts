import type { Product } from '../types';

/** A product with no picture of its own, even if a placeholder is shown for it. */
export const productHasNoImage = (product: Pick<Product, 'imageUrl' | 'imageMissing'>) =>
  Boolean(product.imageMissing) || !String(product.imageUrl || '').trim();
