import 'dart:async';
import 'dart:convert';

import 'package:http/http.dart' as http;
import 'package:latlong2/latlong.dart' show LatLng;
import 'package:supabase_flutter/supabase_flutter.dart';
import 'package:uuid/uuid.dart';

import '../../models/order_tracking_state.dart';
import '../../models/volt_request.dart';
import 'api_service.dart';
import 'polling_stream.dart';
import 'supabase_service.dart';

/// Thrown when the server rejects the session (401/403) so polling can stop.
class VoltAccessException extends ApiRequestException {
  const VoltAccessException(super.message);
}

/// Result of `volt-pay`: either already paid, or a Geidea session to open.
typedef VoltPayment = ({
  String? orderId,
  String? redirectUrl,
  String? sessionId,
  bool alreadyPaid,
});

/// Client for the Sangoub Volt courier service (`POST /api/operations`,
/// actions `volt-*`). Mirrors `src/lib/voltDelivery.ts` on the web.
class VoltService {
  VoltService({http.Client? httpClient, SupabaseClient? supabase})
    : _http = httpClient ?? http.Client(),
      _supabaseOverride = supabase;

  final http.Client _http;
  final SupabaseClient? _supabaseOverride;
  SupabaseClient get _supabase => _supabaseOverride ?? SupabaseService().client;

  static String newRequestId() => const Uuid().v4();

  Future<Map<String, dynamic>> _call(
    String action, [
    Map<String, Object?> fields = const {},
  ]) async {
    final token = _supabase.auth.currentSession?.accessToken;
    if (token == null) {
      throw const VoltAccessException('سجّل الدخول لاستخدام مندوب سنجوب.');
    }
    final http.Response response;
    try {
      response = await _http
          .post(
            Uri.parse('${ApiService.baseUrl}/api/operations'),
            headers: {
              'Content-Type': 'application/json',
              'Authorization': 'Bearer $token',
            },
            body: jsonEncode({...fields, 'action': 'volt-$action'}),
          )
          .timeout(const Duration(seconds: 25));
    } on TimeoutException {
      throw const ApiRequestException('انتهت مهلة الاتصال. حاول مجددًا.');
    }
    Map<String, dynamic> data;
    try {
      data = Map<String, dynamic>.from(jsonDecode(response.body) as Map);
    } catch (_) {
      throw const ApiRequestException('تعذر قراءة رد الخادم. حاول مجددًا.');
    }
    if (response.statusCode == 401 || response.statusCode == 403) {
      throw VoltAccessException(
        data['error']?.toString() ?? 'حسابك غير مصرح له بهذه العملية.',
      );
    }
    if (response.statusCode < 200 || response.statusCode >= 300) {
      throw ApiRequestException(
        data['error']?.toString() ?? 'تعذر تنفيذ طلب فولت حاليًا.',
      );
    }
    if (data['error'] is String) {
      throw ApiRequestException(data['error'] as String);
    }
    return data;
  }

  Future<List<VoltRequest>> customerRequests() async =>
      VoltRequest.parseList((await _call('customer'))['requests']);

  /// Trips offered to or carried by the signed-in courier.
  Future<List<VoltRequest>> courierRequests() async =>
      VoltRequest.parseList((await _call('courier'))['requests']);

  /// The courier's price for a requested trip, in pounds.
  Future<void> quote(String requestId, double amount) =>
      _call('quote', {'requestId': requestId, 'amount': amount});
  Future<void> decline(String requestId) =>
      _call('decline', {'requestId': requestId});
  Future<void> pickedUp(String requestId) =>
      _call('picked-up', {'requestId': requestId});
  Future<void> delivered(String requestId) =>
      _call('delivered', {'requestId': requestId});

  Future<void> request({
    required String requestId,
    required VoltPoint pickup,
    required VoltPoint destination,
    required String description,
  }) => _call('request', {
    'requestId': requestId,
    'pickup': pickup.toJson(),
    'destination': destination.toJson(),
    'description': description.trim(),
  });

  Future<void> retry(String requestId) =>
      _call('retry', {'requestId': requestId});
  Future<void> accept(String requestId) =>
      _call('accept', {'requestId': requestId});
  Future<void> cancel(String requestId) =>
      _call('cancel', {'requestId': requestId});

  Future<VoltPayment> pay(String requestId) async {
    final data = await _call('pay', {
      'requestId': requestId,
      'returnToApp': true,
    });
    String? text(Object? value) =>
        value is String && value.isNotEmpty ? value : null;
    final payment = (
      orderId: text(data['orderId']),
      redirectUrl: text(data['redirectUrl']),
      sessionId: text(data['sessionId']),
      alreadyPaid: data['alreadyPaid'] == true,
    );
    if (!payment.alreadyPaid &&
        payment.redirectUrl == null &&
        payment.sessionId == null) {
      throw const ApiRequestException('تعذر فتح جلسة الدفع. حاول مجددًا.');
    }
    return payment;
  }

  Future<({List<VoltNearbyCourier> couriers, bool dispatchEnabled})>
  nearbyCouriers(double latitude, double longitude) async {
    final data = await _call('nearby-preview', {
      'latitude': latitude,
      'longitude': longitude,
    });
    final raw = data['couriers'];
    return (
      couriers: raw is List
          ? raw
                .map(VoltNearbyCourier.tryParse)
                .whereType<VoltNearbyCourier>()
                .toList(growable: false)
          : const <VoltNearbyCourier>[],
      dispatchEnabled: data['dispatchEnabled'] != false,
    );
  }

  /// For signed-out visitors: how many couriers are near a point and roughly
  /// how soon the nearest arrives. The server never sends their positions.
  Future<({int count, int? nearestEtaMinutes, bool dispatchEnabled})?>
  nearbySummary(double latitude, double longitude) async {
    try {
      final response = await _http
          .post(
            Uri.parse('${ApiService.baseUrl}/api/operations'),
            headers: const {'Content-Type': 'application/json'},
            body: jsonEncode({
              'action': 'volt-nearby-summary',
              'latitude': latitude,
              'longitude': longitude,
            }),
          )
          .timeout(const Duration(seconds: 15));
      if (response.statusCode != 200) return null;
      final data = jsonDecode(response.body);
      if (data is! Map || data['count'] is! num) return null;
      final eta = data['nearestEtaMinutes'];
      return (
        count: (data['count'] as num).toInt(),
        nearestEtaMinutes: eta is num ? eta.toInt() : null,
        dispatchEnabled: data['dispatchEnabled'] != false,
      );
    } on Exception {
      return null;
    }
  }

  Future<VoltRouteMetrics?> route(VoltPoint from, VoltPoint to) async {
    if (!from.hasCoordinates || !to.hasCoordinates || from.samePlaceAs(to)) {
      return null;
    }
    final estimate = VoltRouteMetrics.estimate(from.latLng!, to.latLng!);
    try {
      final result = await ApiService().getOsmRoute(
        fromLatitude: from.latitude!,
        fromLongitude: from.longitude!,
        toLatitude: to.latitude!,
        toLongitude: to.longitude!,
      );
      return VoltRouteMetrics.tryParse(result) ?? estimate;
    } on Exception {
      return estimate;
    }
  }

  /// Live position of the assigned courier, or null when it is stale,
  /// offline or not readable for this account.
  Future<LatLng?> courierPoint(String courierId) async {
    try {
      final row = await _supabase
          .from('courier_locations')
          .select('latitude,longitude,is_online,updated_at')
          .eq('courier_id', courierId)
          .maybeSingle()
          .timeout(const Duration(seconds: 4));
      if (row == null) return null;
      final point = freshCourierPoint({
        'active': row['is_online'],
        'updatedAt': row['updated_at'],
        'coordinates': row,
      });
      return point == null ? null : LatLng(point.latitude, point.longitude);
    } catch (_) {
      return null;
    }
  }

  /// Polls the customer's Volt requests every 4 seconds and refreshes
  /// immediately when `volt_delivery_updates` notifies this account.
  /// Polling stops after an access error so a signed-out session does not
  /// keep hitting the server (same as the web `authBlocked` guard).
  Stream<List<VoltRequest>> watchCustomerRequests(String ownerId) {
    var blocked = false;
    return pollingStream<List<VoltRequest>>(
      () async {
        if (blocked) return const [];
        try {
          return await customerRequests();
        } on VoltAccessException {
          blocked = true;
          rethrow;
        }
      },
      interval: const Duration(seconds: 4),
      listenForChanges: (refresh) {
        final channel = _supabase.channel('volt:$ownerId:${newRequestId()}');
        channel.onPostgresChanges(
          event: PostgresChangeEvent.all,
          schema: 'public',
          table: 'volt_delivery_updates',
          filter: PostgresChangeFilter(
            type: PostgresChangeFilterType.eq,
            column: 'recipient_id',
            value: ownerId,
          ),
          callback: (_) => refresh(),
        );
        channel.subscribe();
        return () => unawaited(_supabase.removeChannel(channel));
      },
    );
  }
}
