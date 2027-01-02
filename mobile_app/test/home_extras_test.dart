import 'dart:io';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:sangoub_customer_app/core/theme/app_theme.dart';
import 'package:sangoub_customer_app/models/store_model.dart';
import 'package:sangoub_customer_app/providers/app_config_provider.dart';
import 'package:sangoub_customer_app/providers/cart_provider.dart';
import 'package:sangoub_customer_app/providers/catalog_provider.dart';
import 'package:sangoub_customer_app/providers/favorites_provider.dart';
import 'package:sangoub_customer_app/screens/client/storefront_home_tab.dart';
import 'package:sangoub_customer_app/widgets/launch_popup.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'bundled_fonts.dart';

String _at(Duration fromNow) =>
    DateTime.now().toUtc().add(fromNow).toIso8601String();

Map<String, dynamic> _notice({
  String id = 'announcement-1',
  String text = 'الدفع نقدًا فقط يوم الجمعة، والتحويل يعود صباح السبت',
  String tone = 'warning',
  String targetType = 'none',
  String targetId = '',
  bool enabled = true,
  Duration starts = const Duration(hours: -1),
  Duration ends = const Duration(hours: 1),
}) => {
  'id': id,
  'enabled': enabled,
  'text': text,
  'tone': tone,
  'targetType': targetType,
  'targetId': targetId,
  'startsAt': _at(starts),
  'endsAt': _at(ends),
};

class _Catalog extends CatalogProvider {
  @override
  Future<void> refresh() async {}

  @override
  List<StoreModel> get stores => const [
    StoreModel(
      id: 'a',
      name: 'فول وفلافل',
      status: 'open',
      deliveryTime: '25 دقيقة',
    ),
    StoreModel(id: 'b', name: 'الشبراوي', status: 'closed'),
    StoreModel(
      id: 'c',
      name: 'سوبر ماركت طيبة للمواد الغذائية',
      status: 'open',
    ),
  ];
}

void main() {
  setUpAll(loadBundledTestFonts);
  setUp(() {
    LaunchPopupMemory.resetRun();
    launchPopupLocation = () async => null;
    SharedPreferences.setMockInitialValues({});
  });

  final opened = <String>[];

  Future<AppConfigProvider> pumpHome(
    WidgetTester tester,
    Map<String, dynamic> content, {
    double text = 1,
  }) async {
    opened.clear();
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = const Size(390, 720);
    addTearDown(tester.view.reset);
    final config = AppConfigProvider(
      loadContent: () async => content,
      loadPopups: (_) async => [],
    );
    await tester.pumpWidget(
      RepaintBoundary(
        key: const ValueKey('shot'),
        child: MultiProvider(
          key: UniqueKey(),
          providers: [
            ChangeNotifierProvider<AppConfigProvider>(create: (_) => config),
            ChangeNotifierProvider<CatalogProvider>(create: (_) => _Catalog()),
            ChangeNotifierProvider(create: (_) => CartProvider()),
            ChangeNotifierProvider(create: (_) => FavoritesProvider()),
          ],
          child: MaterialApp(
            debugShowCheckedModeBanner: false,
            theme: AppTheme.lightTheme,
            builder: (context, child) => MediaQuery(
              data: MediaQuery.of(
                context,
              ).copyWith(textScaler: TextScaler.linear(text)),
              child: Directionality(
                textDirection: TextDirection.rtl,
                child: child!,
              ),
            ),
            home: Scaffold(
              body: StorefrontHomeTab(
                isVisible: true,
                onOpenStore: opened.add,
                onSeeStores: () {},
              ),
            ),
          ),
        ),
      ),
    );
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 600));
    return config;
  }

  Future<void> shoot(WidgetTester tester, String name) async {
    final folder = Platform.environment['HOME_SHOTS'];
    if (folder == null) return;
    await tester.runAsync(() async {
      final boundary = tester.renderObject<RenderRepaintBoundary>(
        find.byKey(const ValueKey('shot')),
      );
      final image = await boundary.toImage(pixelRatio: 2);
      final bytes = await image.toByteData(format: ui.ImageByteFormat.png);
      File('$folder/$name.png')
        ..parent.createSync(recursive: true)
        ..writeAsBytesSync(bytes!.buffer.asUint8List());
    });
  }

  final notice = find.textContaining('الدفع نقدًا فقط');

  testWidgets('the notice shows inside its dates and stays closed', (
    tester,
  ) async {
    await pumpHome(tester, {'announcement': _notice()});
    expect(notice, findsOneWidget);
    await tester.tap(find.byTooltip('إخفاء الإعلان'));
    await tester.pump();
    expect(notice, findsNothing);

    await pumpHome(tester, {'announcement': _notice()});
    expect(notice, findsNothing, reason: 'closed on this phone');
    await pumpHome(tester, {'announcement': _notice(id: 'announcement-2')});
    expect(notice, findsOneWidget, reason: 'the dashboard saved it again');
  });

  testWidgets('no notice before its time, after it, or when switched off', (
    tester,
  ) async {
    for (final hidden in [
      _notice(starts: const Duration(hours: 1), ends: const Duration(hours: 2)),
      _notice(
        starts: const Duration(hours: -2),
        ends: const Duration(hours: -1),
      ),
      _notice(enabled: false),
      _notice(text: ' '),
    ]) {
      final config = await pumpHome(tester, {'announcement': hidden});
      expect(config.announcement, isNull);
      expect(notice, findsNothing);
    }
  });

  testWidgets('a notice that opens a store opens it', (tester) async {
    await pumpHome(tester, {
      'announcement': _notice(targetType: 'store', targetId: 'a'),
    });
    await tester.tap(find.text('افتح المتجر'));
    expect(opened, ['a']);
  });

  testWidgets('the chosen stores show in order, closed ones last', (
    tester,
  ) async {
    await pumpHome(tester, {
      'storeList': {
        'enabled': true,
        'title': 'فطار اليوم',
        'storeIds': ['b', 'c', 'gone', 'a'],
      },
    });
    final list = find.byKey(const ValueKey('home-store-list'));
    expect(find.text('فطار اليوم'), findsOneWidget);
    double place(String name) => tester
        .getTopRight(find.descendant(of: list, matching: find.text(name)))
        .dx;
    expect(
      place('سوبر ماركت طيبة للمواد الغذائية'),
      greaterThan(place('فول وفلافل')),
    );
    expect(place('فول وفلافل'), greaterThan(place('الشبراوي')));
    await tester.tap(
      find.descendant(of: list, matching: find.text('فول وفلافل')),
    );
    expect(opened, ['a']);
  });

  testWidgets('no list when it is off or its stores are gone', (tester) async {
    for (final storeList in [
      {
        'enabled': false,
        'title': 'فطار اليوم',
        'storeIds': ['a'],
      },
      {
        'enabled': true,
        'title': 'فطار اليوم',
        'storeIds': ['gone'],
      },
    ]) {
      await pumpHome(tester, {'storeList': storeList});
      expect(find.text('فطار اليوم'), findsNothing);
    }
  });

  testWidgets('both fit a phone set to large text', (tester) async {
    final storeList = {
      'enabled': true,
      'title': 'فطار اليوم',
      'storeIds': ['a', 'c', 'b'],
    };
    await pumpHome(tester, {});
    await shoot(tester, 'before');
    await pumpHome(tester, {
      'announcement': _notice(),
      'storeList': storeList,
    }, text: 1.35);
    expect(tester.takeException(), isNull);
    await shoot(tester, 'warning-large-text');
    await pumpHome(tester, {
      'announcement': _notice(
        id: 'announcement-3',
        text: 'توصيل مجاني على أول طلب من فول وفلافل حتى نهاية الأسبوع',
        tone: 'offer',
        targetType: 'store',
        targetId: 'a',
      ),
      'storeList': storeList,
    });
    await shoot(tester, 'offer');
  });
}
