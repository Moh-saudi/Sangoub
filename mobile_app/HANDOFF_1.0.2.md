# تسليم إصدار Flutter للعميل 1.0.2+3

الفرع: `claude/mobile-parity`. أول commit عليه `db5371e` يحفظ عمل Flutter المحلي كما بُني لنسخة الاختبار المغلق 1.0.1+2، والـcommit التالي يضيف تغييرات هذا الإصدار.

## سبب تعليق نسخة Play عند الشعار على MuMu

لم يكن في الكود. كان على المحاكي تطبيقان قديمان مثبّتان يدويًا: `eg.gov.capital.capital_talabat_app` يحمل اسم «سنجوب» وأيقونته، و`com.el7lm.sangoub` 1.0.0 (نسخة Capacitor بلا شاشة تشغيل) موقّعة بمفتاح مختلف، فمنعت Google Play من تثبيت نسخة Flutter. حُذف الاثنان وثُبّتت نسخة الاختبار المغلق من المتجر. من ثبّت إحدى النسختين القديمتين يدويًا يحتاج حذفها أولًا.

## ما تغيّر

| المجال | الملفات |
|---|---|
| مندوب سنجوب (فولت) | `lib/models/volt_request.dart`، `lib/core/services/volt_service.dart`، `lib/core/services/volt_draft_store.dart`، `lib/screens/volt/volt_courier_screen.dart`، `lib/widgets/volt_entry_card.dart`، `assets/images/volt_scooter.webp`، مدخل في `lib/screens/client/storefront_home_tab.dart` |
| دقة GPS | `lib/core/services/accurate_location.dart`، `lib/widgets/map_address_picker.dart` (لم يعد يستخدم آخر موقع مخزّن، ويضيف `heading` و`compact` لاستخدام فولت) |
| بدء التشغيل | `lib/main.dart`: حدود زمنية للخطوط وFirebase والإشعارات |
| التحليل | `analysis_options.yaml`: استثناء `build/**` (كانت نسخة احتياطية داخل build تسبب 120 خطأ) |
| الإصدار | `pubspec.yaml`: `1.0.2+3` |
| الخادم | `server/voltDelivery.ts`: `volt-pay` يمرر `returnToApp` إلى `ensureOrderPayment` |
| اختبارات | `test/volt_request_test.dart`، `test/volt_draft_store_test.dart`، `test/accurate_location_test.dart` |

## عقود الخادم المستخدمة

- `POST /api/operations` بالإجراءات `volt-customer`، `volt-request`، `volt-retry`، `volt-accept`، `volt-cancel`، `volt-pay`، `volt-nearby-preview` (من `server/voltDelivery.ts`، بدون تغيير في الشكل).
- `POST /api/osm/route` لمسار الرحلة.
- Supabase: `delivery_service_coverage` (التغطية)، `courier_locations` (موقع المندوب)، Realtime على `volt_delivery_updates` بفلتر `recipient_id`.
- تغيير واحد في الخادم: `volt-pay` يقبل `returnToApp: true`. يحتاج نشر الـWorker. قبل النشر يعمل الدفع لكن صفحة Geidea تعود للويب ويغلقها العميل يدويًا.

## نتائج التحقق

- قبل تغييرات هذا الإصدار: `flutter test` نجح (211 اختبارًا، ومنها اختبارات فولت للبيانات). `flutter analyze` أظهر 120 خطأ كلها في `build/order_tracking_screen.before_compact.dart` وعولجت بالاستثناء.
- بعد تغييرات الشاشة: نتائج analyze وtest والبناء في `build/diag/release-log.txt` على جهاز البناء.

## غير متحقق بعد

1. تجربة فولت كاملة مع مندوب حقيقي على بيئة اختبار: طلب، عرض سعر، قبول، دفع Geidea تجريبي، تتبع، تسليم، وظهورها في لوحات الإدارة والمندوب.
2. سياسة RLS على `courier_locations` لطلبات فولت (إن لم تسمح، لا يظهر موقع المندوب الحي وتبقى الحالة تعمل).
3. الويب يخفي فولت داخل تطبيق Capacitor عمدًا (`voltOnWeb`). القرار في Flutter: إظهاره. راجعه قبل النشر.
4. قائمة مشتريات فولت (قراءة القائمة بالذكاء الاصطناعي) لم تُنقل بعد.
5. أعلى versionCode في Play Console لم يُفحص من الكونسول؛ المختار 3 بافتراض أن 2 هو الأعلى.
6. iOS: لم يُبنَ. يحتاج macOS وXcode وفريق توقيع. التغييرات Dart فقط ولا تضيف أذونات جديدة (الموقع مستخدم من قبل).

## إضافة: الطلب المجمّع وشاشة فولت (بعد 1.0.2+3)

- المدخل في الرئيسية يفتح الآن شاشة «سنجوب فولت» (`lib/screens/volt/volt_hub_screen.dart`)، وفيها اختياران كما في الويب: «طلب مجمّع» و«اطلب مندوب سنجوب»، ثم زر واتساب للدعم.
- «طلب مجمّع» (`lib/screens/volt/volt_shopping_screen.dart`): يكتب العميل قائمته أو يصوّرها أو يسجّلها بصوته، ثم يختار منتجًا لكل سطر من الكتالوج الحي ويضيف المختار إلى السلة. المطابقة في `lib/core/services/shopping_list_matcher.dart` بنفس قواعد `VoltShoppingList.tsx` (التهجئات البديلة، كلمات الحشو، الترتيب). المسودة محفوظة لكل حساب في `VoltShoppingDraftStore`.
- الخادم بدون تغيير: `POST /api/gemini/read-list` (صورة JPEG مضغوطة) و`POST /api/gemini/list-voice` (تسجيل AAC بصيغة `audio/mp4`، بحد أقصى 90 ثانية).
- تبعية جديدة: `record` 7.2.0. أُضيف إذن `RECORD_AUDIO` في Android و`NSMicrophoneUsageDescription` في iOS، وعُدّل نص الكاميرا والصور ليشمل قائمة المشتريات.
- `CartProvider.sameStore` أصبح عامًا ويستخدمه `cart_store_switch.dart` بدل نسخة مكررة.
- اختبارات: `test/shopping_list_matcher_test.dart` و`test/volt_shopping_screen_test.dart`. كل الاختبارات (227) ناجحة، و`flutter analyze` بلا أخطاء أو تحذيرات.

غير متحقق: التسجيل الصوتي وقراءة الصورة على جهاز حقيقي مع الخادم المنشور، وقبول Gemini لصيغة `audio/mp4` من Android وiOS.
