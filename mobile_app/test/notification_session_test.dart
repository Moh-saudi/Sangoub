import 'dart:async';
import 'package:flutter_test/flutter_test.dart';
import 'package:sangoub_customer_app/core/services/notification_chime_gate.dart';
import 'package:sangoub_customer_app/core/services/notification_tap_router.dart';
import 'package:sangoub_customer_app/models/notification_tap.dart';

Future<void> flushNotificationWork() => Future<void>.delayed(Duration.zero);

void main() {
  const privateTap = NotificationTap(
    screen: 'track',
    targetId: 'isolated-order',
    ownerId: 'account-a',
  );

  test(
    'expired-session tap resumes the same order after the correct account signs in',
    () async {
      String? owner;
      final opened = <NotificationTap>[];
      final login = Completer<bool>();
      final router = NotificationTapRouter(
        currentOwner: () => owner,
        signIn: () => login.future,
        navigate: (tap) async => opened.add(tap),
      );
      final pending = router.open(privateTap);
      expect(opened, isEmpty);
      owner = 'account-a';
      login.complete(true);
      expect(await pending, isTrue);
      expect(opened.single.targetId, privateTap.targetId);
    },
  );

  test(
    'an existing different account neither opens the private target nor sees another login prompt',
    () async {
      final router = NotificationTapRouter(
        currentOwner: () => 'account-b',
        signIn: () async => fail('must not replace the signed-in account'),
        navigate: (_) async => fail('foreign private target'),
      );
      expect(await router.open(privateTap), isFalse);
    },
  );

  test(
    'signing in with a different account cannot resume the previous account order',
    () async {
      String? owner;
      final router = NotificationTapRouter(
        currentOwner: () => owner,
        signIn: () async {
          owner = 'account-b';
          return true;
        },
        navigate: (_) async => fail('wrong owner'),
      );
      expect(await router.open(privateTap), isFalse);
    },
  );

  test(
    'cancelled login preserves browsing without opening a protected screen',
    () async {
      final router = NotificationTapRouter(
        currentOwner: () => null,
        signIn: () async => false,
        navigate: (_) async => fail('cancelled login'),
      );
      expect(await router.open(privateTap), isFalse);
    },
  );

  test(
    'public store taps and guest inbox previews do not force authentication',
    () async {
      var opened = 0;
      final router = NotificationTapRouter(
        currentOwner: () => null,
        signIn: () async => fail('guest can browse'),
        navigate: (_) async {
          opened++;
        },
      );
      expect(
        await router.open(
          const NotificationTap(
            screen: 'store',
            targetId: 'isolated-store',
            ownerId: 'account-a',
          ),
        ),
        isTrue,
      );
      expect(await router.open(const NotificationTap(screen: 'inbox')), isTrue);
      expect(opened, 2);
    },
  );

  test(
    'an account-bound inbox tap requests sign-in rather than showing another account inbox',
    () async {
      String? owner;
      final router = NotificationTapRouter(
        currentOwner: () => owner,
        signIn: () async {
          owner = 'account-a';
          return true;
        },
        navigate: (tap) async {
          expect(tap.isInbox, isTrue);
        },
      );
      expect(
        await router.open(
          const NotificationTap(screen: 'inbox', ownerId: 'account-a'),
        ),
        isTrue,
      );
    },
  );

  test(
    'unknown destinations are ignored and generic remote messages open the inbox',
    () async {
      final router = NotificationTapRouter(
        currentOwner: () => null,
        signIn: () async => fail('unknown target'),
        navigate: (_) async => fail('unknown target'),
      );
      expect(
        await router.open(
          const NotificationTap(screen: 'unknown', targetId: 'id'),
        ),
        isFalse,
      );
      expect(NotificationTap.fromData({'screen': 'home'}).isInbox, isTrue);
      expect(NotificationTap.fromData({}).isInbox, isTrue);
    },
  );

  test(
    'a chime waiting for permission cannot restart after cancellation',
    () async {
      final permission = Completer<bool>();
      var played = 0;
      final gate = NotificationChimeGate(
        currentOwner: () => 'account-a',
        permitted: () => permission.future,
        configure: () async {},
        stop: () async {},
        play: () async {
          played++;
        },
      );
      final work = gate.request(ownerId: 'account-a');
      await flushNotificationWork();
      await gate.cancel();
      permission.complete(true);
      await work;
      expect(played, 0);
    },
  );

  test(
    'changing accounts during audio configuration prevents playback',
    () async {
      String? owner = 'account-a';
      final configuring = Completer<void>();
      var played = 0;
      final gate = NotificationChimeGate(
        currentOwner: () => owner,
        permitted: () async => true,
        configure: () => configuring.future,
        stop: () async {},
        play: () async {
          played++;
        },
      );
      final work = gate.request(ownerId: 'account-a');
      await flushNotificationWork();
      owner = 'account-b';
      configuring.complete();
      await work;
      expect(played, 0);
    },
  );

  test(
    'newer notifications supersede pending sound without overlapping playback',
    () async {
      final firstPermission = Completer<bool>();
      var checks = 0;
      var played = 0;
      final gate = NotificationChimeGate(
        currentOwner: () => 'account-a',
        permitted: () {
          checks++;
          return checks == 1 ? firstPermission.future : Future.value(true);
        },
        configure: () async {},
        stop: () async {},
        play: () async {
          played++;
        },
      );
      final first = gate.request(ownerId: 'account-a');
      await flushNotificationWork();
      final second = gate.request(ownerId: 'account-a');
      firstPermission.complete(true);
      await Future.wait([first, second]);
      expect(played, 1);
    },
  );

  test(
    'quiet permission does not play sound and a later allowed request still works',
    () async {
      var allowed = false;
      var played = 0;
      final gate = NotificationChimeGate(
        currentOwner: () => null,
        permitted: () async => allowed,
        configure: () async {},
        stop: () async {},
        play: () async {
          played++;
        },
      );
      await gate.request();
      expect(played, 0);
      allowed = true;
      await gate.request();
      expect(played, 1);
    },
  );

  test(
    'backgrounding during an in-flight native play stops it again when play completes',
    () async {
      var stops = 0;
      final playing = Completer<void>();
      final gate = NotificationChimeGate(
        currentOwner: () => null,
        permitted: () async => true,
        configure: () async {},
        stop: () async {
          stops++;
        },
        play: () => playing.future,
      );
      final work = gate.request();
      await flushNotificationWork();
      await gate.setForeground(false);
      final before = stops;
      playing.complete();
      await work;
      expect(stops, greaterThan(before));
    },
  );
}
