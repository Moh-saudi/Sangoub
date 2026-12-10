import 'dart:convert';
import 'package:http/http.dart' as http;
import 'package:supabase_flutter/supabase_flutter.dart';
import 'package:uuid/uuid.dart';
import '../../models/account_resources.dart';
import 'api_service.dart';
import 'supabase_service.dart';

class PartnerSubmissionException implements Exception {
  const PartnerSubmissionException(this.message);
  final String message;
}

class CustomerAccountService {
  CustomerAccountService({
    SupabaseClient? client,
    this.currentOwner,
    this.transport,
  }) : _configuredClient = client;
  final SupabaseClient? _configuredClient;
  final String? Function()? currentOwner;
  final http.Client? transport;
  SupabaseClient get _client => _configuredClient ?? SupabaseService().client;
  String? get _uid =>
      currentOwner != null ? currentOwner!() : _client.auth.currentUser?.id;
  String _owner() => _uid ?? (throw StateError('سجّل الدخول أولاً.'));
  void _check(String owner) {
    if (_uid != owner) {
      throw StateError('تغيّر الحساب. أعد المحاولة.');
    }
  }

  Future<List<CustomerCoupon>> coupons() async {
    final rows = await _client
        .from('coupons')
        .select(
          'code,discount_type,value,min_order,title,description,starts_at,expires_at,max_uses,used_count',
        )
        .eq('active', true);
    final now = DateTime.now();
    return rows
        .map((row) => CustomerCoupon.activeRow(row, now))
        .whereType<CustomerCoupon>()
        .toList();
  }

  Future<List<CustomerSavedCard>> cards() async {
    final owner = _owner();
    final rows = await _client
        .from('user_saved_cards')
        .select(
          'id,cardholder_name,brand,last4,expiry_month,expiry_year,is_default',
        )
        .eq('user_id', owner)
        .order('is_default', ascending: false)
        .order('created_at', ascending: false);
    _check(owner);
    return rows.map(CustomerSavedCard.fromRow).toList();
  }

  Future<void> removeCard(String id) async {
    final owner = _owner();
    final deleted = await _client
        .from('user_saved_cards')
        .delete()
        .eq('id', id)
        .eq('user_id', owner)
        .select('id');
    _check(owner);
    if (deleted.length != 1) throw StateError('لم يُؤكد حذف البطاقة.');
  }

  Future<void> makeDefault(CustomerSavedCard card) async {
    final owner = _owner();
    final previous = await cards();
    _check(owner);
    if (!previous.any((entry) => entry.id == card.id)) {
      throw StateError('هذه البطاقة غير متاحة.');
    }
    await _client
        .from('user_saved_cards')
        .update({'is_default': false})
        .eq('user_id', owner);
    try {
      _check(owner);
      final changed = await _client
          .from('user_saved_cards')
          .update({'is_default': true})
          .eq('id', card.id)
          .eq('user_id', owner)
          .select('id');
      _check(owner);
      if (changed.length != 1) {
        throw StateError('لم يُؤكد تعيين البطاقة الافتراضية.');
      }
    } catch (_) {
      if (_uid == owner) {
        for (final old in previous.where((entry) => entry.isDefault)) {
          await _client
              .from('user_saved_cards')
              .update({'is_default': true})
              .eq('id', old.id)
              .eq('user_id', owner);
        }
      }
      rethrow;
    }
  }

  Future<bool> addCard({
    required String last4,
    required String brand,
    required String holder,
    required String month,
    required String year,
    bool setAsDefault = false,
  }) async {
    final owner = _owner();
    if (!RegExp(r'^\d{4}$').hasMatch(last4) ||
        !CustomerSavedCard.brands.containsKey(brand) ||
        holder.trim().length < 3 ||
        !CustomerSavedCard.validExpiry(month, year, DateTime.now())) {
      throw ArgumentError('راجع بيانات البطاقة وتاريخ الانتهاء.');
    }
    final existing = await cards();
    _check(owner);
    final inserted = await _client
        .from('user_saved_cards')
        .insert({
          'id': const Uuid().v4(),
          'user_id': owner,
          'cardholder_name': holder.trim(),
          'brand': brand,
          'last4': last4,
          'expiry_month': month.padLeft(2, '0'),
          'expiry_year': year.substring(year.length - 2),
          'is_default': existing.isEmpty && setAsDefault,
        })
        .select('id');
    _check(owner);
    if (inserted.length != 1) throw StateError('لم يُؤكد حفظ البطاقة.');
    if (setAsDefault && existing.isNotEmpty) {
      try {
        await makeDefault(
          CustomerSavedCard(
            id: '${inserted.single['id']}',
            holder: holder.trim(),
            brand: brand,
            last4: last4,
            month: month.padLeft(2, '0'),
            year: year.substring(year.length - 2),
            isDefault: false,
          ),
        );
      } catch (_) {
        _check(owner);
        return false;
      }
    }
    return true;
  }

  Future<void> submitPartner(
    Map<String, String> values, {
    String? requestId,
  }) async {
    final response = await (transport?.post ?? http.post)(
      Uri.parse('${ApiService.baseUrl}/api/partner-application'),
      headers: {
        'Content-Type': 'application/json',
        'Origin': Uri.parse(ApiService.baseUrl).origin,
      },
      body: jsonEncode({
        ...values,
        'branchesCount': (values['branchesCount']?.trim().isNotEmpty ?? false)
            ? values['branchesCount']
            : '1',
        'locationInCapital':
            (values['locationInCapital']?.trim().isNotEmpty ?? false)
            ? values['locationInCapital']
            : 'العاصمة الإدارية',
        'notes': values['notes']?.trim() ?? '',
        'id': requestId ?? 'partner-${const Uuid().v4()}',
        'status': 'pending',
        'createdAt': DateTime.now().toUtc().toIso8601String(),
      }),
    ).timeout(const Duration(seconds: 20));
    if (response.statusCode == 429) {
      throw const PartnerSubmissionException(
        'بلغت الحد اليومي لطلبات الشراكة.',
      );
    }
    final result = response.statusCode >= 200 && response.statusCode < 300
        ? jsonDecode(response.body)
        : null;
    if (response.statusCode < 200 ||
        response.statusCode >= 300 ||
        result is! Map ||
        result['ok'] != true) {
      throw StateError('تعذر إرسال الطلب حالياً، يرجى المحاولة ثانية.');
    }
  }
}
