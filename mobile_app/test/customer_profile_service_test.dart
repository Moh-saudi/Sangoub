import 'dart:async';
import 'package:flutter_test/flutter_test.dart';
import 'package:sangoub_customer_app/core/services/customer_profile_service.dart';
import 'package:sangoub_customer_app/models/customer_profile_draft.dart';
import 'package:sangoub_customer_app/models/user_model.dart';

const draft = CustomerProfileDraft(
  firstName: 'اختبار',
  lastName: 'معزول',
  email: 'new@example.test',
  phone: '01012345678',
  birthDate: '2000-02-29',
  gender: 'female',
  hasWhatsApp: false,
  receiveOffers: false,
  subscribeNewsletter: true,
);
void main() {
  test('all optional fields round-trip in Auth metadata without authority', () {
    final model = UserModel(
      id: 'owner',
      name: draft.fullName,
      email: 'stale@example.test',
      phone: draft.phone,
      avatarUrl: 'https://example.test/old.jpg',
    );
    final restored = CustomerProfileDraft.fromAccount(
      model,
      ProfileIdentity(
        id: 'owner',
        email: draft.email,
        metadata: {...draft.metadata, 'role': 'admin'},
      ),
    );
    expect(restored.email, draft.email);
    expect(restored.metadata, draft.metadata);
    expect(restored.avatarUrl, isNull);
    expect(restored.metadata.keys, isNot(contains('role')));
    expect(restored.metadata.keys, isNot(contains('app_metadata')));
  });
  test(
    'strict dates, Egyptian mobile and email are validated before writes',
    () {
      expect(draft.validate(DateTime(2026, 11, 20)), isNull);
      for (final date in [
        '2001-02-29',
        '2027-01-01',
        '1899-01-01',
        '2026-1-1',
      ]) {
        expect(
          CustomerProfileDraft(
            firstName: 'x',
            lastName: '',
            email: draft.email,
            phone: draft.phone,
            birthDate: date,
          ).validate(DateTime(2026, 11, 20)),
          isNotNull,
        );
      }
      expect(
        const CustomerProfileDraft(
          firstName: 'x',
          lastName: '',
          email: 'broken',
          phone: '',
        ).validate(DateTime.now()),
        'رقم الهاتف إجباري.',
      );
    },
  );
  test('pending email never overwrites the confirmed profile email', () async {
    ProfileIdentity identity = const ProfileIdentity(
      id: 'owner',
      email: 'old@example.test',
    );
    final writes = <Map<String, dynamic>>[];
    final service = CustomerProfileService(
      readIdentity: () => identity,
      writeProfile: (owner, value) async {
        expect(owner, 'owner');
        writes.add(value);
      },
      writeIdentity: (metadata, email) async {
        expect(email, draft.email);
        expect(metadata, draft.metadata);
        return identity;
      },
    );
    final result = await service.save(draft);
    expect(result.pendingEmail, draft.email);
    expect(writes.first.containsKey('email'), false);
    expect(writes.last['email'], 'old@example.test');
    expect(writes.toString(), isNot(contains('new@example.test')));
  });
  test(
    'confirmed email is saved and preference errors never report success',
    () async {
      final identity = ProfileIdentity(id: 'owner', email: draft.email);
      var writes = 0;
      final service = CustomerProfileService(
        readIdentity: () => identity,
        writeProfile: (_, _) async {
          writes++;
        },
        writeIdentity: (_, email) async {
          expect(email, isNull);
          throw StateError('offline');
        },
      );
      await expectLater(service.save(draft), throwsStateError);
      expect(writes, 1);
    },
  );
  test(
    'account switch during profile save cannot update replacement identity',
    () async {
      var identity = const ProfileIdentity(
        id: 'owner',
        email: 'old@example.test',
      );
      final pending = Completer<void>();
      var identityWrites = 0;
      final service = CustomerProfileService(
        readIdentity: () => identity,
        writeProfile: (_, _) => pending.future,
        writeIdentity: (_, _) async {
          identityWrites++;
          return identity;
        },
      );
      final result = service.save(draft);
      identity = const ProfileIdentity(
        id: 'replacement',
        email: 'second@example.test',
      );
      pending.complete();
      await expectLater(result, throwsStateError);
      expect(identityWrites, 0);
    },
  );
  test(
    'account switch during identity save cannot contaminate another profile',
    () async {
      var identity = const ProfileIdentity(
        id: 'owner',
        email: 'old@example.test',
      );
      var writes = 0;
      final service = CustomerProfileService(
        readIdentity: () => identity,
        writeProfile: (_, _) async {
          writes++;
        },
        writeIdentity: (_, _) async {
          identity = const ProfileIdentity(
            id: 'replacement',
            email: 'second@example.test',
          );
          return const ProfileIdentity(id: 'owner', email: 'old@example.test');
        },
      );
      await expectLater(service.save(draft), throwsStateError);
      expect(writes, 1);
    },
  );
}
