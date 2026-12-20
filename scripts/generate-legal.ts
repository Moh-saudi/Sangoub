/**
 * Builds public/terms.html, public/privacy.html and the Flutter legal asset
 * from src/legal/legalContent.ts.
 *   npm run legal:generate          write the files
 *   npm run legal:generate -- --check   fail if any file is out of date
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import {
  LEGAL_COMPANY,
  LEGAL_DOCUMENTS,
  type LegalBlock,
  type LegalDocument,
  type LegalItem,
} from '../src/legal/legalContent.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FLUTTER_ASSET = 'mobile_app/assets/content/customer-legal.json';

const escapeHtml = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Escapes text and links the official email address and phone numbers. */
function linkifyHtml(value: string): string {
  let html = escapeHtml(value);
  html = html.replace(LEGAL_COMPANY.email, `<a href="mailto:${LEGAL_COMPANY.email}">${LEGAL_COMPANY.email}</a>`);
  for (const phone of LEGAL_COMPANY.phones) {
    html = html.replace(phone, `<a href="tel:+2${phone}" dir="ltr">${phone}</a>`);
  }
  return html;
}

function itemHtml(item: LegalItem): string {
  return typeof item === 'string'
    ? `<li>${linkifyHtml(item)}</li>`
    : `<li><strong>${escapeHtml(item.lead)}</strong> ${linkifyHtml(item.text)}</li>`;
}

function blockHtml(block: LegalBlock): string {
  if (typeof block === 'string') return `      <p>${linkifyHtml(block)}</p>`;
  if ('list' in block) return `      <ul>\n${block.list.map((item) => `        ${itemHtml(item)}`).join('\n')}\n      </ul>`;
  if ('note' in block) return `      <p class="note">${linkifyHtml(block.note)}</p>`;
  return `      <p><a class="action" href="${escapeHtml(block.link.href)}">${escapeHtml(block.link.text)}</a></p>`;
}

export function renderHtml(doc: LegalDocument): string {
  const sections = doc.sections.map((section) => [
    `    <section${section.id ? ` id="${section.id}"` : ''}>`,
    `      <h2>${escapeHtml(section.title)}</h2>`,
    ...section.blocks.map(blockHtml),
    '    </section>',
  ].join('\n')).join('\n\n');
  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(doc.htmlTitle)} | سنجوب - Sangoub</title>
  <link rel="icon" type="image/png" href="/brand/sangoub-mark-white-32.png">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700;800&display=swap" rel="stylesheet">
  <style>
    body { font-family: 'Cairo', sans-serif; background-color: #f8fafc; color: #1e293b; line-height: 1.8; margin: 0; padding: 0; }
    .topbar { background: #15323e; display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; padding: 0.75rem 1rem; flex-wrap: wrap; }
    .topbar a, .topbar button { font-family: inherit; font-size: 0.875rem; font-weight: 700; text-decoration: none; border-radius: 0.75rem; padding: 0.45rem 0.9rem; cursor: pointer; }
    .back { background: #ffffff; color: #15323e; border: 0; }
    .store { background: #ff5900; color: #ffffff; }
    .topbar a:focus-visible, .topbar button:focus-visible { outline: 2px solid #fed7aa; outline-offset: 2px; }
    .header { background: #15323e; color: white; padding: 1.5rem 1rem 2.5rem; text-align: center; }
    .header h1 { margin: 0 0 0.5rem 0; font-size: 2rem; color: #f97316; }
    .container { max-width: 850px; margin: -1.5rem auto 3rem auto; background: white; border-radius: 1rem; box-shadow: 0 10px 25px -5px rgba(0,0,0,0.05); padding: 2.5rem; }
    h2 { color: #0f172a; border-bottom: 2px solid #fed7aa; padding-bottom: 0.5rem; margin-top: 2rem; font-size: 1.2rem; }
    ul { padding-right: 1.5rem; }
    li { margin-bottom: 0.5rem; }
    a { color: #ea580c; }
    .updated { color: #64748b; font-size: 0.9rem; }
    .note { background: #fff7ed; border: 1px solid #ffedd5; border-radius: 0.75rem; padding: 1rem; }
    .action { font-weight: 700; }
    .footer { text-align: center; font-size: 0.875rem; color: #64748b; margin-top: 2rem; border-top: 1px solid #e2e8f0; padding-top: 1.5rem; }
    @media (max-width: 640px) { .container { padding: 1.25rem; margin-top: 0; border-radius: 0; } }
  </style>
</head>
<body>
  <nav class="topbar" aria-label="التنقل">
    <button type="button" class="back" onclick="if (history.length > 1) { history.back(); } else { location.href = '/'; }">&#8594; رجوع</button>
    <a class="store" href="/">العودة إلى المتجر</a>
  </nav>
  <div class="header">
    <h1>سنجوب | Sangoub</h1>
    <p>منصة التوصيل والخدمات اللوجستية الذكية</p>
  </div>
  <div class="container">
    <h2>${escapeHtml(doc.title)}</h2>
    <p class="updated">آخر تحديث: ${escapeHtml(doc.updated)}</p>
${doc.intro.map((p) => `    <p>${linkifyHtml(p)}</p>`).join('\n')}

${sections}

    <div class="footer">
      <p><a href="/">العودة إلى المتجر</a> · <a href="/terms.html">الشروط والأحكام</a> · <a href="/privacy.html">سياسة الخصوصية</a></p>
      <p>© 2026 سنجوب - Sangoub | ${escapeHtml(LEGAL_COMPANY.owner)}</p>
    </div>
  </div>
</body>
</html>
`;
}

type Node = string | { tag: string; className?: string; href?: string; children?: Node[] };

function itemNode(item: LegalItem): Node {
  return typeof item === 'string'
    ? { tag: 'li', children: [item] }
    : { tag: 'li', children: [{ tag: 'strong', children: [item.lead] }, ` ${item.text}`] };
}

function blockNode(block: LegalBlock): Node {
  if (typeof block === 'string') return { tag: 'p', children: [block] };
  if ('list' in block) return { tag: 'ul', className: 'space-y-1', children: block.list.map(itemNode) };
  if ('note' in block) {
    return { tag: 'div', className: 'p-4 rounded-xl bg-orange-50', children: [{ tag: 'p', children: [block.note] }] };
  }
  return { tag: 'a', href: block.link.href, className: 'text-[#FF5900]', children: [block.link.text] };
}

/** Same tree shape the Flutter CustomerLegalBody renders. */
export function renderFlutterNode(doc: LegalDocument): Node {
  return {
    tag: 'div',
    className: 'bg-white rounded-2xl p-5 space-y-6',
    children: [
      {
        tag: 'div',
        className: 'space-y-1.5',
        children: [
          { tag: 'h1', children: [doc.title] },
          { tag: 'p', children: [`آخر تحديث: ${doc.updated}`] },
          ...doc.intro.map((p): Node => ({ tag: 'p', children: [p] })),
        ],
      },
      {
        tag: 'div',
        className: 'space-y-5',
        children: doc.sections.map((section): Node => ({
          tag: 'section',
          className: 'space-y-1.5',
          children: [{ tag: 'h2', children: [section.title] }, ...section.blocks.map(blockNode)],
        })),
      },
    ],
  };
}

export function expectedOutputs(): Record<string, string> {
  const assetPath = path.join(root, FLUTTER_ASSET);
  const asset = JSON.parse(readFileSync(assetPath, 'utf8'));
  asset.source = 'src/legal/legalContent.ts (careers: src/storefront/pages/LegalPolicyPage.tsx)';
  asset.pages = {
    ...asset.pages,
    terms: renderFlutterNode(LEGAL_DOCUMENTS.terms),
    privacy: renderFlutterNode(LEGAL_DOCUMENTS.privacy),
  };
  return {
    'public/terms.html': renderHtml(LEGAL_DOCUMENTS.terms),
    'public/privacy.html': renderHtml(LEGAL_DOCUMENTS.privacy),
    [FLUTTER_ASSET]: `${JSON.stringify(asset, null, 2)}\n`,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const check = process.argv.includes('--check');
  const stale: string[] = [];
  for (const [file, content] of Object.entries(expectedOutputs())) {
    const full = path.join(root, file);
    const current = readFileSync(full, 'utf8');
    if (current === content) continue;
    if (check) stale.push(file);
    else {
      writeFileSync(full, content);
      console.log(`updated ${file}`);
    }
  }
  if (stale.length) {
    console.error(`Out of date, run npm run legal:generate: ${stale.join(', ')}`);
    process.exit(1);
  }
}
