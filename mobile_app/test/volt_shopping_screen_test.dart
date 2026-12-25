import 'dart:io';
import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:record/record.dart';
import 'package:sangoub_customer_app/core/services/volt_draft_store.dart';
import 'package:sangoub_customer_app/core/services/volt_list_reader.dart';
import 'package:sangoub_customer_app/core/theme/app_theme.dart';
import 'package:sangoub_customer_app/models/product_model.dart';
import 'package:sangoub_customer_app/models/store_model.dart';
import 'package:sangoub_customer_app/providers/auth_provider.dart';
import 'package:sangoub_customer_app/providers/cart_provider.dart';
import 'package:sangoub_customer_app/providers/catalog_provider.dart';
import 'package:sangoub_customer_app/screens/volt/volt_hub_screen.dart';
import 'package:sangoub_customer_app/screens/volt/volt_shopping_screen.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'bundled_fonts.dart';

/// Set with --dart-define=VOLT_SHOTS=true to write review screenshots.
const _shots = bool.fromEnvironment('VOLT_SHOTS');

class _Guest extends Fake with ChangeNotifier implements AuthProvider {
  @override
  bool get isCourierMode => false;
  @override
  bool get isMerchantAccount => false;

  @override
  String? get authenticatedUserId => null;
}

class _Reader extends VoltListReader {
  _Reader({List<({String text, String intent})>? turns})
    : _turns = turns ?? const [(text: '2 × معكرونة\nسكر\nفول سوداني', intent: 'items')];

  final List<({String text, String intent})> _turns;
  final awaitingFlags = <bool>[];
  final spoken = <({String store, int items, int missing, double total})>[];
  int _turnIndex = 0;

  @override
  Future<({String text, String intent})> readVoiceTurn(
    Uint8List audio, {
    String mimeType = 'audio/mp4',
    bool awaitingConfirmation = false,
  }) async {
    awaitingFlags.add(awaitingConfirmation);
    final turn = _turns[_turnIndex < _turns.length ? _turnIndex : _turns.length - 1];
    _turnIndex++;
    return turn;
  }

  @override
  Future<String> readVoice(
    Uint8List audio, {
    String mimeType = 'audio/mp4',
  }) async => (await readVoiceTurn(audio, mimeType: mimeType)).text;

  @override
  Future<({String text, Uint8List? wav})> speak({
    required String store,
    required int items,
    required int missing,
    required double total,
  }) async {
    spoken.add((store: store, items: items, missing: missing, total: total));
    return (text: 'server', wav: Uint8List.fromList([1, 2, 3]));
  }
}

class _Recorder extends Fake implements AudioRecorder {
  _Recorder(this.path);

  final String path;

  @override
  Future<bool> hasPermission({bool request = true}) async => true;

  @override
  Future<void> start(RecordConfig config, {required String path}) async {}

  @override
  Future<String?> stop() async => path;

  @override
  Future<void> cancel() async {}

  @override
  Future<void> dispose() async {}
}

class _Catalog extends CatalogProvider {
  _Catalog({List<ProductModel>? extraProducts})
    : _extraProducts = extraProducts ?? const [];

  final List<ProductModel> _extraProducts;

  @override
  Future<void> refresh() async {}

  @override
  bool get isLoading => false;

  static const _stores = [
    StoreModel(
      id: 'market',
      name: 'ماركت الحي',
      status: 'open',
      deliveryTime: '30 دقيقة',
      deliveryFee: 15,
    ),
    StoreModel(
      id: 'wahati',
      name: 'الواحاتي',
      status: 'open',
      deliveryTime: '20 دقيقة',
      deliveryFee: 25,
    ),
    StoreModel(id: 'closed', name: 'بقالة مغلقة', status: 'closed'),
  ];

  @override
  List<StoreModel> get stores => _stores;

  @override
  StoreModel? getStoreById(String storeId) =>
      _stores.where((store) => store.id == storeId).firstOrNull;

  @override
  List<ProductModel> get products => [
    const ProductModel(
      id: 'pasta',
      storeId: 'market',
      storeName: 'ماركت الحي',
      name: 'مكرونة ريجينا قلم 400 جم',
      description: '',
      price: 18.5,
      category: 'supermarket',
    ),
    const ProductModel(
      id: 'pasta-closed',
      storeId: 'closed',
      storeName: 'بقالة مغلقة',
      name: 'مكرونة الملكة',
      description: '',
      price: 16,
      category: 'supermarket',
    ),
    const ProductModel(
      id: 'sugar',
      storeId: 'market',
      storeName: 'ماركت الحي',
      name: 'سكر الأسرة 1 كيلو',
      description: '',
      price: 32,
      category: 'supermarket',
    ),
    ..._extraProducts,
  ];
}

Widget _app(
  Widget home,
  CartProvider cart, {
  List<ProductModel>? extraProducts,
}) => MultiProvider(
  providers: [
    ChangeNotifierProvider<AuthProvider>(create: (_) => _Guest()),
    ChangeNotifierProvider<CatalogProvider>(
      create: (_) => _Catalog(extraProducts: extraProducts),
    ),
    ChangeNotifierProvider<CartProvider>.value(value: cart),
  ],
  child: MaterialApp(
    theme: AppTheme.lightTheme,
    locale: const Locale('ar'),
    builder: (context, child) =>
        Directionality(textDirection: TextDirection.rtl, child: child!),
    home: home,
  ),
);

Future<void> _shot(WidgetTester tester, String name) async {
  if (!_shots) return;
  await expectLater(
    find.byType(MaterialApp),
    matchesGoldenFile('volt_shots/$name.png'),
  );
}

void main() {
  setUpAll(loadBundledTestFonts);
  setUp(() => SharedPreferences.setMockInitialValues({}));

  void allowAi() => SharedPreferences.setMockInitialValues({
    'sangoub_ai_reading_allowed_v1': true,
  });

  testWidgets('hub offers the grouped order and the courier trip', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(390, 844) * 3;
    tester.view.devicePixelRatio = 3;
    addTearDown(tester.view.reset);
    await tester.pumpWidget(_app(const VoltHubScreen(), CartProvider()));
    await tester.pumpAndSettle();

    expect(find.text('طلب مجمّع'), findsOneWidget);
    expect(find.text('اطلب مندوب سنجوب'), findsOneWidget);
    await _shot(tester, 'hub');

    await tester.tap(find.byKey(const ValueKey('volt-hub-shopping')));
    await tester.pumpAndSettle();
    expect(find.byType(VoltShoppingScreen), findsOneWidget);
  });

  testWidgets('a typed list is picked from one store and ready to add', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(390, 844) * 3;
    tester.view.devicePixelRatio = 3;
    addTearDown(tester.view.reset);
    final cart = CartProvider();
    await tester.pumpWidget(_app(const VoltShoppingScreen(), cart));
    await tester.pumpAndSettle();
    await _shot(tester, 'shopping_empty');

    expect(find.byKey(const ValueKey('volt-shopping-mic')), findsOneWidget);
    await tester.enterText(
      find.byKey(const ValueKey('volt-shopping-input')),
      '2 × معكرونة\nسكر\nفول سوداني',
    );
    await tester.pump();
    expect(find.byKey(const ValueKey('volt-shopping-send')), findsOneWidget);
    await tester.tap(find.byKey(const ValueKey('volt-shopping-send')));
    await tester.pumpAndSettle();

    // Every line that an open store has is picked without a tap.
    expect(find.text('طلبك من ماركت الحي'), findsOneWidget);
    expect(find.textContaining('2 من 3 أصناف'), findsOneWidget);
    expect(find.textContaining('يوصل خلال 30 دقيقة'), findsOneWidget);
    // 2 × 18.50 + 32 + 4.90 service + 15 delivery.
    expect(find.textContaining('88.9 '), findsOneWidget);
    final add = find.byKey(const ValueKey('volt-shopping-add'));
    expect(tester.widget<FilledButton>(add).onPressed, isNotNull);
    expect(find.textContaining('أضف 2 أصناف إلى السلة'), findsOneWidget);

    await _shot(tester, 'shopping_review');

    // Picked lines are one row; their alternatives open on request and a
    // closed store's product says why it cannot be added.
    expect(find.byKey(const ValueKey('volt-picked-sugar')), findsOneWidget);
    expect(find.text('مغلق الآن'), findsNothing);
    await tester.tap(find.text('البدائل (1)'));
    await tester.pumpAndSettle();
    expect(find.text('مغلق الآن'), findsOneWidget);
    await tester.tap(find.text('مكرونة الملكة'));
    await tester.pump();
    expect(find.textContaining('أضف 2 أصناف إلى السلة'), findsOneWidget);

    // The stepper changes the quantity in place.
    await tester.tap(find.byTooltip('زوّد معكرونة'));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('volt-quantity-معكرونة')), findsOneWidget);
    expect(
      tester
          .widget<Text>(find.byKey(const ValueKey('volt-quantity-معكرونة')))
          .data,
      '3',
    );
    expect(find.textContaining('107.4 '), findsOneWidget);

    // Tapping the picked product leaves that line out.
    await tester.tap(find.byTooltip('شيل سكر الأسرة 1 كيلو من السلة'));
    await tester.pumpAndSettle();
    expect(find.textContaining('أضف 1 صنف إلى السلة'), findsOneWidget);
    expect(find.textContaining('مش هيتضاف للسلة'), findsOneWidget);

    // The missing line goes to a courier instead of a dead end.
    await tester.scrollUntilVisible(
      find.byKey(const ValueKey('volt-shopping-courier')),
      200,
      scrollable: find
          .descendant(
            of: find.byType(ListView).first,
            matching: find.byType(Scrollable),
          )
          .first,
    );
    expect(find.textContaining('مالقيناش «فول سوداني»'), findsOneWidget);
    expect(find.byKey(const ValueKey('volt-shopping-courier')), findsOneWidget);
    await _shot(tester, 'shopping_courier');

    expect(tester.widget<FilledButton>(add).onPressed, isNotNull);
    expect(cart.itemCount, 0);
  });

  testWidgets('a removed line drops out and lines with nothing open go to '
      'the courier', (tester) async {
    tester.view.physicalSize = const Size(390, 844) * 3;
    tester.view.devicePixelRatio = 3;
    addTearDown(tester.view.reset);
    await tester.pumpWidget(
      _app(
        VoltShoppingScreen(
          courierScreen: (_) => const Scaffold(body: Text('courier-trip')),
        ),
        CartProvider(),
      ),
    );
    await tester.pumpAndSettle();
    await tester.enterText(
      find.byKey(const ValueKey('volt-shopping-input')),
      'سكر\nفول سوداني\nشعرية',
    );
    await tester.pump();
    await tester.tap(find.byKey(const ValueKey('volt-shopping-send')));
    await tester.pumpAndSettle();

    await tester.tap(find.byTooltip('شيل سكر من القائمة'));
    await tester.pumpAndSettle();
    expect(find.text('سكر'), findsNothing);
    expect(
      find.text('الأصناف دي مش متاحة في متجر مفتوح دلوقتي'),
      findsOneWidget,
    );

    await tester.tap(find.byKey(const ValueKey('volt-shopping-courier')));
    await tester.pumpAndSettle();
    expect(find.text('courier-trip'), findsOneWidget);
    final preferences = await SharedPreferences.getInstance();
    expect(
      VoltDraftStore(preferences).read(null).description,
      'اشتري: فول سوداني، شعرية',
    );
  });

  testWidgets('a voice list is echoed and answered with the full total', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(390, 844) * 3;
    tester.view.devicePixelRatio = 3;
    addTearDown(tester.view.reset);
    allowAi();
    final audio = File('${Directory.systemTemp.path}/volt_test_voice.m4a');
    await tester.runAsync(() => audio.writeAsBytes([0, 1, 2]));
    final reader = _Reader();
    final played = <Uint8List>[];
    await tester.pumpWidget(
      _app(
        VoltShoppingScreen(
          reader: reader,
          recorder: _Recorder(audio.path),
          playAudio: (wav) async => played.add(wav),
        ),
        CartProvider(),
      ),
    );
    await tester.pumpAndSettle();

    await tester.tap(find.byKey(const ValueKey('volt-shopping-mic')));
    await tester.pumpAndSettle();
    await tester.runAsync(() async {
      await tester.tap(find.byKey(const ValueKey('volt-shopping-stop')));
      await Future<void>.delayed(const Duration(milliseconds: 200));
    });
    await tester.pumpAndSettle();

    expect(find.text('سمعتك تقول:'), findsOneWidget);
    expect(find.byKey(const ValueKey('volt-shopping-reply')), findsOneWidget);
    expect(find.text('مساعد سنجوب الصوتي'), findsOneWidget);
    expect(find.textContaining('أهلاً بك في سنجوب. لقيت لك صنفين من ماركت الحي'), findsOneWidget);
    expect(find.textContaining('شامل التوصيل والخدمة'), findsWidgets);
    expect(find.textContaining('إصدار الفاتورة'), findsWidgets);
    expect(find.byKey(const ValueKey('volt-shopping-confirm-invoice')), findsOneWidget);
    expect(reader.spoken.single.items, 2);
    expect(reader.spoken.single.missing, 1);
    expect(reader.spoken.single.total, closeTo(88.90, .001));
    expect(played, hasLength(1));
    await _shot(tester, 'shopping_voice');

    // Muted, the reply is written only.
    await tester.tap(find.byKey(const ValueKey('volt-shopping-mute')));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('volt-shopping-replay')), findsNothing);
    final preferences = await SharedPreferences.getInstance();
    expect(preferences.getBool('sangoub_volt_voice_muted_v1'), isTrue);
  });

  testWidgets('a recording starts only after the customer allows the AI', (
    tester,
  ) async {
    await tester.pumpWidget(
      _app(
        VoltShoppingScreen(reader: _Reader(), recorder: _Recorder('unused')),
        CartProvider(),
      ),
    );
    await tester.pumpAndSettle();
    final mic = find.byKey(const ValueKey('volt-shopping-mic'));
    final stop = find.byKey(const ValueKey('volt-shopping-stop'));

    await tester.tap(mic);
    await tester.pumpAndSettle();
    expect(find.textContaining('خدمة ذكاء اصطناعي خارجية'), findsOneWidget);
    await tester.tap(find.byKey(const ValueKey('volt-ai-refuse')));
    await tester.pumpAndSettle();
    expect(stop, findsNothing);
    final preferences = await SharedPreferences.getInstance();
    expect(preferences.getBool('sangoub_ai_reading_allowed_v1'), isNull);

    await tester.tap(mic);
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('volt-ai-allow')));
    await tester.pumpAndSettle();
    expect(stop, findsOneWidget);
    expect(preferences.getBool('sangoub_ai_reading_allowed_v1'), isTrue);
    await tester.pumpWidget(const SizedBox());
  });

  testWidgets('voice confirmation matches sandwich alias and opens invoice', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(390, 844) * 3;
    tester.view.devicePixelRatio = 3;
    addTearDown(tester.view.reset);
    allowAi();
    final audio = File('${Directory.systemTemp.path}/volt_test_confirm.m4a');
    await tester.runAsync(() => audio.writeAsBytes([0, 1, 2]));
    final reader = _Reader(
      turns: const [
        (text: '5 × ساندوتش فول', intent: 'items'),
        (text: '', intent: 'confirm'),
      ],
    );
    final cart = CartProvider();
    final played = <Uint8List>[];
    var checkoutOpened = 0;
    await tester.pumpWidget(
      _app(
        VoltShoppingScreen(
          reader: reader,
          recorder: _Recorder(audio.path),
          playAudio: (wav) async => played.add(wav),
          openCheckout: (_) async => checkoutOpened++,
        ),
        cart,
        extraProducts: const [
          ProductModel(
            id: 'ful',
            storeId: 'wahati',
            storeName: 'الواحاتي',
            name: 'سندوتش فول مدمس',
            description: '',
            price: 16.5,
            category: 'سندوتشات',
          ),
        ],
      ),
    );
    await tester.pumpAndSettle();

    // First turn: customer orders "5 ساندوتش فول" (with alef).
    await tester.tap(find.byKey(const ValueKey('volt-shopping-mic')));
    await tester.pumpAndSettle();
    await tester.runAsync(() async {
      await tester.tap(find.byKey(const ValueKey('volt-shopping-stop')));
      await Future<void>.delayed(const Duration(milliseconds: 200));
    });
    await tester.pumpAndSettle();

    expect(reader.awaitingFlags, [false]);
    expect(find.textContaining('لقيت لك صنف واحد من الواحاتي'), findsOneWidget);
    expect(find.byKey(const ValueKey('volt-shopping-confirm-invoice')), findsOneWidget);
    expect(played, hasLength(1));

    // Second turn: customer replies "تمام" -> adds 5 items and opens invoice.
    await tester.runAsync(() => audio.writeAsBytes([0, 1, 2]));
    await tester.tap(find.byKey(const ValueKey('volt-shopping-mic')));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('volt-shopping-stop')), findsOneWidget);
    await tester.runAsync(() async {
      await tester.tap(find.byKey(const ValueKey('volt-shopping-stop')));
      await Future<void>.delayed(const Duration(milliseconds: 200));
    });
    await tester.pumpAndSettle();

    expect(reader.awaitingFlags, [false, true]);
    expect(cart.itemCount, 5);
    expect(cart.items.values.single.productId, 'ful');
    expect(checkoutOpened, 1);
  });

  testWidgets('quantities outside 1 to 99 are refused', (tester) async {
    await tester.pumpWidget(_app(const VoltShoppingScreen(), CartProvider()));
    await tester.pumpAndSettle();
    await tester.enterText(
      find.byKey(const ValueKey('volt-shopping-input')),
      '120 × سكر',
    );
    await tester.pump();
    await tester.tap(find.byKey(const ValueKey('volt-shopping-send')));
    await tester.pump();
    expect(find.text('عدد العبوات لكل صنف من 1 إلى 99.'), findsOneWidget);
  });
}
