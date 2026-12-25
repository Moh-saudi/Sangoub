# نشر سنجوب على App Store

النصوص هنا جاهزة للنسخ في App Store Connect. لا تكتب كلمات مرور في هذا الملف، فالمستودع عام.

## صفحة التطبيق

| الخانة | النص | الحد |
|---|---|---|
| الاسم | سنجوب - توصيل طلبات | 30 حرفًا |
| العنوان الفرعي | مطاعم وماركت وصيدليات لحد بابك | 30 حرفًا |
| الفئة الأساسية | Food & Drink | |
| الفئة الثانية | Shopping | |
| رابط سياسة الخصوصية | https://sangoub.el7lm.com/privacy | |
| رابط الدعم | https://sangoub.el7lm.com | |
| الحقوق | 2026 شركة ميسك وفي لاب للتكنولوجيا | |

**الكلمات المفتاحية** (100 حرف):

```
توصيل,دليفري,طلبات,مطاعم,ماركت,بقالة,صيدلية,فطار,غدا,اكل,عروض,مندوب
```

**الوصف:**

```
اطلب من المطاعم والماركت والصيدليات القريبة منك، وتابع طلبك حتى يصل.

- تصفح المتاجر والعروض من غير تسجيل دخول.
- اكتب قائمة مشترياتك، أو سجّلها بصوتك، أو صوّرها، وراجعها قبل إضافتها إلى السلة.
- ادفع نقدًا عند الاستلام أو بالبطاقة.
- تابع حالة الطلب وموقع المندوب على الخريطة.
- احفظ عناوينك واطلب مرة أخرى بسهولة.

التوصيل متاح في العاصمة الإدارية الجديدة والحي الحكومي ومناطق الخدمة في القاهرة.
```

## خصوصية التطبيق (App Privacy)

لكل نوع: الغرض «App Functionality»، ومرتبط بهوية المستخدم، ولا يُستخدم للتتبع.

| النوع في Apple | ما نجمعه |
|---|---|
| Name، Email Address، Phone Number | بيانات الحساب |
| Physical Address | عناوين التوصيل |
| Precise Location | عنوان العميل عند اختياره، وموقع المندوب أثناء إتاحته |
| Payment Info | حالة الدفع وإيصال التحويل |
| Purchase History | الطلبات |
| Photos or Videos | صورة الحساب والقائمة والإيصال |
| Audio Data | تسجيل قائمة المشتريات |
| Other User Content | التقييمات والملاحظات |
| User ID، Device ID | الحساب ورمز الإشعارات |

هذه القائمة مطابقة لملف `mobile_app/ios/Runner/PrivacyInfo.xcprivacy`. عند تغيير أحدهما غيّر الآخر.

## ملاحظات للمراجِع (Review Notes)

```
Sangoub delivers food, groceries and pharmacy items in Egypt: the New Administrative Capital, its Government District, and service areas in Cairo. To test an order from outside these areas, choose a delivery address in the Government District by hand. All payments are for physical goods delivered to the customer, so In-App Purchase is not used.

Browsing works without an account. Sign-in is needed only to place an order.

Two demo accounts are provided:
1. Customer: use the sign-in fields of this submission.
2. Courier: see the second account below. Sign in with email and password to open the courier screens.

Background location: only couriers use it. It starts when the courier turns on "متاح" (available) on the courier home screen, so nearby orders can reach them and the customer can follow the delivery. It stops when they turn it off. Customers are never tracked in the background.

AI: the grouped order screen can turn a voice recording or a photo of a shopping list into products, using a third-party AI service. The app says so and asks for permission before the first use. The customer can refuse and type the list.

Account deletion: Account > Settings > Account details > Delete account. Courier accounts are created by our administration, not in the app.

Courier account: [email] / [password]
```

## قبل الضغط على «Submit for Review»

- [ ] حساب تجريبي لعميل وحساب لمندوب مفعّل، وكلمتا المرور في App Store Connect فقط.
- [ ] متجر واحد على الأقل مفتوح ومتاح للطلب في وقت المراجعة.
- [ ] لقطات شاشة آيفون حقيقية من النسخة المرسلة. الإصدار الأول للآيفون فقط، فلا حاجة لصور الآيباد.
- [x] تجربة الدخول بحساب Apple بنجاح.
- [ ] استبيان العمر (Age Rating).
- [ ] التوفر: مصر.
- [ ] خدمة الذكاء الاصطناعي على خطة مدفوعة، لأن سياستنا تقول إن الشركاء لا يستخدمون البيانات لأغراضهم.

بعد النشر: ضع رابط التطبيق في `iosStoreUrl` داخل `public/app/android-version.json`، ليفتح إشعار التحديث صفحة App Store بدل TestFlight.
