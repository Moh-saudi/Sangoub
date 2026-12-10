# نشر تطبيق سنجوب (Flutter) على Google Play بـ Fastlane

التطبيق: `com.el7lm.sangoub`. الإعداد في `mobile_app/android/fastlane/Fastfile`.

## ما يفعله

- يقرأ أعلى `versionCode` على كل مسارات Play (internal وalpha وbeta وproduction والمسار المختار)، ويرقّم البناء الجديد فوقه تلقائيًا. هذا يحل مشكلة اختيار الرقم يدويًا.
- يبني ملف AAB من Flutter ويرفعه إلى مسار الاختبار المغلق كـ **مسودة** افتراضيًا، فلا يصل للمختبرين قبل مراجعتك في Play Console.
- لا يرفع وصف المتجر أو الصور أو ملاحظات الإصدار. هذه تبقى في Play Console.
- إذا تعذرت قراءة الأرقام من Play (مفتاح خاطئ، صلاحية ناقصة، انقطاع شبكة) يتوقف قبل البناء والرفع.

## ما تحتاجه مرة واحدة

1. **حساب خدمة لـ Play:** من Google Cloud أنشئ Service Account ونزّل مفتاح JSON. ثم في Play Console: Users and permissions، ادعُ بريد الحساب وامنحه صلاحية الإصدارات لتطبيق سنجوب فقط.
2. **مفتاح الرفع:** نفس ملف keystore الذي وُقّعت به نسخة Flutter على Play (1.0.1+2 و1.0.2+3)، وليس مفتاح نسخة Capacitor القديمة.

لا يُضاف أي من الملفين إلى المستودع.

## من جهاز البناء

```bash
cd mobile_app/android
bundle install
export SUPPLY_JSON_KEY=/path/outside/repo/play-service-account.json
bundle exec fastlane android check_access     # يتأكد أن المفتاح يصل للتطبيق
bundle exec fastlane android versions         # أعلى رقم على كل مسار
bundle exec fastlane android closed           # بناء ورفع مسودة إلى alpha
bundle exec fastlane android closed track:beta status:completed
bundle exec fastlane android promote from:alpha to:production   # مسودة في الإنتاج
```

يحتاج `closed` ملف `mobile_app/android/key.properties` كما يتطلبه Gradle (`storeFile` و`storePassword` و`keyAlias` و`keyPassword`).

بعد كل رفع ناجح عدّل `version` في `pubspec.yaml` إلى الرقم الذي طبعه Fastlane، مثل `1.0.3+4`.

## من GitHub Actions

الملف: `.github/workflows/flutter-play-release.yml`. يعمل يدويًا فقط من تبويب Actions، ويختار المسار والحالة (draft افتراضيًا). يشغّل اختبارات Flutter قبل البناء.

أنشئ بيئة باسم `google-play` في إعدادات المستودع (Settings ثم Environments). يفضَّل تفعيل Required reviewers فيها، ثم أضف هذه الأسرار داخلها:

| السر | المحتوى |
|---|---|
| `SANGOUB_UPLOAD_KEYSTORE_BASE64` | ملف keystore بترميز base64 (`base64 -w0 upload.jks`) |
| `SANGOUB_UPLOAD_KEYSTORE_PASSWORD` | كلمة مرور الملف |
| `SANGOUB_UPLOAD_KEY_ALIAS` | اسم المفتاح |
| `SANGOUB_UPLOAD_KEY_PASSWORD` | كلمة مرور المفتاح |
| `PLAY_SERVICE_ACCOUNT_JSON` | محتوى مفتاح JSON لحساب الخدمة |

الأسماء مختلفة عن أسرار `android-release.yml` عمدًا، لأن ذلك الملف يبني نسخة Capacitor القديمة بمفتاح آخر.

## لم يُتحقق منه بعد

جُرّبت المسارات هنا بلا مفتاح وبمفتاح وهمي فقط، وتوقفت كما يجب. أول تشغيل حقيقي بمفتاحك هو الاختبار الفعلي. ابدأ بـ `check_access` ثم `versions`. إذا كان أحد المسارات فارغًا تمامًا ورفض Fastlane قراءته برسالة غير «not found»، أرسل لي الرسالة لأضيفها.
