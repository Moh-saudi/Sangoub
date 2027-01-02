/**
 * The commission, tax registration and merchant prices are kept in tables only
 * the store's staff, the administration and the server read. Ask for them with
 * these embeds (a customer gets null) and pass the row through withPrivateTerms,
 * which puts them back under the column names the rest of the code uses.
 */
export const STORE_TERMS = 'store_terms(commission_rate,tax_number,tax_registration_number)';
export const PRODUCT_TERMS = 'product_terms(merchant_price)';

export function withPrivateTerms(row: any): any {
  if (!row) return row;
  const { store_terms, product_terms, ...rest } = row;
  return { ...rest, ...store_terms, ...product_terms };
}
