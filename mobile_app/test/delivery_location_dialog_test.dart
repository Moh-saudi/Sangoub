import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:sangoub_customer_app/widgets/delivery_location_dialog.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import 'bundled_fonts.dart';

void main() {
  setUpAll(() async {
    await loadBundledTestFonts();
    SharedPreferences.setMockInitialValues({});
    await Supabase.initialize(
      url: 'https://supabase.example.test',
      publishableKey: 'local-test',
      authOptions: const FlutterAuthClientOptions(
        autoRefreshToken: false,
        detectSessionInUri: false,
        persistSession: false,
      ),
      httpClient: MockClient((request) async {
        if (request.url.path.endsWith('/delivery_service_coverage')) {
          return http.Response(
            jsonEncode({
              'config': {
                'strictMode': false,
                'zones': [],
                'outsideMessage': 'خارج نطاق التغطية',
              },
            }),
            200,
            request: request,
            headers: {'content-type': 'application/json'},
          );
        }
        return http.Response(
          '[]',
          200,
          request: request,
          headers: {'content-type': 'application/json'},
        );
      }),
    );
  });

  tearDownAll(() => Supabase.instance.dispose());

  testWidgets('confirming without dragging still returns visible pin coordinates', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(430, 900);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    DeliveryLocation? picked;
    await http.runWithClient(
      () async {
        await tester.pumpWidget(
          MaterialApp(
            home: Scaffold(
              body: Builder(
                builder: (context) => ElevatedButton(
                  onPressed: () async {
                    picked = await showDeliveryLocationDialog(
                      context,
                      address: 'العاصمة الجديدة، القاهرة (12)',
                    );
                  },
                  child: const Text('فتح الخريطة'),
                ),
              ),
            ),
          ),
        );
        await tester.tap(find.text('فتح الخريطة'));
        await tester.pumpAndSettle();

        expect(find.text('اختيار عنوان التوصيل'), findsOneWidget);
        await tester.tap(find.text('اختيار عنوان التوصيل'));
        await tester.pumpAndSettle();

        expect(picked, isNotNull);
        expect(picked!.lat, closeTo(30.025, 0.0001));
        expect(picked!.lng, closeTo(31.725, 0.0001));
        expect(tester.takeException(), isNull);
      },
      () => MockClient(
        (request) async => http.Response('', 200, request: request),
      ),
    );
  });
}
