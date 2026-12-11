import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sangoub_customer_app/providers/customer_shell_controller.dart';

import 'bundled_fonts.dart';

void main() {
  setUpAll(loadBundledTestFonts);

  testWidgets(
    'internal page dock returns to the one root and selects the requested tab',
    (tester) async {
      final controller = CustomerShellController();
      final owner = Object();
      var selected = -1, delivery = 0;
      controller.attach(
        owner,
        select: (index) => selected = index,
        delivery: () async {
          delivery++;
        },
      );
      final key = GlobalKey<NavigatorState>();
      await tester.pumpWidget(
        MaterialApp(
          navigatorKey: key,
          home: const Scaffold(body: Text('root')),
        ),
      );
      key.currentState!.push(
        MaterialPageRoute(
          builder: (context) => Scaffold(
            body: TextButton(
              onPressed: () => controller.select(context, 1),
              child: const Text('stores'),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('stores'));
      await tester.pumpAndSettle();
      expect(selected, 1);
      expect(find.text('root'), findsOneWidget);
      expect(key.currentState!.canPop(), false);
      await controller.openDelivery();
      expect(delivery, 1);
      controller.detach(owner);
      expect(controller.isAttached, false);
    },
  );
  test('disposing an old shell cannot detach its replacement', () async {
    final controller = CustomerShellController();
    final old = Object(), replacement = Object();
    var delivery = 0;
    controller.attach(old, select: (_) {}, delivery: () async {});
    controller.attach(
      replacement,
      select: (_) {},
      delivery: () async {
        delivery++;
      },
    );
    controller.detach(old);
    expect(controller.isAttached, true);
    await controller.openDelivery();
    expect(delivery, 1);
    controller.detach(replacement);
    await controller.openDelivery();
    expect(delivery, 1);
  });
}
