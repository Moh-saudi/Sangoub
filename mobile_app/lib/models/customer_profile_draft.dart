import 'egyptian_mobile.dart';
import 'user_model.dart';

class ProfileIdentity {
  const ProfileIdentity({
    required this.id,
    required this.email,
    this.metadata = const {},
  });
  final String id, email;
  final Map<String, dynamic> metadata;
}

class CustomerProfileDraft {
  const CustomerProfileDraft({
    required this.firstName,
    required this.lastName,
    required this.email,
    required this.phone,
    this.avatarUrl,
    this.birthDate = '',
    this.gender = '',
    this.hasWhatsApp = true,
    this.receiveOffers = true,
    this.subscribeNewsletter = true,
  });
  final String firstName, lastName, email, phone, birthDate, gender;
  final String? avatarUrl;
  final bool hasWhatsApp, receiveOffers, subscribeNewsletter;
  String get fullName => '$firstName $lastName'.trim();
  String get normalizedPhone => normalizeEgyptianMobile(phone);
  factory CustomerProfileDraft.fromAccount(
    UserModel account,
    ProfileIdentity identity,
  ) {
    if (account.id != identity.id) {
      throw StateError('تغيّر الحساب. أعد فتح الصفحة.');
    }
    final parts = account.name.trim().split(RegExp(r'\s+'));
    final meta = identity.metadata;
    final gender = '${meta['gender'] ?? ''}'.toLowerCase();
    return CustomerProfileDraft(
      firstName: parts.first,
      lastName: parts.skip(1).join(' '),
      email: identity.email.isNotEmpty ? identity.email : account.email,
      phone: account.phone,
      avatarUrl: meta['avatar_removed'] == true ? null : account.avatarUrl,
      birthDate: '${meta['birth_date'] ?? ''}',
      gender: ['male', 'female'].contains(gender) ? gender : '',
      hasWhatsApp: meta['has_whatsapp'] is bool
          ? meta['has_whatsapp'] as bool
          : true,
      receiveOffers: meta['receive_offers'] is bool
          ? meta['receive_offers'] as bool
          : true,
      subscribeNewsletter: meta['subscribe_newsletter'] is bool
          ? meta['subscribe_newsletter'] as bool
          : true,
    );
  }
  String? validate(DateTime now) => fieldErrors(now).values.firstOrNull;

  Map<String, String> fieldErrors(DateTime now) {
    final errors = <String, String>{};
    if (fullName.isEmpty) errors['firstName'] = 'يرجى إدخال الاسم.';
    if (normalizedPhone.isEmpty) {
      errors['phone'] = 'رقم الهاتف إجباري.';
    } else if (!isEgyptianMobile(normalizedPhone)) {
      errors['phone'] = 'أدخل رقم هاتف مصريًا صحيحًا.';
    }
    if (!RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]+$').hasMatch(email.trim())) {
      errors['email'] = 'أدخل بريدًا إلكترونيًا صحيحًا.';
    }
    if (birthDate.isNotEmpty) {
      final date = DateTime.tryParse(birthDate);
      if (date == null ||
          date.year < 1900 ||
          date.isAfter(now) ||
          '${date.year.toString().padLeft(4, '0')}-${date.month.toString().padLeft(2, '0')}-${date.day.toString().padLeft(2, '0')}' !=
              birthDate) {
        errors['birthDate'] = 'أدخل تاريخ ميلاد صحيحًا.';
      }
    }
    if (gender.isNotEmpty && !['male', 'female'].contains(gender)) {
      errors['gender'] = 'راجع اختيار النوع.';
    }
    return errors;
  }

  Map<String, dynamic> get metadata => {
    'full_name': fullName,
    'phone': normalizedPhone,
    'avatar_url': avatarUrl,
    'avatar_removed': avatarUrl == null || avatarUrl!.isEmpty,
    'birth_date': birthDate,
    'gender': gender,
    'has_whatsapp': hasWhatsApp,
    'receive_offers': receiveOffers,
    'subscribe_newsletter': subscribeNewsletter,
  };
}
