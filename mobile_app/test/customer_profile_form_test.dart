import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sangoub_customer_app/core/theme/app_theme.dart';
import 'package:sangoub_customer_app/widgets/customer_profile_form.dart';
import 'package:sangoub_customer_app/widgets/customer_settings_view.dart';
import 'bundled_fonts.dart';

void main() {
  setUpAll(loadBundledTestFonts);
  for (final width in [320.0, 360.0, 720.0]) {
    testWidgets(
      'complete web profile form fits ${width}px and supports edits',
      (tester) async {
        tester.view.physicalSize = Size(width, 800);
        tester.view.devicePixelRatio = 1;
        addTearDown(tester.view.resetPhysicalSize);
        addTearDown(tester.view.resetDevicePixelRatio);
        final fields = {
          for (final key in [
            'email',
            'firstName',
            'lastName',
            'phone',
            'birthDate',
          ])
            key: TextEditingController(),
        };
        var whatsApp = true, dates = 0, deletions = 0;
        await tester.pumpWidget(
          MaterialApp(
            theme: AppTheme.lightTheme,
            home: Directionality(
              textDirection: TextDirection.rtl,
              child: Scaffold(
                body: StatefulBuilder(
                  builder: (context, setState) => CustomerProfileForm(
                    controllers: fields,
                    editing: true,
                    busy: false,
                    initial: 'س',
                    gender: '',
                    hasWhatsApp: whatsApp,
                    receiveOffers: true,
                    newsletter: true,
                    onPickAvatar: () {},
                    onRemoveAvatar: () {},
                    onDate: () {
                      dates++;
                    },
                    onGender: (_) {},
                    onWhatsApp: (value) => setState(() => whatsApp = value),
                    onOffers: (_) {},
                    onNewsletter: (_) {},
                    onDelete: () {
                      deletions++;
                    },
                  ),
                ),
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();
        for (final text in [
          'البريد الإلكتروني',
          'الاسم الأول',
          'اسم العائلة',
          'رقم الهاتف (إجباري)',
          'هل عليه واتساب؟',
          'تاريخ الميلاد (اختياري)',
        ]) {
          expect(find.text(text), findsOneWidget);
        }
        await tester.enterText(
          find.byKey(const ValueKey('profile-field-email')),
          'changed@example.test',
        );
        expect(fields['email']!.text, 'changed@example.test');
        await tester.ensureVisible(find.text('هل عليه واتساب؟'));
        await tester.tap(find.text('هل عليه واتساب؟'));
        await tester.pump();
        expect(whatsApp, false);
        await tester.ensureVisible(
          find.byKey(const ValueKey('profile-field-birthDate')),
        );
        await tester.tap(find.byKey(const ValueKey('profile-field-birthDate')));
        await tester.pump();
        expect(dates, 1);
        await tester.ensureVisible(find.text('حذف الحساب'));
        await tester.tap(find.text('حذف الحساب'));
        await tester.pump();
        expect(deletions, 1);
        expect(tester.takeException(), isNull);
        await tester.pumpWidget(const SizedBox());
        for (final controller in fields.values) {
          controller.dispose();
        }
      },
    );
  }
  testWidgets('settings expose concise grouped actions on a narrow screen', (
    tester,
  ) async {
    var cards = 0;
    final invoices = <bool>[];
    tester.view.physicalSize = const Size(320, 720);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.lightTheme,
        home: Scaffold(
          body: MediaQuery(
            data: const MediaQueryData(textScaler: TextScaler.linear(2)),
            child: SingleChildScrollView(
              child: CustomerSettingsView(
                notificationsOn: false,
                invoicesOn: true,
                offersOn: false,
                onAccount: () {},
                onAddresses: () {},
                onCards: () {
                  cards++;
                },
                onNotificationsChanged: (_) {},
                onInvoicesChanged: (on) => invoices.add(on),
                onOffersChanged: (_) {},
                onLogout: () {},
              ),
            ),
          ),
        ),
      ),
    );
    final labels = [
      'بيانات الحساب',
      'عناوين التوصيل',
      'طرق الدفع',
      'إشعارات الطلبات والعروض',
      'الفاتورة على البريد',
      'العروض على البريد',
      'اللغة',
      'الدولة',
      'تسجيل الخروج',
    ];
    final y = labels
        .map((text) => tester.getTopLeft(find.text(text)).dy)
        .toList();
    expect(y, orderedEquals([...y]..sort()));
    await tester.ensureVisible(find.text(labels[2]));
    await tester.tap(find.text(labels[2]));
    expect(cards, 1);
    await tester.ensureVisible(find.text('الفاتورة على البريد'));
    await tester.tap(find.text('الفاتورة على البريد'));
    expect(invoices, [false]);
    expect(tester.widgetList<Switch>(find.byType(Switch)).map((s) => s.value), [
      false,
      true,
      false,
    ]);
    expect(find.text('إضافة بطاقة'), findsNothing);
    expect(find.text('العربية'), findsOneWidget);
    expect(find.text('مصر'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });
}
