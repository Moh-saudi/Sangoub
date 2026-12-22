import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sangoub_customer_app/core/theme/app_theme.dart';

void main() {
  testWidgets(
    'compact typography reaches pages and dialogs, ignores larger system scaling',
    (tester) async {
      final platform = tester.platformDispatcher;
      platform.textScaleFactorTestValue = 1;
      addTearDown(platform.clearTextScaleFactorTestValue);

      await tester.pumpWidget(
        MaterialApp(
          builder: (context, child) =>
              AppTheme.compactTypography(context, child!),
          home: Scaffold(
            body: Builder(
              builder: (context) => Column(
                children: [
                  const Text('Title', style: TextStyle(fontSize: 28)),
                  const Text('Body', style: TextStyle(fontSize: 12)),
                  const Text('Metadata', style: TextStyle(fontSize: 10)),
                  TextButton(
                    onPressed: () => showDialog<void>(
                      context: context,
                      builder: (_) => const AlertDialog(
                        title: Text(
                          'Dialog title',
                          style: TextStyle(fontSize: 20),
                        ),
                      ),
                    ),
                    child: const Text('Open'),
                  ),
                ],
              ),
            ),
          ),
        ),
      );

      double renderedFontSize(String label) {
        final paragraph = tester.renderObject<RenderParagraph>(
          find.text(label),
        );
        return paragraph.textScaler.scale(paragraph.text.style!.fontSize!);
      }

      expect(renderedFontSize('Title'), closeTo(19.712, 0.01));
      expect(renderedFontSize('Body'), closeTo(10, 0.01));
      expect(renderedFontSize('Metadata'), closeTo(10, 0.01));

      await tester.tap(find.text('Open'));
      await tester.pumpAndSettle();
      expect(renderedFontSize('Dialog title'), closeTo(14.08, 0.01));

      platform.textScaleFactorTestValue = 1.5;
      await tester.pumpAndSettle();
      expect(renderedFontSize('Dialog title'), closeTo(14.08, 0.01));
    },
  );
}
