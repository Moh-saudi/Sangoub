import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { expectedOutputs } from '../scripts/generate-legal.ts';
import { LEGAL_DOCUMENTS } from '../src/legal/legalContent.ts';

test('generated legal pages match src/legal/legalContent.ts', () => {
  for (const [file, content] of Object.entries(expectedOutputs())) {
    assert.equal(readFileSync(file, 'utf8'), content, `${file} is stale: run npm run legal:generate`);
  }
});

test('privacy policy keeps the account deletion anchor used by Google Play', () => {
  assert.ok(LEGAL_DOCUMENTS.privacy.sections.some((section) => section.id === 'account-deletion'));
  assert.match(readFileSync('public/privacy.html', 'utf8'), /<section id="account-deletion">/);
});
