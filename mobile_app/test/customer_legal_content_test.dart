import 'dart:convert';
import 'dart:io';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sangoub_customer_app/core/theme/app_theme.dart';
import 'package:sangoub_customer_app/screens/profile/customer_legal_screen.dart';
import 'bundled_fonts.dart';

void main() {
  setUpAll(loadBundledTestFonts);
  final pages =
      jsonDecode(
            File('assets/content/customer-legal.json').readAsStringSync(),
          )['pages']
          as Map;
  for (final entry in pages.entries) {
    testWidgets(
      'complete web ${entry.key} content renders natively at narrow width',
      (tester) async {
        tester.view.physicalSize = const Size(320, 800);
        tester.view.devicePixelRatio = 1;
        addTearDown(tester.view.resetPhysicalSize);
        addTearDown(tester.view.resetDevicePixelRatio);
        await tester.pumpWidget(
          MaterialApp(
            theme: AppTheme.lightTheme,
            home: Directionality(
              textDirection: TextDirection.rtl,
              child: Scaffold(
                body: SingleChildScrollView(
                  child: CustomerLegalBody(
                    node: Map<String, dynamic>.from(entry.value as Map),
                  ),
                ),
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();
        expect(tester.takeException(), isNull);
        expect(
          find.text(
            {
              'terms': 'الشروط والأحكام لمنصة وتطبيق سنجوب',
              'privacy': 'سياسة الخصوصية وحماية البيانات',
              'careers': 'انضم إلى فريق سنجوب',
            }[entry.key]!,
            findRichText: true,
          ),
          findsOneWidget,
        );
        expect(find.byType(Text), findsWidgets);
      },
    );
  }
}
