import 'dart:convert';
import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:http/http.dart' as http;
import 'package:uuid/uuid.dart';
import 'customer_order_feed.dart';
import 'supabase_service.dart';
import 'polling_stream.dart';
import '../../models/order_model.dart';

class CustomerAccountDeletionException implements Exception {
  const CustomerAccountDeletionException(this.message);
  final String message;
}

class ApiRequestException implements Exception {
  const ApiRequestException(this.message);
  final String message;

  @override
  String toString() => message;
}

typedef StoreTransferInfo = ({
  String? instapayHandle,
  Uri? instapayLink,
  String? walletPhone,
  String? accountName,
});

class ApiService {
  static final ApiService _instance = ApiService._internal();
  factory ApiService() => _instance;
  ApiService._internal();

  /// Override the Sangoub API with --dart-define=API_BASE_URL for local testing.
  static const String _configuredBaseUrl = String.fromEnvironment(
    'API_BASE_URL',
    defaultValue: 'https://sangoub.el7lm.com',
  );
  static String get baseUrl =>
      _configuredBaseUrl.replaceFirst(RegExp(r'/+$'), '');

  static Uri? geideaCheckoutUri({String? sessionId, String? redirectUrl}) {
    if (sessionId != null &&
        RegExp(
          r'^[a-fA-F0-9]{8}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{12}$',
        ).hasMatch(sessionId)) {
      return Uri(
        scheme: 'https',
        host: 'www.merchant.geidea.net',
        path: '/hpp/checkout/',
        query: sessionId,
      );
    }
    final redirect = Uri.tryParse(redirectUrl ?? '');
    if (redirect != null &&
        redirect.scheme == 'https' &&
        redirect.userInfo.isEmpty &&
        (!redirect.hasPort || redirect.port == 443) &&
        (redirect.host == 'merchant.geidea.net' ||
            redirect.host.endsWith('.merchant.geidea.net'))) {
      return redirect;
    }
    return null;
  }

  static final Map<String, ({DateTime expiresAt, Map<String, dynamic> value})>
  _osmRouteCache = {};

  Future<List<Map<String, dynamic>>> searchOsm({
    String? query,
    double? latitude,
    double? longitude,
  }) async {
    final body = query != null && query.trim().isNotEmpty
        ? {'query': query.trim()}
        : latitude != null && longitude != null
        ? {
            'coordinates': {'latitude': latitude, 'longitude': longitude},
          }
        : throw ArgumentError('أرسل عبارة البحث أو إحداثيات الموقع.');
    final response = await http
        .post(
          Uri.parse('$baseUrl/api/osm/search'),
          headers: const {'Content-Type': 'application/json'},
          body: jsonEncode(body),
        )
        .timeout(const Duration(seconds: 8));
    final data = _decodeResponse(response);
    final results = data['results'];
    if (results is! List) return const [];
    return results
        .whereType<Map>()
        .map((row) => Map<String, dynamic>.from(row))
        .toList();
  }

  Future<Map<String, dynamic>> getOsmRoute({
    required double fromLatitude,
    required double fromLongitude,
    required double toLatitude,
    required double toLongitude,
  }) async {
    final key =
        '${fromLatitude.toStringAsFixed(4)},${fromLongitude.toStringAsFixed(4)}>'
        '${toLatitude.toStringAsFixed(4)},${toLongitude.toStringAsFixed(4)}';
    final cached = _osmRouteCache[key];
    if (cached != null && cached.expiresAt.isAfter(DateTime.now())) {
      return cached.value;
    }

    // Guests get the route too, under the server's per-caller limit.
    final token = await _getIdToken();
    final response = await http
        .post(
          Uri.parse('$baseUrl/api/osm/route'),
          headers: {
            'Content-Type': 'application/json',
            'Authorization': ?(token == null ? null : 'Bearer $token'),
          },
          body: jsonEncode({
            'from': {'latitude': fromLatitude, 'longitude': fromLongitude},
            'to': {'latitude': toLatitude, 'longitude': toLongitude},
          }),
        )
        .timeout(const Duration(seconds: 8));
    final data = _decodeResponse(response);
    final polyline = data['polyline'];
    if (polyline is! List || polyline.length < 2) {
      throw const FormatException('مسار الطرق المستلم غير صالح.');
    }
    final result = Map<String, dynamic>.from(data);
    if (_osmRouteCache.length >= 100) {
      _osmRouteCache.remove(_osmRouteCache.keys.first);
    }
    _osmRouteCache[key] = (
      expiresAt: DateTime.now().add(const Duration(seconds: 45)),
      value: result,
    );
    return result;
  }

  Future<Map<String, dynamic>> _orderPaymentAction(
    Map<String, Object> body,
  ) async {
    final token = await _getIdToken();
    if (token == null) throw Exception('يرجى تسجيل الدخول لمتابعة الدفع.');
    final response = await http
        .post(
          Uri.parse('$baseUrl/api/orders'),
          headers: {
            'Content-Type': 'application/json',
            'Authorization': 'Bearer $token',
          },
          body: jsonEncode(body),
        )
        .timeout(const Duration(seconds: 20));
    return _decodeResponse(response);
  }

  Future<Map<String, dynamic>> resumeOrderPayment(String orderId) =>
      _orderPaymentAction({
        'action': 'payment-session',
        'orderId': orderId,
        'returnToApp': !kIsWeb,
      });

  Future<String> changeOrderPayment({
    required String orderId,
    required String previousMethod,
    required String paymentMethod,
  }) async {
    final saved = await _orderPaymentAction({
      'action': 'change-payment-method',
      'orderId': orderId,
      'previousMethod': previousMethod,
      'paymentMethod': paymentMethod,
    });
    final status = saved['paymentStatus'];
    if (saved['orderId'] != orderId ||
        saved['paymentMethod'] != paymentMethod ||
        (paymentMethod == 'cash'
            ? status != 'cash_on_delivery'
            : status != 'pending' && status != 'failed')) {
      throw const ApiRequestException('تعذر تأكيد تغيير طريقة الدفع.');
    }
    return status as String;
  }

  static Uri? _validInstapayUri(dynamic raw) {
    final link = Uri.tryParse(raw?.toString() ?? '');
    if (link == null ||
        link.scheme != 'https' ||
        link.host != 'ipn.eg' ||
        link.userInfo.isNotEmpty ||
        (link.hasPort && link.port != 443) ||
        !link.path.startsWith('/S/')) {
      return null;
    }
    return link;
  }

  static String? _validWalletNumber(dynamic raw) {
    final wallet = raw?.toString().trim();
    if (wallet == null || !RegExp(r'^01[0125][0-9]{8}$').hasMatch(wallet)) {
      return null;
    }
    return wallet;
  }

  Future<StoreTransferInfo?> storeTransferInfo([String? storeId]) async {
    try {
      final response = await http
          .get(
            Uri.parse('$baseUrl/api/app-content?view=checkout'),
            headers: const {'Accept': 'application/json'},
          )
          .timeout(const Duration(seconds: 10));
      if (response.statusCode != 200) return null;
      final decoded = jsonDecode(response.body);
      if (decoded is! Map<String, dynamic>) return null;
      final transfer = decoded['transfer'];
      if (transfer is! Map<String, dynamic>) return null;
      final rawHandle = transfer['instapayHandle']?.toString().trim() ?? '';
      final rawAccountName = transfer['accountName']?.toString().trim() ?? '';
      return (
        instapayHandle: rawHandle.isNotEmpty && rawHandle.length <= 120
            ? rawHandle
            : null,
        instapayLink: _validInstapayUri(transfer['instapayLink']),
        walletPhone: _validWalletNumber(transfer['walletPhone']),
        accountName: rawAccountName.isNotEmpty && rawAccountName.length <= 120
            ? rawAccountName
            : null,
      );
    } catch (_) {
      return null;
    }
  }

  Future<({Uri? link, String? instapayHandle, String? walletNumber})>
  orderTransferDetails(String orderId, String method) async {
    final details = await _orderPaymentAction({
      'action': 'transfer-details',
      'orderId': orderId,
      'paymentMethod': method,
    });
    if (details['orderId'] != orderId || details['paymentMethod'] != method) {
      throw const ApiRequestException('تعذر التحقق من بيانات التحويل.');
    }
    final rawHandle = details['instapayHandle']?.toString().trim() ?? '';
    return (
      link: method == 'instapay' ? _validInstapayUri(details['link']) : null,
      instapayHandle:
          method == 'instapay' &&
              rawHandle.isNotEmpty &&
              rawHandle.length <= 120
          ? rawHandle
          : null,
      walletNumber: method == 'vodafone_cash'
          ? _validWalletNumber(details['walletNumber'])
          : null,
    );
  }

  Future<void> submitTransferReceipt({
    required String orderId,
    required String method,
    required List<int> bytes,
    required String imageType,
  }) async {
    final confirmation = await _orderPaymentAction({
      'action': 'transfer-receipt',
      'orderId': orderId,
      'paymentMethod': method,
      'receipt': 'data:image/$imageType;base64,${base64Encode(bytes)}',
    });
    if (confirmation['orderId'] != orderId ||
        confirmation['receiptReceived'] != true) {
      throw const ApiRequestException('تعذر تأكيد استلام الإيصال.');
    }
  }

  Future<void> registerNotificationToken(
    String deviceToken,
    String platform, {
    String? expectedUserId,
    bool? muted,
  }) async {
    final session = SupabaseService().client.auth.currentSession;
    if (expectedUserId != null && session?.user.id != expectedUserId) {
      throw Exception('تغيّر حساب الإشعارات.');
    }
    final token = session?.accessToken;
    if (token == null) throw Exception('يرجى تسجيل الدخول.');
    final response = await http
        .post(
          Uri.parse('$baseUrl/api/notifications'),
          headers: {
            'Content-Type': 'application/json',
            'Authorization': 'Bearer $token',
          },
          body: jsonEncode({
            'action': 'register-token',
            'token': deviceToken,
            'platform': platform,
            'muted': ?muted,
          }),
        )
        .timeout(const Duration(seconds: 20));
    if (response.statusCode != 200) {
      throw Exception('تعذر تسجيل جهاز الإشعارات.');
    }
  }

  Future<void> unregisterNotificationToken(
    String deviceToken, {
    String? expectedUserId,
  }) async {
    final session = SupabaseService().client.auth.currentSession;
    if (expectedUserId != null && session?.user.id != expectedUserId) {
      throw Exception('تغيّر حساب الإشعارات.');
    }
    final token = session?.accessToken;
    if (token == null) return;
    final response = await http
        .post(
          Uri.parse('$baseUrl/api/notifications'),
          headers: {
            'Content-Type': 'application/json',
            'Authorization': 'Bearer $token',
          },
          body: jsonEncode({
            'action': 'unregister-token',
            'token': deviceToken,
          }),
        )
        .timeout(const Duration(seconds: 20));
    if (response.statusCode != 200) {
      throw Exception('تعذر إلغاء ربط جهاز الإشعارات.');
    }
  }

  Future<Map<String, dynamic>> fetchNotificationInbox() async {
    final token = await _getIdToken();
    if (token == null) throw Exception('يرجى تسجيل الدخول لعرض الإشعارات.');
    final response = await http
        .post(
          Uri.parse('$baseUrl/api/notifications'),
          headers: {
            'Content-Type': 'application/json',
            'Authorization': 'Bearer $token',
          },
          body: jsonEncode({'action': 'inbox'}),
        )
        .timeout(const Duration(seconds: 20));
    return _decodeResponse(response);
  }

  Future<void> markNotificationRead(String id, {bool all = false}) async {
    final token = await _getIdToken();
    if (token == null) throw Exception('يرجى تسجيل الدخول لعرض الإشعارات.');
    final response = await http
        .post(
          Uri.parse('$baseUrl/api/notifications'),
          headers: {
            'Content-Type': 'application/json',
            'Authorization': 'Bearer $token',
          },
          body: jsonEncode({
            'action': all ? 'mark-all-read' : 'mark-read',
            if (!all) 'id': id,
          }),
        )
        .timeout(const Duration(seconds: 20));
    _decodeResponse(response);
  }

  Future<void> updateOwnProfile(Map<String, dynamic> data) async {
    final user = SupabaseService().currentUser;
    if (user == null) throw Exception('يرجى تسجيل الدخول.');

    final profileUpdates = <String, dynamic>{
      if (data['fullName'] is String) 'full_name': data['fullName'],
      if (data['phone'] is String) 'phone': data['phone'],
      if (data['avatarUrl'] is String) 'avatar_url': data['avatarUrl'],
      'updated_at': DateTime.now().toUtc().toIso8601String(),
    };
    if (profileUpdates.length == 1) return;
    await SupabaseService().updateProfile(user.id, profileUpdates);
  }

  Future<void> deleteOwnAccount(String expectedOwner) async {
    final client = SupabaseService().client;
    if (client.auth.currentUser?.id != expectedOwner) {
      throw StateError('تغيّر الحساب. أعد فتح الصفحة.');
    }
    final token = await _getIdToken();
    if (token == null || client.auth.currentUser?.id != expectedOwner) {
      throw StateError('يرجى تسجيل الدخول.');
    }
    final response = await http
        .post(
          Uri.parse('$baseUrl/api/customer-account'),
          headers: {
            'Content-Type': 'application/json',
            'Authorization': 'Bearer $token',
          },
          body: jsonEncode({
            'action': 'delete-account',
            'userId': expectedOwner,
            'confirmation': 'DELETE_MY_ACCOUNT',
          }),
        )
        .timeout(const Duration(seconds: 30));
    if (response.statusCode < 200 || response.statusCode >= 300) {
      final error = jsonDecode(response.body);
      throw CustomerAccountDeletionException(
        error is Map && error['error'] is String
            ? error['error'] as String
            : 'تعذر حذف الحساب. أعد المحاولة.',
      );
    }
    final result = _decodeResponse(response);
    if (result['ok'] != true || result['userId'] != expectedOwner) {
      throw const FormatException('لم يؤكد الخادم حذف الحساب.');
    }
  }

  Future<void> saveDefaultAddress(Map<String, dynamic> address) async {
    final token = await _getIdToken();
    if (token == null) throw Exception('يرجى تسجيل الدخول.');
    final response = await http.post(
      Uri.parse('$baseUrl/api/orders'),
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer $token',
      },
      body: jsonEncode({
        'action': 'profile-address',
        'address': address,
        'makeDefault': true,
      }),
    );
    if (response.statusCode != 200) {
      throw Exception('تعذر حفظ العنوان الافتراضي.');
    }
  }

  Future<List<OrderModel>> getCustomerOrders() async {
    final supabase = SupabaseService();
    final ownerId = supabase.currentUser?.id;
    if (ownerId == null) return const [];
    try {
      final orders = await CustomerOrderFeed(supabase.client).load(ownerId);
      return supabase.currentUser?.id == ownerId ? orders : const [];
    } on Exception {
      throw const ApiRequestException('تعذر تحميل طلباتك. أعد المحاولة.');
    }
  }

  Future<int> rateOrder(String orderId, int rating) async {
    final token = await _getIdToken();
    if (token == null) throw Exception('سجّل الدخول لتقييم طلبك.');
    final response = await http
        .post(
          Uri.parse('$baseUrl/api/orders'),
          headers: {
            'Content-Type': 'application/json',
            'Authorization': 'Bearer $token',
          },
          body: jsonEncode({
            'action': 'rate-order',
            'orderId': orderId,
            'rating': rating,
          }),
        )
        .timeout(const Duration(seconds: 20));
    final saved = _decodeResponse(response);
    if (saved['orderId'] != orderId || saved['rating'] != rating) {
      throw const FormatException('لم يؤكد الخادم حفظ التقييم.');
    }
    return rating;
  }

  Future<OrderModel?> _getOrderStatus(
    String orderId,
    CustomerOrderFeed feed,
    String ownerId,
  ) async {
    final supabase = SupabaseService();
    if (supabase.currentUser?.id != ownerId) return null;
    try {
      final order = await feed.find(ownerId, orderId);
      return supabase.currentUser?.id == ownerId ? order : null;
    } on Exception {
      throw const ApiRequestException('تعذر تحديث حالة الطلب. أعد المحاولة.');
    }
  }

  Stream<OrderModel?> watchOrderStatus(String orderId) {
    final supabase = SupabaseService();
    final ownerId = supabase.currentUser?.id;
    if (ownerId == null) return Stream.value(null);
    final feed = CustomerOrderFeed(supabase.client);
    return pollingStream(
      () => _getOrderStatus(orderId, feed, ownerId),
      listenForChanges: (refresh) =>
          feed.subscribe(ownerId, refresh, orderId: orderId),
    );
  }

  Map<String, dynamic> _decodeResponse(http.Response response) {
    Map<String, dynamic> data;
    try {
      data = Map<String, dynamic>.from(jsonDecode(response.body) as Map);
    } catch (_) {
      throw const ApiRequestException('تعذر قراءة رد الخادم. جرّب مرة أخرى.');
    }
    if (response.statusCode < 200 || response.statusCode >= 300) {
      throw ApiRequestException(
        data['error']?.toString() ??
            'تعذر تنفيذ الطلب (${response.statusCode}).',
      );
    }
    return data;
  }

  Map<String, dynamic> _decodeCheckoutResponse(http.Response response) {
    final isJson = (response.headers['content-type'] ?? '')
        .toLowerCase()
        .contains('application/json');
    if (response.statusCode == 404 ||
        response.statusCode == 405 ||
        (response.statusCode >= 500 && !isJson)) {
      throw const ApiRequestException(
        'خدمة تأكيد الطلب غير متاحة حاليًا. سلتك محفوظة.',
      );
    }
    if (!isJson) {
      throw const ApiRequestException('تعذّر تأكيد الطلب. حاول مرة أخرى.');
    }
    return _decodeResponse(response);
  }

  Future<String?> _getIdToken() async {
    return SupabaseService().client.auth.currentSession?.accessToken;
  }

  /// 1. إنشاء طلب عبر خادم الويب الموثق (POST /api/orders)
  Future<Map<String, dynamic>> createOrder({
    required String id, // ord-<UUID v4>
    required String profileName,
    required String phone,
    required String ministry,
    required String floorNumber,
    required String roomNumber,
    required List<Map<String, dynamic>> items,
    String paymentMethod = 'cash',
    double tip = 0.0,
    String? couponCode,
    String? notes,
    double? latitude,
    double? longitude,
    String? quoteHash,
  }) async {
    final token = await _getIdToken();
    if (token == null) {
      throw Exception('يرجى تسجيل الدخول أولاً للمتابعة.');
    }

    final url = Uri.parse('$baseUrl/api/orders');
    final payload = {
      'id': id,
      'profileName': profileName,
      'phone': phone,
      'ministry': ministry,
      'floorNumber': floorNumber,
      'roomNumber': roomNumber,
      'items': items,
      'paymentMethod': paymentMethod,
      'tip': tip,
      if (paymentMethod == 'geidea') 'returnToApp': !kIsWeb,
      if (couponCode != null && couponCode.trim().isNotEmpty)
        'couponCode': couponCode.trim(),
      if (notes != null && notes.trim().isNotEmpty) 'notes': notes.trim(),
      if (latitude != null && longitude != null)
        'coordinates': {'latitude': latitude, 'longitude': longitude},
      if (quoteHash != null && quoteHash.isNotEmpty) 'quoteHash': quoteHash,
    };

    final response = await http
        .post(
          url,
          headers: {
            'Content-Type': 'application/json',
            'Authorization': 'Bearer $token',
          },
          body: jsonEncode(payload),
        )
        .timeout(const Duration(seconds: 30));
    final data = _decodeCheckoutResponse(response);
    final order = data['order'];
    if (order is! Map ||
        order['id'] is! String ||
        !RegExp(
          r'^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$',
          caseSensitive: false,
        ).hasMatch(order['id'] as String)) {
      throw const ApiRequestException('تعذّر تأكيد الطلب. حاول مجددًا.');
    }
    return data;
  }

  Future<Map<String, dynamic>> quoteOrder({
    required String profileName,
    required String phone,
    required String ministry,
    required String floorNumber,
    required String roomNumber,
    required List<Map<String, dynamic>> items,
    required String paymentMethod,
    String? couponCode,
    String? notes,
    double? latitude,
    double? longitude,
  }) async {
    final token = await _getIdToken();
    if (token == null) throw Exception('يرجى تسجيل الدخول لمراجعة السعر.');
    final response = await http
        .post(
          Uri.parse('$baseUrl/api/orders'),
          headers: {
            'Content-Type': 'application/json',
            'Authorization': 'Bearer $token',
          },
          body: jsonEncode({
            'action': 'quote',
            'id': 'ord-${const Uuid().v4()}',
            'profileName': profileName,
            'phone': phone,
            'ministry': ministry,
            'floorNumber': floorNumber,
            'roomNumber': roomNumber,
            'items': items,
            'paymentMethod': paymentMethod,
            if (couponCode != null && couponCode.trim().isNotEmpty)
              'couponCode': couponCode.trim(),
            if (notes != null && notes.trim().isNotEmpty) 'notes': notes.trim(),
            if (latitude != null && longitude != null)
              'coordinates': {'latitude': latitude, 'longitude': longitude},
          }),
        )
        .timeout(const Duration(seconds: 20));
    return _decodeCheckoutResponse(response);
  }

  /// 2. جلب رمز الاستلام السري للعميل (POST /api/order-delivery)
  Future<String> fetchDeliveryOtp(String orderId) async {
    final token = await _getIdToken();
    if (token == null) {
      throw Exception('يرجى تسجيل الدخول أولاً.');
    }

    final url = Uri.parse('$baseUrl/api/order-delivery');
    final response = await http
        .post(
          url,
          headers: {
            'Content-Type': 'application/json',
            'Authorization': 'Bearer $token',
          },
          body: jsonEncode({'action': 'code', 'orderId': orderId}),
        )
        .timeout(const Duration(seconds: 20));

    if (response.statusCode == 200) {
      final data = jsonDecode(response.body) as Map<String, dynamic>;
      final otp = data['otpCode']?.toString();
      if (otp != null && RegExp(r'^\d{4}$').hasMatch(otp)) {
        return otp;
      }
      throw Exception('رمز الاستلام غير متوفر حالياً.');
    } else {
      String errorMessage = 'تعذر جلب رمز الاستلام.';
      try {
        final errJson = jsonDecode(response.body);
        if (errJson['error'] != null) errorMessage = errJson['error'];
      } catch (_) {}
      throw Exception(errorMessage);
    }
  }

  /// 3. تأكيد تسليم المندوب للطلب بالرمز والمبلغ (POST /api/order-delivery)
  Future<bool> confirmDelivery({
    required String orderId,
    required String otpCode,
    required double collectedAmount,
  }) async {
    final token = await _getIdToken();
    if (token == null) {
      throw Exception('يرجى تسجيل الدخول أولاً.');
    }

    final url = Uri.parse('$baseUrl/api/order-delivery');
    final response = await http.post(
      url,
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer $token',
      },
      body: jsonEncode({
        'action': 'deliver',
        'orderId': orderId,
        'otpCode': otpCode.trim(),
        'collectedAmount': collectedAmount,
      }),
    );

    if (response.statusCode == 200) {
      return true;
    } else {
      String errorMessage = 'تعذر إتمام التسليم.';
      try {
        final errJson = jsonDecode(response.body);
        if (errJson['error'] != null) errorMessage = errJson['error'];
      } catch (_) {}
      throw Exception(errorMessage);
    }
  }
}
