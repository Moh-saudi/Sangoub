import { getStoreSlug, resolveStoreSlug } from '../src/utils/storeAssets.ts';

export const DEFAULT_SITE_ORIGIN = 'https://sangoub.el7lm.com';
export const GOOGLE_PLAY_URL = 'https://play.google.com/store/apps/details?id=com.el7lm.sangoub';

export const SERVICE_AREAS = [
  'العاصمة الإدارية الجديدة',
  'الحي الحكومي',
  'الحي السكني R3',
  'الحي السكني R5',
  'زهرة العاصمة',
  'مدينة بدر',
  'حدائق العاصمة',
  'كمبوند نور',
  'كمبوند مدينة مصر',
] as const;

export const DEFAULT_KEYWORDS =
  'سنجوب, توصيل العاصمة الإدارية الجديدة, طلبات العاصمة الإدارية, سوبرماركت العاصمة الإدارية, صيدلية العاصمة الإدارية, توصيل الحي الحكومي, توصيل R3, توصيل R5, زهرة العاصمة, مدينة بدر, حدائق العاصمة, كمبوند نور, Sangoub';

export interface PublicStoreSeoRow {
  id: string;
  name: string;
  name_en?: string | null;
  category?: string | null;
  location_in_district?: string | null;
  precise_address?: string | null;
  logo?: string | null;
  logo_url?: string | null;
  banner?: string | null;
  banner_url?: string | null;
  rating?: number | null;
  rating_count?: number | null;
  updated_at?: string | null;
  created_at?: string | null;
  archived?: boolean | null;
}

export interface SeoMeta {
  title: string;
  description: string;
  keywords: string;
  canonical: string;
  robots: string;
  isNoIndex: boolean;
  ogTitle: string;
  ogDescription: string;
  ogType: string;
  ogImage: string;
  jsonLd: Record<string, unknown> | null;
}

const CATEGORY_LABELS_AR: Record<string, string> = {
  supermarket: 'سوبرماركت ومستلزمات يومية',
  grocery: 'بقالة ومنتجات طازجة',
  pharmacy: 'صيدلية وأدوية ومنتجات عناية',
  restaurant: 'مطاعم ومأكولات',
  breakfast: 'إفطار ومأكولات شعبية',
  cafe: 'كافيهات ومشروبات',
  bakery: 'مخابز وحلويات',
  electronics: 'إلكترونيات وإكسسوارات',
};

const PRIVATE_PREFIXES = [
  '/admin',
  '/merchant',
  '/courier',
  '/kitchen',
  '/checkout',
  '/cart',
  '/account',
  '/profile',
  '/settings',
  '/addresses',
  '/orders',
  '/my-orders',
  '/track',
  '/login',
  '/register',
];

export function normalizeSiteOrigin(appUrl?: string): string {
  const raw = (appUrl || '').trim();
  if (!raw) return DEFAULT_SITE_ORIGIN;
  return raw.replace(/\/+$/, '');
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeHtmlText(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function toIsoDate(dateInput?: string | null, fallbackIso?: string): string {
  const fallback = (fallbackIso || new Date().toISOString()).slice(0, 10);
  if (!dateInput) return fallback;
  const parsed = Date.parse(dateInput);
  if (Number.isNaN(parsed)) return fallback;
  return new Date(parsed).toISOString().slice(0, 10);
}

function toAbsoluteUrl(urlOrPath: string | null | undefined, origin: string): string {
  const fallback = `${origin}/brand/sangoub-mark-white-256.png`;
  const raw = (urlOrPath || '').trim();
  if (!raw || raw.startsWith('data:')) return fallback;
  if (raw.startsWith('http://') || raw.startsWith('https://')) return raw;
  return `${origin}${raw.startsWith('/') ? raw : `/${raw}`}`;
}

export function buildRobotsTxt(origin: string = DEFAULT_SITE_ORIGIN): string {
  const cleanOrigin = normalizeSiteOrigin(origin);
  return [
    'User-agent: *',
    'Allow: /',
    '',
    'Disallow: /admin',
    'Disallow: /admin/',
    'Disallow: /merchant',
    'Disallow: /merchant/',
    'Disallow: /courier',
    'Disallow: /courier/',
    'Disallow: /kitchen',
    'Disallow: /kitchen/',
    'Disallow: /api/',
    'Disallow: /checkout/',
    'Disallow: /cart',
    'Disallow: /account',
    'Disallow: /profile',
    'Disallow: /settings',
    'Disallow: /addresses',
    'Disallow: /orders',
    'Disallow: /my-orders',
    'Disallow: /track',
    'Disallow: /login',
    'Disallow: /register',
    '',
    `Sitemap: ${cleanOrigin}/sitemap.xml`,
    '',
  ].join('\n');
}

export async function fetchActiveStoresForSeo(env: {
  SUPABASE_URL?: string;
  SUPABASE_PUBLISHABLE_KEY?: string;
}): Promise<PublicStoreSeoRow[]> {
  const supabaseUrl = (env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const publishableKey = (env.SUPABASE_PUBLISHABLE_KEY || '').trim();
  if (!supabaseUrl || !publishableKey) return [];

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    const endpoint =
      `${supabaseUrl}/rest/v1/stores` +
      '?select=id,name,name_en,category,location_in_district,precise_address,logo,logo_url,banner,banner_url,rating,rating_count,updated_at,created_at,archived' +
      '&archived=eq.false' +
      '&order=rating.desc.nullslast,created_at.desc' +
      '&limit=200';
    const response = await fetch(endpoint, {
      headers: {
        apikey: publishableKey,
        Authorization: `Bearer ${publishableKey}`,
        Accept: 'application/json',
      },
      signal: controller.signal,
    });
    if (!response.ok) return [];
    const data = await response.json();
    return Array.isArray(data) ? (data as PublicStoreSeoRow[]) : [];
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

export function buildSitemapXml(
  stores: PublicStoreSeoRow[],
  origin: string = DEFAULT_SITE_ORIGIN,
  nowIso: string = new Date().toISOString()
): string {
  const cleanOrigin = normalizeSiteOrigin(origin);
  const today = nowIso.slice(0, 10);

  const staticEntries: Array<{
    loc: string;
    lastmod: string;
    changefreq: string;
    priority: string;
  }> = [
    { loc: `${cleanOrigin}/`, lastmod: today, changefreq: 'daily', priority: '1.0' },
    { loc: `${cleanOrigin}/stores`, lastmod: today, changefreq: 'daily', priority: '0.9' },
    { loc: `${cleanOrigin}/careers`, lastmod: today, changefreq: 'weekly', priority: '0.8' },
    { loc: `${cleanOrigin}/privacy`, lastmod: today, changefreq: 'monthly', priority: '0.3' },
    { loc: `${cleanOrigin}/terms`, lastmod: today, changefreq: 'monthly', priority: '0.3' },
  ];

  const seen = new Set<string>(staticEntries.map((entry) => entry.loc));
  const allEntries = [...staticEntries];

  for (const store of stores) {
    if (!store || store.archived || !store.id || !store.name) continue;
    const slug = getStoreSlug({ id: store.id, name: store.name });
    if (!slug) continue;
    const loc = `${cleanOrigin}/stores/${encodeURIComponent(slug)}`;
    if (seen.has(loc)) continue;
    seen.add(loc);
    allEntries.push({
      loc,
      lastmod: toIsoDate(store.updated_at || store.created_at, nowIso),
      changefreq: 'daily',
      priority: '0.8',
    });
  }

  const urlsXml = allEntries
    .map(
      (entry) =>
        `  <url>\n` +
        `    <loc>${escapeXml(entry.loc)}</loc>\n` +
        `    <lastmod>${escapeXml(entry.lastmod)}</lastmod>\n` +
        `    <changefreq>${escapeXml(entry.changefreq)}</changefreq>\n` +
        `    <priority>${escapeXml(entry.priority)}</priority>\n` +
        `  </url>`
    )
    .join('\n');

  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    `${urlsXml}\n` +
    `</urlset>\n`
  );
}

function buildHomeJsonLd(origin: string): Record<string, unknown> {
  const logoUrl = `${origin}/brand/sangoub-mark-white-256.png`;
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization',
        '@id': `${origin}/#organization`,
        name: 'سنجوب | Sangoub',
        alternateName: 'Sangoub',
        url: `${origin}/`,
        logo: logoUrl,
        sameAs: [GOOGLE_PLAY_URL],
      },
      {
        '@type': 'WebSite',
        '@id': `${origin}/#website`,
        url: `${origin}/`,
        name: 'سنجوب | Sangoub',
        inLanguage: 'ar-EG',
        publisher: { '@id': `${origin}/#organization` },
        potentialAction: {
          '@type': 'SearchAction',
          target: `${origin}/stores?q={search_term_string}`,
          'query-input': 'required name=search_term_string',
        },
      },
      {
        '@type': 'LocalBusiness',
        '@id': `${origin}/#localbusiness`,
        name: 'سنجوب للتوصيل الذكي - العاصمة الإدارية الجديدة',
        url: `${origin}/`,
        image: logoUrl,
        priceRange: '$$',
        address: {
          '@type': 'PostalAddress',
          addressLocality: 'العاصمة الإدارية الجديدة',
          addressRegion: 'القاهرة',
          addressCountry: 'EG',
        },
        geo: {
          '@type': 'GeoCoordinates',
          latitude: 30.0074,
          longitude: 31.7377,
        },
        areaServed: SERVICE_AREAS.map((name) => ({
          '@type': 'Place',
          name,
        })),
      },
      {
        '@type': 'MobileApplication',
        name: 'سنجوب | Sangoub',
        operatingSystem: 'ANDROID',
        applicationCategory: 'ShoppingApplication',
        installUrl: GOOGLE_PLAY_URL,
        offers: {
          '@type': 'Offer',
          price: '0',
          priceCurrency: 'EGP',
        },
      },
    ],
  };
}

function findMatchingStore(
  storeParam: string,
  stores: PublicStoreSeoRow[]
): PublicStoreSeoRow | undefined {
  if (!storeParam || stores.length === 0) return undefined;
  let decoded = storeParam;
  try {
    decoded = decodeURIComponent(storeParam);
  } catch {
    decoded = storeParam;
  }
  const canonicalId = resolveStoreSlug(decoded);
  return stores.find(
    (s) =>
      !s.archived &&
      (s.id === canonicalId ||
        s.id === decoded ||
        getStoreSlug({ id: s.id, name: s.name }) === decoded ||
        s.name === decoded ||
        (decoded.includes('sangoub') &&
          (s.id === 'a0000000-0000-0000-0000-000000000001' || s.name.includes('سنجوب'))))
  );
}

export function resolveSeoMeta(
  pathname: string,
  origin: string = DEFAULT_SITE_ORIGIN,
  stores: PublicStoreSeoRow[] = []
): SeoMeta {
  const cleanOrigin = normalizeSiteOrigin(origin);
  const cleanPath = pathname === '/' ? '/' : pathname.replace(/\/+$/, '') || '/';
  const defaultImage = `${cleanOrigin}/brand/sangoub-mark-white-256.png`;

  const isPrivate = PRIVATE_PREFIXES.some(
    (prefix) => cleanPath === prefix || cleanPath.startsWith(`${prefix}/`)
  );
  if (isPrivate) {
    return {
      title: 'سنجوب | بوابة التشغيل',
      description: 'لوحة التشغيل الداخلية لمنصة سنجوب.',
      keywords: DEFAULT_KEYWORDS,
      canonical: `${cleanOrigin}${cleanPath}`,
      robots: 'noindex, nofollow',
      isNoIndex: true,
      ogTitle: 'سنجوب | بوابة التشغيل',
      ogDescription: 'لوحة التشغيل الداخلية لمنصة سنجوب.',
      ogType: 'website',
      ogImage: defaultImage,
      jsonLd: null,
    };
  }

  if (cleanPath === '/careers') {
    const title = 'وظائف سنجوب في العاصمة الإدارية الجديدة وبدر | التوظيف';
    const description =
      'انضم إلى فريق سنجوب: مطلوب مناديب توصيل، محاسبين، مبيعات، علاقات تجار، مشرفي مناطق، وتحضير منتجات في العاصمة الإدارية الجديدة، زهرة العاصمة، بدر، وحدائق العاصمة.';
    return {
      title,
      description,
      keywords:
        'وظائف سنجوب, وظائف توصيل العاصمة الإدارية, وظائف مدينة بدر, وظائف حدائق العاصمة, مندوب توصيل العاصمة الإدارية',
      canonical: `${cleanOrigin}/careers`,
      robots: 'index, follow, max-image-preview:large, max-snippet:-1',
      isNoIndex: false,
      ogTitle: title,
      ogDescription: description,
      ogType: 'website',
      ogImage: defaultImage,
      jsonLd: {
        '@context': 'https://schema.org',
        '@graph': [
          {
            '@type': 'WebPage',
            name: title,
            description,
            url: `${cleanOrigin}/careers`,
            inLanguage: 'ar-EG',
          },
          {
            '@type': 'BreadcrumbList',
            itemListElement: [
              { '@type': 'ListItem', position: 1, name: 'سنجوب', item: `${cleanOrigin}/` },
              { '@type': 'ListItem', position: 2, name: 'الوظائف', item: `${cleanOrigin}/careers` },
            ],
          },
        ],
      },
    };
  }

  if (cleanPath === '/privacy' || cleanPath === '/policies/privacy' || cleanPath === '/privacy.html') {
    const title = 'سياسة الخصوصية | سنجوب - Sangoub';
    const description = 'سياسة الخصوصية وحماية بيانات العملاء والشركاء في منصة سنجوب للتوصيل الذكي.';
    return {
      title,
      description,
      keywords: DEFAULT_KEYWORDS,
      canonical: `${cleanOrigin}/privacy`,
      robots: 'index, follow',
      isNoIndex: false,
      ogTitle: title,
      ogDescription: description,
      ogType: 'website',
      ogImage: defaultImage,
      jsonLd: null,
    };
  }

  if (cleanPath === '/terms' || cleanPath === '/policies/terms' || cleanPath === '/terms.html') {
    const title = 'الشروط والأحكام | سنجوب - Sangoub';
    const description = 'الشروط والأحكام المنظمة لاستخدام منصة وتطبيق سنجوب للتوصيل الذكي.';
    return {
      title,
      description,
      keywords: DEFAULT_KEYWORDS,
      canonical: `${cleanOrigin}/terms`,
      robots: 'index, follow',
      isNoIndex: false,
      ogTitle: title,
      ogDescription: description,
      ogType: 'website',
      ogImage: defaultImage,
      jsonLd: null,
    };
  }

  if (cleanPath.startsWith('/stores/')) {
    const slugParam = cleanPath.slice('/stores/'.length);
    const store = findMatchingStore(slugParam, stores);
    if (store) {
      const slug = getStoreSlug({ id: store.id, name: store.name });
      const canonical = `${cleanOrigin}/stores/${encodeURIComponent(slug)}`;
      const categoryLabel =
        CATEGORY_LABELS_AR[(store.category || '').toLowerCase()] || 'متجر ومستلزمات';
      const areaLabel =
        store.location_in_district?.trim() ||
        store.precise_address?.trim() ||
        'العاصمة الإدارية الجديدة';
      const title = `${store.name} - توصيل سريع في ${areaLabel} | سنجوب`;
      const description = `اطلب أونلاين من ${store.name} (${categoryLabel}) مع توصيل سريع إلى باب منزلك في ${areaLabel} والحي الحكومي وR3 وR5 وزهرة العاصمة وبدر عبر سنجوب.`;
      const ogImage = toAbsoluteUrl(
        store.banner_url || store.banner || store.logo_url || store.logo,
        cleanOrigin
      );

      const storeEntity: Record<string, unknown> = {
        '@type': 'LocalBusiness',
        name: store.name,
        url: canonical,
        image: ogImage,
        address: {
          '@type': 'PostalAddress',
          streetAddress: store.precise_address || areaLabel,
          addressLocality: 'العاصمة الإدارية الجديدة',
          addressRegion: 'القاهرة',
          addressCountry: 'EG',
        },
        areaServed: SERVICE_AREAS.map((name) => ({ '@type': 'Place', name })),
      };
      if (store.rating && store.rating > 0 && store.rating_count && store.rating_count > 0) {
        storeEntity.aggregateRating = {
          '@type': 'AggregateRating',
          ratingValue: Number(store.rating),
          reviewCount: Number(store.rating_count),
        };
      }

      return {
        title,
        description,
        keywords: `${store.name}, ${store.name_en || ''}, ${DEFAULT_KEYWORDS}`.replace(/,\s*,/g, ','),
        canonical,
        robots: 'index, follow, max-image-preview:large, max-snippet:-1',
        isNoIndex: false,
        ogTitle: title,
        ogDescription: description,
        ogType: 'website',
        ogImage,
        jsonLd: {
          '@context': 'https://schema.org',
          '@graph': [
            storeEntity,
            {
              '@type': 'BreadcrumbList',
              itemListElement: [
                { '@type': 'ListItem', position: 1, name: 'سنجوب', item: `${cleanOrigin}/` },
                { '@type': 'ListItem', position: 2, name: 'المتاجر', item: `${cleanOrigin}/stores` },
                { '@type': 'ListItem', position: 3, name: store.name, item: canonical },
              ],
            },
          ],
        },
      };
    }
  }

  if (cleanPath === '/stores' || cleanPath.startsWith('/stores/')) {
    const activeStores = stores.filter((s) => !s.archived && s.id && s.name);
    const title = 'متاجر ومطاعم وصيدليات العاصمة الإدارية الجديدة | سنجوب - Sangoub';
    const description =
      'تصفح جميع السوبرماركت والمطاعم والصيدليات المتاحة للتوصيل الفوري عبر سنجوب في العاصمة الإدارية الجديدة، الحي الحكومي، R3، R5، زهرة العاصمة، مدينة بدر، وحدائق العاصمة.';
    const canonical = `${cleanOrigin}/stores`;

    return {
      title,
      description,
      keywords: DEFAULT_KEYWORDS,
      canonical,
      robots: 'index, follow, max-image-preview:large, max-snippet:-1',
      isNoIndex: false,
      ogTitle: title,
      ogDescription: description,
      ogType: 'website',
      ogImage: defaultImage,
      jsonLd: {
        '@context': 'https://schema.org',
        '@graph': [
          {
            '@type': 'CollectionPage',
            name: title,
            description,
            url: canonical,
            inLanguage: 'ar-EG',
            mainEntity: {
              '@type': 'ItemList',
              itemListElement: activeStores.slice(0, 50).map((store, index) => ({
                '@type': 'ListItem',
                position: index + 1,
                name: store.name,
                url: `${cleanOrigin}/stores/${encodeURIComponent(getStoreSlug({ id: store.id, name: store.name }))}`,
              })),
            },
          },
          {
            '@type': 'BreadcrumbList',
            itemListElement: [
              { '@type': 'ListItem', position: 1, name: 'سنجوب', item: `${cleanOrigin}/` },
              { '@type': 'ListItem', position: 2, name: 'المتاجر', item: canonical },
            ],
          },
        ],
      },
    };
  }

  const homeTitle = 'سنجوب | توصيل طلبات وسوبرماركت ومطاعم العاصمة الإدارية الجديدة - Sangoub';
  const homeDescription =
    'سنجوب للتوصيل الذكي في العاصمة الإدارية الجديدة: اطلب من السوبرماركت والمطاعم والصيدليات مع توصيل سريع إلى الحي الحكومي، R3، R5، زهرة العاصمة، مدينة بدر، حدائق العاصمة، وكمبوند نور.';

  return {
    title: homeTitle,
    description: homeDescription,
    keywords: DEFAULT_KEYWORDS,
    canonical: `${cleanOrigin}/`,
    robots: 'index, follow, max-image-preview:large, max-snippet:-1',
    isNoIndex: false,
    ogTitle: homeTitle,
    ogDescription: homeDescription,
    ogType: 'website',
    ogImage: defaultImage,
    jsonLd: buildHomeJsonLd(cleanOrigin),
  };
}

function upsertMetaTag(
  html: string,
  pattern: RegExp,
  tag: string
): string {
  if (pattern.test(html)) {
    return html.replace(pattern, () => tag);
  }
  return html.replace(/<\/head>/i, () => `    ${tag}\n  </head>`);
}

export function injectSeoIntoHtml(html: string, meta: SeoMeta): string {
  let out = html;

  out = out.replace(/<title>[^<]*<\/title>/i, () => `<title>${escapeHtmlText(meta.title)}</title>`);
  out = upsertMetaTag(
    out,
    /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="description" content="${escapeHtmlAttr(meta.description)}" />`
  );
  out = upsertMetaTag(
    out,
    /<meta\s+name="keywords"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="keywords" content="${escapeHtmlAttr(meta.keywords)}" />`
  );
  out = upsertMetaTag(
    out,
    /<meta\s+name="robots"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="robots" content="${escapeHtmlAttr(meta.robots)}" />`
  );
  out = upsertMetaTag(
    out,
    /<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/i,
    `<link rel="canonical" href="${escapeHtmlAttr(meta.canonical)}" />`
  );
  out = upsertMetaTag(
    out,
    /<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:title" content="${escapeHtmlAttr(meta.ogTitle)}" />`
  );
  out = upsertMetaTag(
    out,
    /<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:description" content="${escapeHtmlAttr(meta.ogDescription)}" />`
  );
  out = upsertMetaTag(
    out,
    /<meta\s+property="og:url"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:url" content="${escapeHtmlAttr(meta.canonical)}" />`
  );
  out = upsertMetaTag(
    out,
    /<meta\s+property="og:type"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:type" content="${escapeHtmlAttr(meta.ogType)}" />`
  );
  out = upsertMetaTag(
    out,
    /<meta\s+property="og:image"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:image" content="${escapeHtmlAttr(meta.ogImage)}" />`
  );
  out = upsertMetaTag(
    out,
    /<meta\s+property="og:image:secure_url"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:image:secure_url" content="${escapeHtmlAttr(meta.ogImage)}" />`
  );
  out = upsertMetaTag(
    out,
    /<meta\s+name="twitter:title"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:title" content="${escapeHtmlAttr(meta.ogTitle)}" />`
  );
  out = upsertMetaTag(
    out,
    /<meta\s+name="twitter:description"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:description" content="${escapeHtmlAttr(meta.ogDescription)}" />`
  );
  out = upsertMetaTag(
    out,
    /<meta\s+name="twitter:image"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:image" content="${escapeHtmlAttr(meta.ogImage)}" />`
  );

  const jsonLdPattern = /<script\s+id="sangoub-seo-jsonld"\s+type="application\/ld\+json">[\s\S]*?<\/script>/i;
  if (meta.jsonLd) {
    const serialized = JSON.stringify(meta.jsonLd).replace(/</g, '\\u003c');
    const scriptTag = `<script id="sangoub-seo-jsonld" type="application/ld+json">${serialized}</script>`;
    if (jsonLdPattern.test(out)) {
      out = out.replace(jsonLdPattern, () => scriptTag);
    } else {
      out = out.replace(/<\/head>/i, () => `    ${scriptTag}\n  </head>`);
    }
  } else if (jsonLdPattern.test(out)) {
    out = out.replace(jsonLdPattern, () => '');
  }

  return out;
}
