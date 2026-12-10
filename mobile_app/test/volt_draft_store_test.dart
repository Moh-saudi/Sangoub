import 'package:flutter_test/flutter_test.dart';
import 'package:sangoub_customer_app/core/services/volt_draft_store.dart';
import 'package:sangoub_customer_app/models/volt_request.dart';
import 'package:shared_preferences/shared_preferences.dart';

const _pickup = VoltPoint(address: 'برج 1', latitude: 30.01, longitude: 31.73);
const _drop = VoltPoint(address: 'مبنى 2', latitude: 30.02, longitude: 31.74);

void main() {
  setUp(() => SharedPreferences.setMockInitialValues({}));

  test('a draft is ready only with two distinct points and a description', () {
    const draft = VoltCourierDraft(
      pickup: _pickup,
      destination: _drop,
      description: 'شنطة',
    );
    expect(draft.readyToSend, isTrue);
    expect(draft.copyWith(description: 'ab').readyToSend, isFalse);
    expect(draft.copyWith(destination: () => _pickup).readyToSend, isFalse);
    expect(draft.copyWith(pickup: () => null).readyToSend, isFalse);
  });

  test('round-trips through JSON and survives corrupt storage', () async {
    final preferences = await SharedPreferences.getInstance();
    final store = VoltDraftStore(preferences);
    const draft = VoltCourierDraft(
      pickup: _pickup,
      destination: _drop,
      description: 'ورق',
      requestId: '3f2b8c1e-9a4d-4e6f-8b2a-1c3d5e7f9a0b',
    );
    await store.write('user-1', draft);
    final restored = store.read('user-1');
    expect(restored.pickup!.address, 'برج 1');
    expect(restored.destination!.longitude, 31.74);
    expect(restored.requestId, draft.requestId);

    await preferences.setString(VoltDraftStore.keyFor('user-2'), '{bad');
    expect(store.read('user-2').hasContent, isFalse);
  });

  test('an empty draft removes the stored key', () async {
    final preferences = await SharedPreferences.getInstance();
    final store = VoltDraftStore(preferences);
    await store.write(null, const VoltCourierDraft(description: 'x'));
    expect(preferences.containsKey(VoltDraftStore.keyFor(null)), isTrue);
    await store.write(null, VoltCourierDraft.empty);
    expect(preferences.containsKey(VoltDraftStore.keyFor(null)), isFalse);
  });

  test('signing in adopts the guest draft once', () async {
    final preferences = await SharedPreferences.getInstance();
    final store = VoltDraftStore(preferences);
    await store.write(null, const VoltCourierDraft(pickup: _pickup));
    final adopted = await store.adoptGuestDraft('user-1');
    expect(adopted.pickup!.address, 'برج 1');
    expect(store.read(null).hasContent, isFalse);
    expect(store.read('user-1').pickup, isNotNull);
  });

  test('works without storage', () async {
    final store = VoltDraftStore(null);
    await store.write('u', const VoltCourierDraft(description: 'x'));
    expect(store.read('u').hasContent, isFalse);
  });
}
