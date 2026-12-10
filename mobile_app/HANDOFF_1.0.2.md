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

## مراجعة ما قبل الرفع (10 ديسمبر، 13:05–13:30)

- **GitHub:** `origin/main` و`claude/mobile-parity` لا يختلفان إلا في `eba4ada` (توقيع من بيئة Windows، ملف Gradle فقط). الـcommits الأحدث `84db53e` و`d5e9545` تخص `admin-users` في الويب والخادم ولا تمس كود التطبيق، فلا حاجة لإعادة بناء الحزمة.
- **نشر تعديل `volt-pay`:** المسار `/api/operations` يخدمه Worker مستقل هو `sangoub-mobile-checkout`. آخر نشر له 2026-12-10T11:02Z من هذا الجهاز، بعد `07de59c` (10:14Z) الذي يحتوي التعديل، فالتعديل منشور على الإنتاج على الأرجح. الـWorker الرئيسي `sangoub` منشور 11:04Z من `d5e9545` (مؤكد من `build-info.json`). لا توجد بيئة اختبار منفصلة: `workers_dev` و`preview_urls` معطلان في `wrangler.mobile-checkout.jsonc`، وGeidea مضبوط على حساب الإنتاج.
- **اختبارات الخادم:** `server/voltDelivery.test.ts` (دورة فولت على قاعدة البيانات: حجز المندوب، العرض، القبول، اشتراط الدفع قبل التسليم) و`tests/geidea-payment-worker.test.ts` (رابط العودة `sangoubOrderId` وتجديد جلسة Geidea): 5 من 5 ناجحة.
- **لم يُختبر:** دورة فولت كاملة عبر التطبيق مع دفع Geidea. تحتاج حساب عميل موثّقًا، ومندوبًا معتمدًا متصلًا قرب نقطة الاستلام ليرسل السعر، وبطاقة اختبار على بيئة Geidea تجريبية. البيئة المتاحة هي الإنتاج فقط، والدفع فيها حقيقي.
- **Play Console:** لم يتم الوصول إليه من هذه الجلسة، فلم يُتحقق من أن رقم البناء 3 غير مستخدم في أي مسار.
- **سلوك العودة بعد الدفع:** رابط `com.el7lm.sangoub://payment/return?orderId=` يفتح شاشة تتبع الطلب لطلب فولت (لأن الدفع يُنشئ طلبًا في `orders`). عند الرجوع إلى شاشة فولت تتحدّث حالتها فور استئناف التطبيق.
