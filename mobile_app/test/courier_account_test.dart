import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:sangoub_customer_app/core/services/courier_service.dart';
import 'package:sangoub_customer_app/screens/courier/courier_account_card.dart';

import 'bundled_fonts.dart';

CourierService _service(int status, Map<String, dynamic> reply) =>
    CourierService(
      token: () async => 'token',
      client: MockClient(
        (request) async => http.Response.bytes(
          utf8.encode(jsonEncode(reply)),
          status,
          headers: {'content-type': 'application/json; charset=utf-8'},
        ),
      ),
    );

Future<void> _show(WidgetTester tester, CourierService service) async {
  await tester.pumpWidget(
    MaterialApp(
      home: Directionality(
        textDirection: TextDirection.rtl,
        child: Scaffold(body: CourierAccountCard(service: service)),
      ),
    ),
  );
  await tester.pumpAndSettle();
}

void main() {
  // Fonts that finish loading after a test ends would fail it.
  setUpAll(loadBundledTestFonts);

  testWidgets('a courier holding cash over the limit sees what he owes and why '
      'requests stopped', (tester) async {
    await _show(
      tester,
      _service(200, {
        'balance': -1624.5,
        'cashHeld': 1624.5,
        'commissionPercent': 12.5,
        'cashLimit': 1500,
        'blocked': true,
        'entries': [
          {
            'kind': 'trip',
            'orderNumber': 'SNG-1',
            'deliveryFee': 25,
            'commission': 3.75,
            'tip': 5,
            'cashCollected': 125,
            'amount': -98.75,
            'createdAt': '2026-12-30T15:20:00Z',
          },
        ],
      }),
    );
    expect(find.textContaining('عليك لسنجوب'), findsOneWidget);
    expect(
      find.byKey(const ValueKey('courier-account-blocked')),
      findsOneWidget,
    );
    expect(find.textContaining('12.50%'), findsOneWidget);
    expect(find.textContaining('#SNG-1'), findsOneWidget);
  });

  testWidgets('money owed to the courier reads as his', (tester) async {
    await _show(
      tester,
      _service(200, {
        'balance': 21.25,
        'cashHeld': 0,
        'commissionPercent': 0,
        'cashLimit': 0,
        'blocked': false,
        'entries': [],
      }),
    );
    expect(find.textContaining('لك عند سنجوب'), findsOneWidget);
    expect(find.byKey(const ValueKey('courier-account-blocked')), findsNothing);
  });

  testWidgets('a store courier, refused by the server, sees no card', (
    tester,
  ) async {
    await _show(tester, _service(403, {'error': 'حسابك مع المتجر'}));
    expect(find.byKey(const ValueKey('courier-account-balance')), findsNothing);
  });
}
