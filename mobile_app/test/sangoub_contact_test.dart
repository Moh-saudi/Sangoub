import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sangoub_customer_app/core/services/sangoub_support.dart';
import 'package:sangoub_customer_app/core/theme/app_theme.dart';
import 'package:sangoub_customer_app/models/order_model.dart';
import 'package:sangoub_customer_app/screens/volt/volt_hub_screen.dart';
import 'package:sangoub_customer_app/widgets/customer_account_view.dart';
import 'package:sangoub_customer_app/widgets/order_tracking_details.dart';
import 'package:sangoub_customer_app/widgets/sangoub_contact.dart';

import 'bundled_fonts.dart';

const _shots = bool.fromEnvironment('VOLT_SHOTS');

void main() {
  // Loading fonts schedules a frame of its own, which a test must not inherit.
  setUpAll(loadBundledTestFonts);

  testWidgets('Sangoub is called or written to, each by its own button', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(320, 568);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    final dialed = <Object?>[];
    const channel = MethodChannel('com.sangoub.customer/courier_contact');
    tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(channel, (
      call,
    ) async {
      dialed.add(call.arguments);
      return false;
    });
    addTearDown(
      () => tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(
        channel,
        null,
      ),
    );
    await tester.pumpWidget(
      MaterialApp(
        home: Directionality(
          textDirection: TextDirection.rtl,
          child: Scaffold(
            body: Builder(
              builder: (context) => TextButton(
                onPressed: () => showSangoubContact(context, 'مرحبًا'),
                child: const Text('open'),
              ),
            ),
          ),
        ),
      ),
    );
    await tester.tap(find.text('open'));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('sangoub-message')), findsOneWidget);
    await tester.tap(find.byKey(const ValueKey('sangoub-call')));
    await tester.pumpAndSettle();
    expect(dialed, ['+201029613338']);
    // A phone that cannot dial is given the number.
    expect(find.text(sangoubSupportFailed), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  final pages = <String, Widget>{
    'tracking': Scaffold(
      body: OrderTrackingDetails(
        order: OrderModel.fromMap(const {
          'id': 'o1',
          'orderNumber': 'SG-2041',
          'status': 'preparing',
          'paymentMethod': 'cash',
          'paymentStatus': 'pending',
          'restaurantName': 'كشري التحرير',
          'subtotal': 70,
          'deliveryFee': 10,
          'total': 80,
          'ministry': 'وزارة الإسكان',
          'items': <Object>[],
        }),
        onClose: () {},
        onRefresh: () {},
        onSupport: () {},
        onSupportCall: () {},
      ),
    ),
    'hub': const VoltHubScreen(),
    'account': Scaffold(
      body: CustomerAccountView(
        user: null,
        unread: 0,
        onLogin: () {},
        onSettings: () {},
        onAccountInfo: () {},
        onOrders: () {},
        onFavorites: () {},
        onNotifications: () {},
        onAddresses: () {},
        onCards: () {},
        onCoupons: () {},
        onSupport: () {},
        onSupportCall: () {},
        onPartner: () {},
        onLogout: () {},
        onAdmin: () {},
      ),
    ),
  };
  for (final MapEntry(key: name, value: page) in pages.entries) {
    for (final (size, scale) in [
      (const Size(390, 844), 1.0),
      (const Size(320, 640), 1.0),
      (const Size(360, 740), 1.6),
    ]) {
      testWidgets('$name has both buttons at ${size.width} x$scale', (
        tester,
      ) async {
        tester.view.physicalSize = size * 2;
        tester.view.devicePixelRatio = 2;
        addTearDown(tester.view.reset);
        await tester.pumpWidget(
          MaterialApp(
            debugShowCheckedModeBanner: false,
            theme: AppTheme.lightTheme,
            builder: (context, child) => MediaQuery(
              data: MediaQuery.of(
                context,
              ).copyWith(textScaler: TextScaler.linear(scale)),
              child: Directionality(
                textDirection: TextDirection.rtl,
                child: child!,
              ),
            ),
            home: page,
          ),
        );
        await tester.pump(const Duration(seconds: 1));
        final call = find.text(name == 'tracking' ? 'اتصال' : 'اتصل بسنجوب');
        await tester.ensureVisible(call);
        await tester.pump(const Duration(seconds: 1));
        expect(call, findsOneWidget);
        expect(
          find.text(switch (name) {
            'account' => 'ابعت رسالة لسنجوب',
            'tracking' => 'واتساب',
            _ => 'رسالة واتساب',
          }),
          findsOneWidget,
        );
        expect(tester.takeException(), isNull);
        if (_shots) {
          await expectLater(
            find.byType(MaterialApp),
            matchesGoldenFile('volt_shots/contact_${name}_$scale.png'),
          );
        }
      });
    }
  }
}
