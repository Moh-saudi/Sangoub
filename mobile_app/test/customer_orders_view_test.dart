import 'package:flutter/material.dart';
import 'package:sangoub_customer_app/widgets/customer_skeleton.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:intl/date_symbol_data_local.dart';
import 'package:sangoub_customer_app/core/constants/colors.dart';
import 'package:sangoub_customer_app/models/order_model.dart';
import 'package:sangoub_customer_app/widgets/app_image.dart';
import 'package:sangoub_customer_app/widgets/customer_orders_view.dart';
import 'bundled_fonts.dart';

OrderModel historyOrder(
  String id, {
  String status = 'received',
  int? rating,
  String method = 'cash',
}) => OrderModel.fromMap({
  'id': id,
  'orderNumber': id,
  'status': status,
  'customerRating': rating,
  'customer_id': 'test-owner',
  'payment_method': method,
  'payment_status': 'pending',
  'createdAt': '2026-11-19T09:00:00Z',
  'restaurantName': 'اسم متجر للاختبار',
  'storeIds': ['test-store'],
  'ministry': 'شارع الاختبار',
  'subtotal': 180.5,
  'total': 193.4,
  'items': [
    {
      'product': {'id': 'test-product', 'name': 'قهوة للاختبار', 'price': 30},
      'quantity': 2,
      'extraPrice': 5,
      'selectedOptions': {'الحجم': 'كبير'},
    },
  ],
});

Widget historyApp(Widget child, {double scale = 1}) => MaterialApp(
  home: Directionality(
    textDirection: TextDirection.rtl,
    child: MediaQuery(
      data: MediaQueryData(textScaler: TextScaler.linear(scale)),
      child: Scaffold(body: child),
    ),
  ),
);

void main() {
  setUpAll(() async {
    await initializeDateFormatting('ar_EG');
    await loadBundledTestFonts();
  });

  testWidgets('shows order totals, payment, invoice and an icon for support', (
    tester,
  ) async {
    String? opened;
    var supportOpened = false;
    final order = historyOrder(
      'TEST-100',
      status: 'delivered',
      method: 'geidea',
    );
    await tester.pumpWidget(
      historyApp(
        CustomerOrdersView(
          orders: [order],
          onRefresh: () async {},
          onHome: () {},
          onSupport: () => supportOpened = true,
          onOpenOrder: (o) => opened = o.id,
          onRateOrder: (_, _) {},
          itemImage: (_, _) => 'assets/icons/payment/visa--logo.png',
        ),
      ),
    );
    await tester.pumpAndSettle();
    final support = find.byTooltip('الدعم الفني');
    expect(find.byIcon(Icons.support_agent_rounded), findsOneWidget);
    expect(find.text('الدعم الفني'), findsNothing);
    expect(tester.getSize(support), const Size.square(48));
    await tester.tap(support);
    expect(supportOpened, isTrue);
    expect(find.text('193.4 ج.م'), findsOneWidget);
    expect(find.text('70 ج.م'), findsNothing);
    expect(find.text('شارع الاختبار'), findsNothing);
    expect(find.text('بطاقة بنكية'), findsOneWidget);
    expect(find.textContaining('(مدفوع)'), findsNothing);
    expect(
      find.byWidgetPredicate(
        (w) =>
            w is AppImage &&
            w.urlOrPath == 'assets/icons/payment/visa--logo.png',
      ),
      findsNothing,
    );
    expect(find.text('تفاصيل الفاتورة'), findsNothing);
    expect(find.text('تتبع الطلب'), findsNothing);
    await tester.ensureVisible(find.text('#TEST-100'));
    await tester.tap(find.text('#TEST-100'));
    expect(opened, 'TEST-100');
    expect(find.text('إعادة الطلب'), findsNothing);
    expect(tester.takeException(), isNull);
  });

  testWidgets('completed orders occupy less space and keep rating visible', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(720, 1600);
    tester.view.devicePixelRatio = 2;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    await tester.pumpWidget(
      historyApp(
        CustomerOrdersView(
          orders: [
            historyOrder('COMPLETED', status: 'delivered'),
            historyOrder('ACTIVE'),
          ],
          onRefresh: () async {},
          onHome: () {},
          onSupport: () {},
          onOpenOrder: (_) {},
          onRateOrder: (_, _) {},
        ),
      ),
    );
    await tester.pumpAndSettle();
    final completed = find.byKey(const ValueKey('COMPLETED'));
    final active = find.byKey(const ValueKey('ACTIVE'));
    expect(
      tester.getTopLeft(active).dy,
      lessThan(tester.getTopLeft(completed).dy),
    );
    expect(
      tester.getSize(completed).height,
      lessThan(tester.getSize(active).height),
    );
    expect(
      find.descendant(of: completed, matching: find.text('قيّم طلبك')),
      findsOneWidget,
    );
    expect(
      find.descendant(
        of: active,
        matching: find.textContaining('قهوة للاختبار'),
      ),
      findsOneWidget,
    );
  });

  testWidgets(
    'search matches the item, destination and order number and can be cleared',
    (tester) async {
      final orders = [
        historyOrder('TEST-100'),
        OrderModel.fromMap({
          'id': 'TEST-200',
          'orderNumber': 'TEST-200',
          'ministry': 'شارع آخر',
          'status': 'received',
        }),
      ];
      await tester.pumpWidget(
        historyApp(
          CustomerOrdersView(
            orders: orders,
            onRefresh: () async {},
            onHome: () {},
            onSupport: () {},
            onOpenOrder: (_) {},
            onRateOrder: (_, _) {},
          ),
        ),
      );
      await tester.pumpAndSettle();
      for (final query in ['قهوة', 'شارع الاختبار', 'TEST-100', '#TEST-١٠٠']) {
        await tester.enterText(find.byType(TextField), query);
        await tester.pumpAndSettle();
        expect(find.byKey(const ValueKey('TEST-100')), findsOneWidget);
        expect(find.byKey(const ValueKey('TEST-200')), findsNothing);
      }
      await tester.enterText(find.byType(TextField), 'غير موجود');
      await tester.pumpAndSettle();
      expect(find.text('لا توجد طلبات تطابق بحثك'), findsOneWidget);
      await tester.tap(find.byTooltip('مسح البحث'));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('TEST-100')), findsOneWidget);
    },
  );

  testWidgets(
    'rating controls are locked while saving and success is driven by saved data',
    (tester) async {
      int? chosen;
      var opened = false;
      Widget view({bool saving = false, int? rating}) => historyApp(
        CustomerOrdersView(
          orders: [
            historyOrder('TEST-100', status: 'delivered', rating: rating),
          ],
          savingRatings: saving ? {'TEST-100'} : {},
          onRefresh: () async {},
          onHome: () {},
          onSupport: () {},
          onOpenOrder: (_) => opened = true,
          onRateOrder: (_, star) => chosen = star,
        ),
      );
      await tester.pumpWidget(view());
      await tester.pumpAndSettle();
      expect(find.text('قيّم طلبك'), findsOneWidget);
      expect(
        tester
            .widgetList<Icon>(find.byIcon(Icons.star_rounded))
            .map((star) => star.color),
        List.filled(5, AppColors.textMuted),
      );
      await tester.ensureVisible(find.byTooltip('تقييم 5 نجوم من 5'));
      await tester.tap(find.byTooltip('تقييم 5 نجوم من 5'));
      expect(chosen, 5);
      expect(opened, isFalse);
      await tester.pumpWidget(view(saving: true));
      await tester.pumpAndSettle();
      final star = tester.widget<IconButton>(
        find.byWidgetPredicate(
          (w) => w is IconButton && w.tooltip == 'تقييم 5 نجوم من 5',
        ),
      );
      expect(star.onPressed, isNull);
      expect(find.text('جارٍ حفظ التقييم…'), findsOneWidget);
      expect(find.text('تقييمك 5/5'), findsNothing);
      await tester.pumpWidget(view(rating: 4));
      await tester.pumpAndSettle();
      expect(find.text('تقييمك 4/5'), findsOneWidget);
      final icons = tester.widgetList<Icon>(find.byIcon(Icons.star_rounded));
      expect(icons.map((star) => star.color), [
        ...List.filled(4, AppColors.accentGold),
        AppColors.textMuted,
      ]);
      expect(find.byIcon(Icons.star_border_rounded), findsNothing);
    },
  );

  testWidgets(
    'loading, failure and guest empty states have separate truthful actions',
    (tester) async {
      tester.view.physicalSize = const Size(720, 1600);
      tester.view.devicePixelRatio = 2;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);
      var retries = 0;
      var home = 0;
      var login = 0;
      Widget view({bool loading = false, String? error, bool guest = false}) =>
          historyApp(
            CustomerOrdersView(
              orders: [],
              isLoading: loading,
              errorMessage: error,
              isGuest: guest,
              onRefresh: () async {
                retries++;
              },
              onHome: () => home++,
              onSupport: () {},
              onLogin: () => login++,
              onOpenOrder: (_) {},
              onRateOrder: (_, _) {},
            ),
          );
      await tester.pumpWidget(view(loading: true));
      await tester.pump();
      expect(find.byType(CustomerSkeleton), findsOneWidget);
      expect(find.text('لا توجد طلبات سابقة مسجلة حالياً'), findsNothing);
      await tester.pumpWidget(view(error: 'offline'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('إعادة المحاولة'));
      expect(retries, 1);
      await tester.pumpWidget(view(guest: true));
      await tester.pumpAndSettle();
      final empty = tester.getRect(
        find.byKey(const ValueKey('orders-empty-state')),
      );
      expect(empty.left, closeTo(12, .1));
      expect(empty.right, closeTo(348, .1));
      await tester.tap(find.text('تصفح المتاجر والبدء بالطلب'));
      await tester.tap(find.text('تسجيل الدخول لعرض طلباتي'));
      expect(home, 1);
      expect(login, 1);
    },
  );

  testWidgets(
    'a failed refresh preserves the existing cards with a clear warning',
    (tester) async {
      await tester.pumpWidget(
        historyApp(
          CustomerOrdersView(
            orders: [historyOrder('TEST-100')],
            errorMessage: 'offline',
            onRefresh: () async {},
            onHome: () {},
            onSupport: () {},
            onOpenOrder: (_) {},
            onRateOrder: (_, _) {},
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('TEST-100')), findsOneWidget);
      expect(
        find.text('تعذر تحديث الطلبات. نعرض آخر بيانات متاحة.'),
        findsOneWidget,
      );
      expect(find.text('تعذر تحميل قائمة طلباتك'), findsNothing);
      await tester.enterText(find.byType(TextField), 'بحث غير موجود');
      await tester.pumpAndSettle();
      expect(find.text('لا توجد طلبات تطابق بحثك'), findsOneWidget);
      expect(
        find.text('تعذر تحديث الطلبات. نعرض آخر بيانات متاحة.'),
        findsOneWidget,
      );
    },
  );

  testWidgets('cards fit small phones and enlarged text without overflowing', (
    tester,
  ) async {
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    tester.view.devicePixelRatio = 1;
    for (final size in [
      const Size(320, 640),
      const Size(375, 800),
      const Size(720, 360),
    ]) {
      tester.view.physicalSize = size;
      for (final status in [
        'received',
        'ready',
        'with_courier',
        'delivered',
        'cancelled',
      ]) {
        await tester.pumpWidget(
          historyApp(
            CustomerOrdersView(
              orders: [
                historyOrder(
                  '00000001-0000-4000-8000-000000000001',
                  status: status,
                  rating: 4,
                ),
              ],
              onRefresh: () async {},
              onHome: () {},
              onSupport: () {},
              onOpenOrder: (_) {},
              onRateOrder: (_, _) {},
            ),
            scale: size.width == 320 ? 2 : 1.4,
          ),
        );
        await tester.pumpAndSettle();
        expect(tester.takeException(), isNull, reason: '$size: $status');
      }
    }
  });
}
