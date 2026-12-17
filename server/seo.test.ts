import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildRobotsTxt,
  buildSitemapXml,
  injectSeoIntoHtml,
  resolveSeoMeta,
  type PublicStoreSeoRow,
} from './seo.ts';

const SAMPLE_STORES: PublicStoreSeoRow[] = [
  {
    id: 'a0000000-0000-0000-0000-000000000001',
    name: 'متجر سنجوب إكسبريس',
    name_en: 'Sangoub Express',
    category: 'supermarket',
    location_in_district: 'الحي السكني R3',
    precise_address: 'العاصمة الإدارية الجديدة - R3',
    logo_url: '/brand/sangoub-market-logo.jpg',
    rating: 4.9,
    rating_count: 120,
    updated_at: '2026-12-16T10:00:00.000Z',
    archived: false,
  },
  {
    id: '41acb372-8c5e-442e-b8a2-5583f5635e12',
    name: 'الواحاتي',
    category: 'breakfast',
    location_in_district: 'الحي الحكومي',
    updated_at: '2026-12-15T08:00:00.000Z',
    archived: false,
  },
  {
    id: 'archived-store-1',
    name: 'متجر مؤرشف',
    category: 'restaurant',
    archived: true,
    updated_at: '2026-12-10T08:00:00.000Z',
  },
  {
    id: '54a6c2f6-6c29-4177-ac65-32fadddea83d',
    name: 'سوبر ماركت سنجوب المكرر',
    category: 'supermarket',
    archived: false,
  },
];

test('buildRobotsTxt allows storefront and disallows operational/private routes', () => {
  const txt = buildRobotsTxt('https://sangoub.el7lm.com');
  assert.match(txt, /^User-agent: \*/m);
  assert.match(txt, /^Allow: \//m);
  assert.match(txt, /^Disallow: \/admin$/m);
  assert.match(txt, /^Disallow: \/merchant$/m);
  assert.match(txt, /^Disallow: \/courier$/m);
  assert.match(txt, /^Disallow: \/kitchen$/m);
  assert.match(txt, /^Disallow: \/api\/$/m);
  assert.match(txt, /^Sitemap: https:\/\/sangoub\.el7lm\.com\/sitemap\.xml$/m);
});

test('buildSitemapXml renders valid XML with area landing pages, offers, active store slugs, deduplication, and no archived stores', () => {
  const xml = buildSitemapXml(SAMPLE_STORES, 'https://sangoub.el7lm.com/', '2026-12-16T12:00:00.000Z');
  assert.ok(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>'));
  assert.ok(xml.includes('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'));
  assert.ok(xml.includes('<loc>https://sangoub.el7lm.com/</loc>'));
  assert.ok(xml.includes('<loc>https://sangoub.el7lm.com/stores</loc>'));
  assert.ok(xml.includes('<loc>https://sangoub.el7lm.com/offers</loc>'));
  assert.ok(xml.includes('<loc>https://sangoub.el7lm.com/delivery/new-capital</loc>'));
  assert.ok(xml.includes('<loc>https://sangoub.el7lm.com/delivery/government-district</loc>'));
  assert.ok(xml.includes('<loc>https://sangoub.el7lm.com/delivery/zahret-al-asema</loc>'));
  assert.ok(xml.includes('<loc>https://sangoub.el7lm.com/delivery/r3-r5</loc>'));
  assert.ok(xml.includes('<loc>https://sangoub.el7lm.com/delivery/badr-capital-gardens</loc>'));
  assert.ok(xml.includes('<loc>https://sangoub.el7lm.com/careers</loc>'));
  assert.ok(xml.includes('<loc>https://sangoub.el7lm.com/stores/sangoub-market</loc>'));
  assert.ok(xml.includes('<loc>https://sangoub.el7lm.com/stores/41acb372-8c5e-442e-b8a2-5583f5635e12</loc>'));
  assert.equal(xml.includes('archived-store-1'), false);

  const sangoubOccurrences = xml.match(/\/stores\/sangoub-market<\/loc>/g) || [];
  assert.equal(sangoubOccurrences.length, 1);
});

test('resolveSeoMeta produces Sangoub Capital brand metadata, FAQPage JSON-LD & Google Play app', () => {
  const meta = resolveSeoMeta('/', 'https://sangoub.el7lm.com', SAMPLE_STORES);
  assert.equal(meta.isNoIndex, false);
  assert.equal(meta.canonical, 'https://sangoub.el7lm.com/');
  assert.ok(meta.title.includes('سنجوب توصيل العاصمة'));
  const serialized = JSON.stringify(meta.jsonLd);
  assert.ok(serialized.includes('سنجوب توصيل العاصمة'));
  assert.ok(serialized.includes('الحي الحكومي'));
  assert.ok(serialized.includes('زهرة العاصمة'));
  assert.ok(serialized.includes('FAQPage'));
  assert.ok(serialized.includes('https://play.google.com/store/apps/details?id=com.el7lm.sangoub'));
});

test('resolveSeoMeta handles /delivery/* area landing pages and /offers with FAQPage JSON-LD', () => {
  const govMeta = resolveSeoMeta('/delivery/government-district', 'https://sangoub.el7lm.com', SAMPLE_STORES);
  assert.equal(govMeta.isNoIndex, false);
  assert.equal(govMeta.canonical, 'https://sangoub.el7lm.com/delivery/government-district');
  assert.ok(govMeta.title.includes('الحي الحكومي'));
  assert.ok(govMeta.title.includes('موظفي'));
  assert.ok(JSON.stringify(govMeta.jsonLd).includes('FAQPage'));

  const zahretMeta = resolveSeoMeta('/delivery/zahret-al-asema', 'https://sangoub.el7lm.com', SAMPLE_STORES);
  assert.equal(zahretMeta.isNoIndex, false);
  assert.equal(zahretMeta.canonical, 'https://sangoub.el7lm.com/delivery/zahret-al-asema');
  assert.ok(zahretMeta.title.includes('زهرة العاصمة'));
  assert.ok(JSON.stringify(zahretMeta.jsonLd).includes('FAQPage'));

  const offersMeta = resolveSeoMeta('/offers', 'https://sangoub.el7lm.com', SAMPLE_STORES);
  assert.equal(offersMeta.isNoIndex, false);
  assert.equal(offersMeta.canonical, 'https://sangoub.el7lm.com/offers');
  assert.ok(offersMeta.title.includes('عروض'));
});

test('resolveSeoMeta resolves store slug, careers, and marks admin/merchant routes noindex', () => {
  const storeMeta = resolveSeoMeta('/stores/sangoub-market', 'https://sangoub.el7lm.com', SAMPLE_STORES);
  assert.equal(storeMeta.isNoIndex, false);
  assert.equal(storeMeta.canonical, 'https://sangoub.el7lm.com/stores/sangoub-market');
  assert.ok(storeMeta.title.includes('متجر سنجوب إكسبريس'));
  assert.ok(JSON.stringify(storeMeta.jsonLd).includes('AggregateRating'));

  const careersMeta = resolveSeoMeta('/careers', 'https://sangoub.el7lm.com', SAMPLE_STORES);
  assert.equal(careersMeta.canonical, 'https://sangoub.el7lm.com/careers');
  assert.ok(careersMeta.title.includes('وظائف'));

  const adminMeta = resolveSeoMeta('/admin/orders', 'https://sangoub.el7lm.com', SAMPLE_STORES);
  assert.equal(adminMeta.isNoIndex, true);
  assert.equal(adminMeta.robots, 'noindex, nofollow');
  assert.equal(adminMeta.jsonLd, null);

  const callMeta = resolveSeoMeta('/call', 'https://sangoub.el7lm.com', SAMPLE_STORES);
  assert.equal(callMeta.isNoIndex, true);
  assert.equal(callMeta.robots, 'noindex, nofollow');

  const financeMeta = resolveSeoMeta('/finance', 'https://sangoub.el7lm.com', SAMPLE_STORES);
  assert.equal(financeMeta.isNoIndex, true);
  assert.equal(financeMeta.robots, 'noindex, nofollow');
});

test('injectSeoIntoHtml updates tags cleanly and escapes </script> in JSON-LD', () => {
  const baseHtml = `<!doctype html>
<html>
  <head>
    <title>Old</title>
    <meta name="description" content="Old desc" />
    <meta name="robots" content="index, follow" />
    <link rel="canonical" href="https://sangoub.el7lm.com/" />
    <meta property="og:title" content="Old" />
    <meta property="og:description" content="Old" />
    <meta property="og:url" content="https://sangoub.el7lm.com/" />
    <script id="sangoub-seo-jsonld" type="application/ld+json">{}</script>
  </head>
  <body></body>
</html>`;

  const storeWithScript: PublicStoreSeoRow = {
    id: 'x1',
    name: 'متجر $100 </script> اختبار',
    category: 'supermarket',
    archived: false,
  };
  const meta = resolveSeoMeta('/stores/x1', 'https://sangoub.el7lm.com', [storeWithScript]);
  const injected = injectSeoIntoHtml(baseHtml, meta);

  assert.ok(injected.includes('$100'));
  assert.equal(injected.includes('</script> اختبار'), false);
  assert.ok(injected.includes('\\u003c/script>'));
  assert.ok(injected.includes('href="https://sangoub.el7lm.com/stores/x1"'));

  const adminMeta = resolveSeoMeta('/admin', 'https://sangoub.el7lm.com', []);
  const adminHtml = injectSeoIntoHtml(baseHtml, adminMeta);
  assert.ok(adminHtml.includes('<meta name="robots" content="noindex, nofollow" />'));
  assert.equal(adminHtml.includes('id="sangoub-seo-jsonld"'), false);
});
