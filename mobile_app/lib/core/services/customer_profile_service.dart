import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:supabase_flutter/supabase_flutter.dart';
import '../../models/customer_profile_draft.dart';
import 'supabase_service.dart';

class CustomerProfileSaveResult {
  const CustomerProfileSaveResult({this.pendingEmail});
  final String? pendingEmail;
}

class CustomerProfileService {
  CustomerProfileService({
    this.readIdentity,
    this.writeProfile,
    this.writeIdentity,
  });
  final ProfileIdentity? Function()? readIdentity;
  final Future<void> Function(String, Map<String, dynamic>)? writeProfile;
  final Future<ProfileIdentity> Function(Map<String, dynamic>, String?)?
  writeIdentity;
  ProfileIdentity? get identity {
    if (readIdentity != null) return readIdentity!();
    final user = SupabaseService().currentUser;
    return user == null
        ? null
        : ProfileIdentity(
            id: user.id,
            email: user.email ?? '',
            metadata: user.userMetadata ?? {},
          );
  }

  void _check(String owner) {
    if (identity?.id != owner) {
      throw StateError('تغيّر الحساب. أعد فتح الصفحة.');
    }
  }

  Future<void> _persistProfile(
    String owner,
    Map<String, dynamic> values,
  ) async {
    if (writeProfile != null) return writeProfile!(owner, values);
    _check(owner);
    final client = SupabaseService().client;
    final row = await client
        .from('profiles')
        .select('id')
        .eq('id', owner)
        .maybeSingle();
    _check(owner);
    if (row == null) throw StateError('تعذر العثور على ملف الحساب.');
    final changed = await client
        .from('profiles')
        .update(values)
        .eq('id', row['id'])
        .select('id');
    _check(owner);
    if (changed.length != 1) throw StateError('لم يُؤكد حفظ ملف الحساب.');
  }

  Future<ProfileIdentity> _persistIdentity(
    Map<String, dynamic> metadata,
    String? email,
  ) async {
    if (writeIdentity != null) return writeIdentity!(metadata, email);
    final response = await SupabaseService().client.auth.updateUser(
      UserAttributes(data: metadata, email: email),
      emailRedirectTo: kIsWeb
          ? Uri.base.origin
          : 'com.el7lm.sangoub://auth/callback',
    );
    final user = response.user;
    if (user == null) throw StateError('لم يُؤكد حفظ تفضيلات الحساب.');
    return ProfileIdentity(
      id: user.id,
      email: user.email ?? '',
      metadata: user.userMetadata ?? {},
    );
  }

  Future<CustomerProfileSaveResult> save(CustomerProfileDraft draft) async {
    final before = identity;
    if (before == null) {
      throw StateError('يرجى تسجيل الدخول أولاً لحفظ التعديلات.');
    }
    final invalid = draft.validate(DateTime.now());
    if (invalid != null) throw ArgumentError(invalid);
    final owner = before.id;
    await _persistProfile(owner, {
      'full_name': draft.fullName,
      'phone': draft.normalizedPhone,
      'avatar_url': draft.avatarUrl,
      'updated_at': DateTime.now().toUtc().toIso8601String(),
    });
    _check(owner);
    final requested = draft.email.trim();
    final changedEmail = requested.toLowerCase() != before.email.toLowerCase();
    final after = await _persistIdentity(
      draft.metadata,
      changedEmail ? requested : null,
    );
    _check(owner);
    if (after.id != owner) throw StateError('تغيّر الحساب. أعد فتح الصفحة.');
    if (after.email.isNotEmpty) {
      await _persistProfile(owner, {
        'email': after.email,
        'updated_at': DateTime.now().toUtc().toIso8601String(),
      });
      _check(owner);
    }
    return CustomerProfileSaveResult(
      pendingEmail:
          changedEmail && after.email.toLowerCase() != requested.toLowerCase()
          ? requested
          : null,
    );
  }
}
