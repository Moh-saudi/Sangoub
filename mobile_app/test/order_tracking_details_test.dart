import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:sangoub_customer_app/core/services/api_service.dart';
import 'package:sangoub_customer_app/models/order_model.dart';
import 'package:sangoub_customer_app/widgets/checkout_payment_methods.dart';
import 'package:sangoub_customer_app/widgets/order_tracking_details.dart';
import 'package:sangoub_customer_app/widgets/order_transfer_sheet.dart';
import 'bundled_fonts.dart';

OrderModel fixture({
  String status = 'received',
  String method = 'cash',
  String payment = 'pending',
  bool serverCheckout = false,
  bool receipt = false,
  String itemName = 'صنف للاختبار',
}) => OrderModel.fromMap({
  'id': 'test-order',
  'orderNumber': 'TEST-100',
  'status': status,
  'paymentMethod': method,
  'paymentStatus': payment,
  if (serverCheckout) 'client_request_id': 'api-ord-test',
  if (receipt) 'receipt_url': 'receipt-test',
  'restaurantName': 'متجر الاختبار',
  'subtotal': 70,
  'deliveryFee': 10,
  'total': 84.9,
  'ministry': 'عنوان الاختبار',
  'floorNumber': '2',
  'roomNumber': '5',
  'items': [
    {
      'product': {'id': 'test-product', 'name': itemName, 'price': 30},
      'quantity': 2,
      'extraPrice': 5,
      'selectedOptions': {'الحجم': 'كبير'},
    },
  ],
});

Widget app(Widget child, {double scale = 1}) => MaterialApp(
  home: Directionality(
    textDirection: TextDirection.rtl,
    child: MediaQuery(
      data: MediaQueryData(textScaler: TextScaler.linear(scale)),
      child: Scaffold(body: child),
    ),
  ),
);

void main() {
  setUpAll(loadBundledTestFonts);
  setUp(() => GoogleFonts.config.allowRuntimeFetching = false);

  testWidgets('pending card can resume payment without a false paid label', (
    tester,
  ) async {
    var resume = 0;
    Widget details(String payment, {bool busy = false}) => app(
      OrderTrackingDetails(
        order: fixture(method: 'geidea', payment: payment),
        onClose: () {},
        onRefresh: () {},
        onSupport: () {},
        onSupportCall: () {},
        onResumePayment: () => resume++,
        resumingPayment: busy,
      ),
    );
    await tester.pumpWidget(details('pending'));
    await tester.pumpAndSettle();
    expect(find.text('بانتظار تأكيد السداد'), findsOneWidget);
    expect(find.textContaining('خالص السداد'), findsNothing);
    await tester.ensureVisible(find.text('تأكيد الدفع بالبطاقة'));
    await tester.tap(find.text('تأكيد الدفع بالبطاقة'));
    expect(resume, 1);
    await tester.pumpWidget(details('pending', busy: true));
    await tester.pumpAndSettle();
    final button = tester.widget<OutlinedButton>(
      find.widgetWithText(OutlinedButton, 'جارٍ فتح صفحة الدفع...'),
    );
    expect(button.onPressed, isNull);
    await tester.pumpWidget(details('paid'));
    await tester.pumpAndSettle();
    expect(find.text('تأكيد الدفع بالبطاقة'), findsNothing);
    expect(find.text('تم استلام المبلغ إلكترونيًا بنجاح'), findsOneWidget);
    await tester.pumpWidget(details('refund_pending'));
    await tester.pumpAndSettle();
    expect(find.text('جارٍ رد المبلغ'), findsOneWidget);
    expect(find.text('تأكيد الدفع بالبطاقة'), findsNothing);
  });

  testWidgets(
    'unpaid orders can select all four methods and keep validation inline',
    (tester) async {
      final attempts = <String>[];
      Widget details({
        String status = 'received',
        String payment = 'pending',
        String method = 'geidea',
        bool serverCheckout = true,
        bool receipt = false,
      }) => app(
        OrderTrackingDetails(
          order: fixture(
            status: status,
            method: method,
            payment: payment,
            serverCheckout: serverCheckout,
            receipt: receipt,
          ),
          onClose: () {},
          onRefresh: () {},
          onSupport: () {},
          onSupportCall: () {},
          onResumePayment: () {},
          onChangePayment: (method) async {
            attempts.add(method);
            throw const ApiRequestException('جلسة البطاقة لا تزال مفتوحة.');
          },
          loadTransferInfo: () async => (
            instapayHandle: 'sangoub@instapay',
            instapayLink: null,
            walletPhone: '01000000000',
            accountName: null,
          ),
        ),
      );
      await tester.pumpWidget(details());
      await tester.pumpAndSettle();
      final change = find.text('تغيير طريقة الدفع');
      await tester.ensureVisible(change);
      await tester.tap(change);
      await tester.pumpAndSettle();
      expect(find.byType(CheckoutPaymentMethods), findsOneWidget);
      expect(find.text('نقدًا عند الاستلام (كاش)'), findsOneWidget);
      expect(find.text('فودافون كاش ومحافظ'), findsOneWidget);
      expect(find.text('إنستاباي (InstaPay)'), findsOneWidget);
      expect(find.text('بطاقة بنكية (فيزا / ماستر)'), findsOneWidget);
      expect(find.text('تأكيد الدفع بالبطاقة'), findsNothing);
      expect(find.byType(AlertDialog), findsNothing);
      expect(attempts, isEmpty);
      final confirm = find.text('تأكيد طريقة الدفع');
      expect(
        tester
            .widget<FilledButton>(
              find.widgetWithText(FilledButton, 'تأكيد طريقة الدفع'),
            )
            .onPressed,
        isNull,
      );
      final instapay = find.text('إنستاباي (InstaPay)');
      await tester.ensureVisible(instapay);
      await tester.tap(instapay);
      await tester.pumpAndSettle();
      await tester.ensureVisible(confirm);
      await tester.tap(confirm);
      await tester.pumpAndSettle();
      expect(attempts, ['instapay']);
      expect(
        find.text('جارٍ التحقق من نتيجة الدفع السابق. حاول مجددًا بعد قليل.'),
        findsOneWidget,
      );
      expect(find.textContaining('جلسة البطاقة'), findsNothing);
      for (final state in [
        details(payment: 'paid'),
        details(status: 'with_courier'),
        details(method: 'instapay', receipt: true),
        details(serverCheckout: false),
      ]) {
        await tester.pumpWidget(state);
        await tester.pumpAndSettle();
        expect(change, findsNothing);
        expect(confirm, findsNothing);
      }
      await tester.pumpWidget(
        details(method: 'cash', payment: 'cash_on_delivery'),
      );
      await tester.pumpAndSettle();
      await tester.ensureVisible(change);
      await tester.tap(change);
      await tester.pumpAndSettle();
      final card = find.text('بطاقة بنكية (فيزا / ماستر)');
      await tester.ensureVisible(card);
      await tester.tap(card);
      await tester.pumpAndSettle();
      await tester.ensureVisible(confirm);
      await tester.tap(confirm);
      await tester.pumpAndSettle();
      expect(attempts, ['instapay', 'geidea']);
    },
  );

  testWidgets('changing payment hides a transfer method that is not configured', (
    tester,
  ) async {
    await tester.pumpWidget(
      app(
        OrderTrackingDetails(
          order: fixture(method: 'geidea', serverCheckout: true),
          onClose: () {},
          onRefresh: () {},
          onSupport: () {},
          onSupportCall: () {},
          onChangePayment: (_) async {},
          loadTransferInfo: () async => (
            instapayHandle: null,
            instapayLink: null,
            walletPhone: '01000000000',
            accountName: null,
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    final change = find.text('تغيير طريقة الدفع');
    await tester.ensureVisible(change);
    await tester.tap(change);
    await tester.pumpAndSettle();
    expect(find.text('نقدًا عند الاستلام (كاش)'), findsOneWidget);
    expect(find.text('فودافون كاش ومحافظ'), findsOneWidget);
    expect(find.text('إنستاباي (InstaPay)'), findsNothing);
  });

  testWidgets('a saved transfer has an action until it is under review', (
    tester,
  ) async {
    var transfers = 0;
    Widget details(String method, {bool receipt = false, String? payment}) =>
        app(
          OrderTrackingDetails(
            order: fixture(
              status: 'preparing',
              method: method,
              receipt: receipt,
              payment: payment ?? 'pending',
            ),
            onClose: () {},
            onRefresh: () {},
            onSupport: () {},
            onSupportCall: () {},
            onContinueTransfer: () => transfers++,
          ),
        );
    final followUp = find.text('تأكيد الدفع');
    for (final method in ['instapay', 'vodafone_cash']) {
      await tester.pumpWidget(details(method));
      await tester.pumpAndSettle();
      expect(find.text('المتجر يجهز ويغلف أصناف طلبك الآن'), findsOneWidget);
      expect(find.text('بانتظار التحويل'), findsOneWidget);
      await tester.ensureVisible(followUp);
      await tester.tap(followUp);
      expect(find.text('تم استلام المبلغ إلكترونيًا بنجاح'), findsNothing);
    }
    expect(transfers, 2);
    await tester.pumpWidget(details('instapay', receipt: true));
    await tester.pumpAndSettle();
    expect(find.text('التحويل قيد المراجعة'), findsOneWidget);
    expect(followUp, findsNothing);
    await tester.pumpWidget(details('instapay', payment: 'paid'));
    await tester.pumpAndSettle();
    expect(followUp, findsNothing);
  });

  testWidgets('transfer sheet exposes the configured link and receipt picker', (
    tester,
  ) async {
    await tester.pumpWidget(
      app(
        OrderTransferSheet(
          method: 'instapay',
          amount: 148.4,
          load: () async => (
            link: Uri.parse('https://ipn.eg/S/test-store/instapay/'),
            instapayHandle: 'sangoub@instapay',
            walletNumber: null,
          ),
          submit: (_, _) async {},
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('sangoub@instapay'), findsOneWidget);
    expect(find.text('فتح رابط إنستاباي'), findsOneWidget);
    expect(find.text('رفع صورة الإيصال'), findsOneWidget);
    expect(find.text('التواصل لإتمام التحويل'), findsNothing);
    expect(tester.takeException(), isNull);
  });

  testWidgets(
    'transfer sheet distinguishes a failed request from a missing link',
    (tester) async {
      await tester.binding.setSurfaceSize(const Size(320, 520));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      var attempts = 0;
      await tester.pumpWidget(
        app(
          OrderTransferSheet(
            method: 'instapay',
            amount: 148.4,
            load: () async {
              if (++attempts == 1) throw StateError('offline');
              return (link: null, instapayHandle: null, walletNumber: null);
            },
            submit: (_, _) async {},
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('تعذر جلب بيانات الدفع.'), findsOneWidget);
      final retry = find.text('إعادة المحاولة');
      await tester.tap(retry);
      await tester.pumpAndSettle();
      expect(attempts, 2);
      expect(retry, findsNothing);
      expect(find.textContaining('رابط إنستاباي غير متاح'), findsOneWidget);
      expect(find.text('فتح رابط إنستاباي'), findsNothing);
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets(
    'only a supplied valid OTP is displayed during the handover stages',
    (tester) async {
      var retries = 0;
      String? copied;
      final messenger = tester.binding.defaultBinaryMessenger;
      messenger.setMockMethodCallHandler(SystemChannels.platform, (call) async {
        if (call.method == 'Clipboard.setData') {
          copied = (call.arguments as Map)['text'] as String?;
        }
        return null;
      });
      addTearDown(
        () => messenger.setMockMethodCallHandler(SystemChannels.platform, null),
      );
      Widget details(String status, String? otp) => app(
        OrderTrackingDetails(
          order: fixture(status: status),
          otp: otp,
          onClose: () {},
          onRefresh: () {},
          onSupport: () {},
          onSupportCall: () {},
          onRetryOtp: () => retries++,
        ),
      );
      await tester.pumpWidget(details('preparing', null));
      await tester.pumpAndSettle();
      final retry = find.byTooltip('إعادة جلب الرمز');
      await tester.ensureVisible(retry);
      await tester.tap(retry);
      expect(retries, 1);
      await tester.pumpWidget(details('preparing', '3219'));
      await tester.pumpAndSettle();
      expect(find.text('3219'), findsOneWidget);
      final copy = find.byTooltip('نسخ رمز الاستلام');
      await tester.ensureVisible(copy);
      await tester.tap(copy);
      expect(copied, '3219');
      for (final status in ['received', 'delivered', 'cancelled']) {
        await tester.pumpWidget(details(status, '3219'));
        await tester.pumpAndSettle();
        expect(find.text('3219'), findsNothing);
      }
      expect(find.text('تم إلغاء هذا الطلب'), findsOneWidget);
      expect(find.text('أُلغي الطلب قبل تأكيد السداد'), findsOneWidget);
    },
  );

  testWidgets(
    'invoice keeps the item count, store, and quantity in reading order',
    (tester) async {
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);
      tester.view.devicePixelRatio = 1;
      tester.view.physicalSize = const Size(320, 640);
      const itemName = 'اسم صنف عربي طويل يحتاج إلى أكثر من سطر عند تكبير الخط';
      await tester.pumpWidget(
        app(
          OrderTrackingDetails(
            order: fixture(itemName: itemName),
            onClose: () {},
            onRefresh: () {},
            onSupport: () {},
            onSupportCall: () {},
          ),
          scale: 2,
        ),
      );
      await tester.pumpAndSettle();
      final heading = tester.getRect(find.text('تفاصيل الأصناف'));
      final count = tester.getRect(find.text('1'));
      final store = tester.getRect(find.text('متجر الاختبار'));
      final quantity = tester.getRect(find.text('×2'));
      final name = tester.getRect(find.text(itemName));
      expect(count.center.dy, closeTo(heading.center.dy, 4));
      expect(count.right, lessThan(heading.left));
      expect(store.top, greaterThan(heading.bottom));
      expect(name.top, greaterThan(store.bottom));
      expect(quantity.left, greaterThan(name.right));
      expect(find.text('الحجم: كبير'), findsOneWidget);
      expect(find.text('70 ج.م'), findsNWidgets(2));
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets(
    'refresh failures are visible and the map is built only on demand',
    (tester) async {
      var mapBuilds = 0;
      await tester.pumpWidget(
        app(
          OrderTrackingDetails(
            order: fixture(status: 'delivered'),
            refreshError: true,
            onClose: () {},
            onRefresh: () {},
            onSupport: () {},
            onSupportCall: () {},
            mapBuilder: (_) {
              mapBuilds++;
              return const SizedBox(height: 100);
            },
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(
        find.text('تعذر تحديث الحالة. نعرض آخر بيانات متاحة.'),
        findsOneWidget,
      );
      expect(find.text('لم يتم التحصيل بعد'), findsOneWidget);
      expect(mapBuilds, 0);
      await tester.ensureVisible(find.text('مسار التوصيل على الخريطة'));
      await tester.tap(find.text('مسار التوصيل على الخريطة'));
      await tester.pumpAndSettle();
      expect(mapBuilds, greaterThan(0));
    },
  );

  testWidgets(
    'all order states fit small phones, enlarged text and landscape',
    (tester) async {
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
          'preparing',
          'ready',
          'with_courier',
          'delivered',
          'cancelled',
        ]) {
          await tester.pumpWidget(
            app(
              OrderTrackingDetails(
                order: fixture(status: status),
                otp: '3219',
                onClose: () {},
                onRefresh: () {},
                onSupport: () {},
                onSupportCall: () {},
              ),
              scale: size.width == 375 ? 1.4 : 2,
            ),
          );
          await tester.pumpAndSettle();
          expect(tester.takeException(), isNull, reason: '$status on $size');
        }
      }
    },
  );
}
