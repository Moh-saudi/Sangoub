import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sangoub_customer_app/core/theme/app_theme.dart';
import 'package:sangoub_customer_app/models/user_model.dart';
import 'package:sangoub_customer_app/widgets/customer_account_view.dart';
import 'package:sangoub_customer_app/widgets/storefront_bottom_dock.dart';
import 'bundled_fonts.dart';

Widget account({
  UserModel? user,
  int unread = 0,
  double scale = 1,
  VoidCallback? orders,
  VoidCallback? favorites,
  VoidCallback? notifications,
  VoidCallback? support,
  VoidCallback? call,
  VoidCallback? profile,
  VoidCallback? login,
}) => MaterialApp(
  theme: AppTheme.lightTheme,
  home: Directionality(
    textDirection: TextDirection.rtl,
    child: Builder(
      builder: (context) => MediaQuery(
        data: MediaQuery.of(
          context,
        ).copyWith(textScaler: TextScaler.linear(scale)),
        child: Scaffold(
          body: CustomerAccountView(
            user: user,
            unread: unread,
            onLogin: login ?? () {},
            onSettings: () {},
            onAccountInfo: profile ?? () {},
            onOrders: orders ?? () {},
            onFavorites: favorites,
            onNotifications: notifications ?? () {},
            onAddresses: () {},
            onCards: () {},
            onCoupons: () {},
            onSupport: support ?? () {},
            onSupportCall: call ?? () {},
            onPartner: () {},
            onLogout: () {},
            onAdmin: () {},
          ),
          bottomNavigationBar: StorefrontBottomDock(
            currentIndex: 3,
            onSelect: (_) {},
          ),
        ),
      ),
    ),
  ),
);

void main() {
  setUpAll(loadBundledTestFonts);
  final registered = UserModel(
    id: 'unit-user',
    name: 'حساب اختبار معزول',
    email: '',
    phone: '',
    role: UserRole.employee,
  );
  testWidgets(
    'guest sees the website account list in the same order with a login action',
    (tester) async {
      var logins = 0;
      await tester.pumpWidget(account(login: () => logins++));
      await tester.pumpAndSettle();
      expect(find.text('زائر سنجوب الكريم'), findsOneWidget);
      expect(find.text('مزايا حصرية لجميع أفراد العائلة'), findsOneWidget);
      expect(find.text('مفعل تلقائياً لجميع عملاء سنجوب'), findsOneWidget);
      await tester.tap(find.text('تسجيل الدخول / إنشاء حساب'));
      expect(logins, 1);
      expect(find.text('التنبيهات والإشعارات'), findsNothing);
      expect(find.text('تسجيل الخروج من الحساب'), findsNothing);
      final titles = [
        'المكافآت',
        'طلباتك',
        'عناوين التوصيل',
        'البطاقات وطرق الدفع',
        'التحديات',
        'الهدايا والكوبونات',
        'سنجوب بلس',
        'اتصل بسنجوب',
        'ابعت رسالة لسنجوب',
        'عن التطبيق',
        'سجل كتاجر أو شريك',
      ];
      double previous = -1;
      for (final title in titles) {
        final row = find.descendant(
          of: find.byType(CustomerAccountView),
          matching: find.text(title),
        );
        await tester.ensureVisible(row);
        await tester.pumpAndSettle();
        final scroll = tester
            .state<ScrollableState>(find.byType(Scrollable).first)
            .position
            .pixels;
        final position = tester.getTopLeft(row).dy + scroll;
        expect(position, greaterThan(previous));
        previous = position;
      }
      expect(find.text('0 نقطة'), findsOneWidget);
      expect(find.text('قريباً'), findsNWidgets(3));
      expect(tester.takeException(), isNull);
    },
  );
  testWidgets(
    'the registered inbox uses its real count and row callbacks reach the intended flow',
    (tester) async {
      var orders = 0, inbox = 0, favorites = 0, support = 0, profile = 0;
      var calls = 0;
      await tester.pumpWidget(
        account(
          user: registered,
          unread: 3,
          orders: () => orders++,
          favorites: () => favorites++,
          notifications: () => inbox++,
          support: () => support++,
          call: () => calls++,
          profile: () => profile++,
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('3 جديد'), findsOneWidget);
      expect(find.text('مصر - العاصمة الإدارية'), findsOneWidget);
      for (final subtitle in [
        'تحديثات الطلبات والعروض الفورية',
        'إدارة وتعيين البطاقات البنكية المعتمدة',
        'للمشاكل المستعجلة',
        'على واتساب، لو مش مستعجل',
      ]) {
        expect(find.text(subtitle), findsOneWidget);
      }
      await tester.tap(find.text(registered.name));
      await tester.tap(find.text('طلباتك'));
      await tester.ensureVisible(find.text('المفضلة'));
      await tester.tap(find.text('المفضلة'));
      await tester.tap(find.text('التنبيهات والإشعارات'));
      await tester.ensureVisible(find.text('ابعت رسالة لسنجوب'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('ابعت رسالة لسنجوب'));
      expect((support, calls), (1, 0));
      await tester.tap(find.text('اتصل بسنجوب'));
      expect(calls, 1);
      expect(orders, 1);
      expect(favorites, 1);
      expect(inbox, 1);
      expect(support, 1);
      expect(profile, 1);
      expect(tester.takeException(), isNull);
    },
  );
  testWidgets('live card count, active coupon and version replace defaults', (
    tester,
  ) async {
    await tester.pumpWidget(
      MaterialApp(
        home: Directionality(
          textDirection: TextDirection.rtl,
          child: Scaffold(
            body: CustomerAccountView(
              user: registered,
              cardCount: 2,
              couponSummary: 'كود SAVE10 متاح (10%)',
              appVersion: '1.0.3',
              onLogin: () {},
              onSettings: () {},
              onAccountInfo: () {},
              onOrders: () {},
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
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('2 بطاقة'), findsOneWidget);
    expect(find.text('كود SAVE10 متاح (10%)'), findsOneWidget);
    expect(find.text('الإصدار 1.0.3'), findsOneWidget);
    expect(find.text('قريباً'), findsNWidgets(2));
    expect(tester.takeException(), isNull);
  });
  testWidgets(
    'the admin display is role based and changes immediately back to guest',
    (tester) async {
      await tester.pumpWidget(
        account(user: registered.copyWith(role: UserRole.admin)),
      );
      await tester.pumpAndSettle();
      expect(find.text('لوحة الإدارة'), findsOneWidget);
      expect(find.text('مدير النظام'), findsOneWidget);
      expect(find.text('حساب الإدارة المعتمد'), findsOneWidget);
      await tester.pumpWidget(account());
      await tester.pumpAndSettle();
      expect(find.text('لوحة الإدارة'), findsNothing);
      expect(find.text('مدير النظام'), findsNothing);
      expect(find.text(registered.name), findsNothing);
    },
  );
  testWidgets(
    'account and floating navigation fit narrow RTL phones, large text and landscape',
    (tester) async {
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetDevicePixelRatio);
      addTearDown(tester.view.resetPhysicalSize);
      for (final size in [const Size(320, 720), const Size(720, 320)]) {
        tester.view.physicalSize = size;
        await tester.pumpWidget(
          account(user: registered, unread: 12, scale: 2),
        );
        await tester.pumpAndSettle();
        await tester.ensureVisible(find.text('تسجيل الخروج من الحساب'));
        await tester.pumpAndSettle();
        final bar = tester.getRect(
          find.byKey(const ValueKey('storefront-bottom-dock')),
        );
        expect(bar.width, lessThanOrEqualTo(512));
        expect(bar.left, greaterThanOrEqualTo(12));
        expect(bar.right, lessThanOrEqualTo(size.width - 12));
        expect(tester.takeException(), isNull);
      }
    },
  );
  testWidgets(
    'all four floating tabs respond and expose the selected state without moving the bar',
    (tester) async {
      final semantics = tester.ensureSemantics();
      try {
        var selected = 0;
        late StateSetter update;
        await tester.pumpWidget(
          MaterialApp(
            theme: AppTheme.lightTheme,
            home: Directionality(
              textDirection: TextDirection.rtl,
              child: StatefulBuilder(
                builder: (context, setState) {
                  update = setState;
                  return Scaffold(
                    bottomNavigationBar: StorefrontBottomDock(
                      currentIndex: selected,
                      onSelect: (index) => update(() => selected = index),
                    ),
                  );
                },
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();
        final rect = tester.getRect(
          find.byKey(const ValueKey('storefront-bottom-dock')),
        );
        for (var index = 0; index < 4; index++) {
          await tester.tap(find.byKey(ValueKey('storefront-tab-$index')));
          await tester.pumpAndSettle();
          expect(selected, index);
          expect(
            tester.getSemantics(
              find.bySemanticsLabel(StorefrontBottomDock.labels[index]),
            ),
            matchesSemantics(
              label: StorefrontBottomDock.labels[index],
              isButton: true,
              isSelected: true,
              hasSelectedState: true,
              hasTapAction: true,
            ),
          );
          expect(
            tester.getRect(
              find.byKey(const ValueKey('storefront-bottom-dock')),
            ),
            rect,
          );
        }
        expect(tester.takeException(), isNull);
      } finally {
        semantics.dispose();
      }
    },
  );
}
