import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:sangoub_customer_app/models/catalog_category_tree.dart';
import 'package:sangoub_customer_app/widgets/catalog_category_rows.dart';

import 'bundled_fonts.dart';

void main() {
  setUpAll(loadBundledTestFonts);
  setUp(() => GoogleFonts.config.allowRuntimeFetching = false);

  final tree = CatalogCategoryTree([
    (['سناكس', 'شوكولاتة'], 5),
    (['سناكس', 'بسكويت'], 3),
    (['قهوة'], 2),
  ]);

  Widget host(ValueNotifier<List<String>> path) => MaterialApp(
    home: Directionality(
      textDirection: TextDirection.rtl,
      child: Scaffold(
        body: ValueListenableBuilder<List<String>>(
          valueListenable: path,
          builder: (context, value, _) => CatalogCategoryRows(
            tree: tree,
            path: value,
            onSelect: (selected) => path.value = selected,
          ),
        ),
      ),
    ),
  );

  testWidgets('a main category with subcategories opens a second row', (
    tester,
  ) async {
    final path = ValueNotifier<List<String>>(const []);
    await tester.pumpWidget(host(path));

    expect(find.text('الكل (10)'), findsOneWidget);
    expect(find.text('شوكولاتة (5)'), findsNothing);

    await tester.tap(find.text('سناكس'));
    await tester.pump();
    expect(path.value, ['سناكس']);
    expect(find.text('الكل (8)'), findsOneWidget);
    expect(find.text('شوكولاتة (5)'), findsOneWidget);
    expect(find.text('بسكويت (3)'), findsOneWidget);

    await tester.tap(find.text('بسكويت (3)'));
    await tester.pump();
    expect(path.value, ['سناكس', 'بسكويت']);

    await tester.tap(find.text('الكل (8)'));
    await tester.pump();
    expect(path.value, ['سناكس']);

    await tester.tap(find.text('قهوة'));
    await tester.pump();
    expect(path.value, ['قهوة']);
    expect(find.text('شوكولاتة (5)'), findsNothing);
  });
}
