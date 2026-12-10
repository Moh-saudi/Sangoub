import 'dart:convert';
import 'dart:typed_data';
import 'package:http/http.dart' as http;
import 'api_service.dart';
import 'supabase_service.dart';

/// خدمة التخزين السحابي Cloudflare R2 Object Storage
/// مخصصة لرفع وتخزين واسترجاع صور الوجبات، لوجوهات المطاعم، فواتير الطلبات، والصور الشخصية
class CloudflareR2Service {
  static final CloudflareR2Service _instance = CloudflareR2Service._internal();
  factory CloudflareR2Service() => _instance;
  CloudflareR2Service._internal();

  // إعدادات الـ Bucket المعتمدة لمشروع سنجوب
  static const String bucketName = 'capitaltalabat';
  static const String accountId = '14521cdfec73fa908fbf7e760fae362a';
  static const String s3Endpoint =
      'https://14521cdfec73fa908fbf7e760fae362a.r2.cloudflarestorage.com/capitaltalabat';

  // Public object reads go through the Cloudflare Pages Function. The bucket
  // stays private and its credentials never enter the mobile bundle.
  static const String publicSiteOrigin = String.fromEnvironment(
    'SANGOUB_SITE_ORIGIN',
    defaultValue: 'https://sangoub.el7lm.com',
  );

  /// توليد رابط مباشر لأي ملف مخزن في Cloudflare R2
  static String getMediaUrl(String objectKey) {
    if (objectKey.startsWith('http://') || objectKey.startsWith('https://')) {
      return objectKey;
    }
    if (objectKey.startsWith('data:image/')) return objectKey;
    if (objectKey.startsWith('assets/')) return objectKey;
    if (objectKey.startsWith('/')) {
      return Uri.parse(publicSiteOrigin).resolve(objectKey).toString();
    }
    return Uri.parse(publicSiteOrigin)
        .replace(
          path: '/api/catalog-images',
          queryParameters: {'key': objectKey},
        )
        .toString();
  }

  /// مسار مخصص لصور وجبات الفود كورت
  static String getMealImageUrl(String mealId, {String ext = 'png'}) {
    return getMediaUrl('meals/$mealId.$ext');
  }

  /// مسار مخصص لشعارات مطاعم الفود كورت
  static String getRestaurantLogoUrl(
    String restaurantId, {
    String ext = 'png',
  }) {
    return getMediaUrl('restaurants/$restaurantId.$ext');
  }

  /// مسار مخصص لفواتير العملاء الإلكترونية
  static String getInvoicePdfUrl(String orderId) {
    return getMediaUrl('invoices/$orderId.pdf');
  }

  /// فحص وتجهيز الرابط مع صورة بديلة تلقائية في حال انقطاع الشبكة
  static String resolveImageUrl(
    String? urlOrKey, {
    required String fallbackAsset,
  }) {
    if (urlOrKey == null || urlOrKey.trim().isEmpty) {
      return fallbackAsset;
    }
    return getMediaUrl(urlOrKey);
  }

  /// رفع الصورة الشخصية للمستخدم إلى Cloudflare R2
  static Future<String> uploadUserAvatar({
    required Uint8List imageBytes,
    required String userId,
    String contentType = 'image/jpeg',
    bool persistProfile = true,
  }) async {
    final user = SupabaseService().currentUser;
    if (user == null || user.id != userId) {
      throw Exception('يرجى تسجيل الدخول.');
    }
    final token = SupabaseService().client.auth.currentSession?.accessToken;
    if (token == null) throw Exception('انتهت جلسة تسجيل الدخول.');
    final response = await http
        .post(
          Uri.parse('${ApiService.baseUrl}/api/user-avatar'),
          headers: {
            'Content-Type': 'application/json',
            'Authorization': 'Bearer $token',
          },
          body: jsonEncode({
            'contentType': contentType,
            'size': imageBytes.length,
          }),
        )
        .timeout(const Duration(seconds: 20));
    if (response.statusCode != 200) throw Exception('تعذر تجهيز رفع الصورة.');
    final data = jsonDecode(response.body) as Map<String, dynamic>;
    final upload = await http
        .put(
          Uri.parse(data['uploadUrl'] as String),
          headers: {
            'Content-Type': contentType,
            'Content-Length': imageBytes.length.toString(),
            'Cache-Control': 'public, max-age=3600',
          },
          body: imageBytes,
        )
        .timeout(const Duration(seconds: 45));
    if (upload.statusCode < 200 || upload.statusCode >= 300) {
      throw Exception('تعذر رفع الصورة.');
    }
    final url = getMediaUrl(data['publicUrl'] as String);
    if (persistProfile) await ApiService().updateOwnProfile({'avatarUrl': url});
    return url;
  }
}
