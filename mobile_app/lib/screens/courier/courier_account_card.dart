import 'package:flutter/material.dart';

import '../../core/services/courier_service.dart';
import 'courier_ui.dart';

/// One movement on the courier's account with Sangoub: a delivered trip or
/// a settlement. A positive amount is owed to the courier; a negative one is
/// cash the courier holds for Sangoub.
class CourierLedgerEntry {
  const CourierLedgerEntry({
    required this.kind,
    required this.amount,
    required this.createdAt,
    this.orderNumber,
    this.deliveryFee = 0,
    this.commission = 0,
    this.tip = 0,
    this.cashCollected = 0,
    this.method,
    this.note,
  });

  factory CourierLedgerEntry.fromMap(Map<String, dynamic> map) =>
      CourierLedgerEntry(
        kind: map['kind'] == 'settlement' ? 'settlement' : 'trip',
        amount: _money(map['amount']),
        createdAt: DateTime.tryParse('${map['createdAt']}')?.toLocal(),
        orderNumber: map['orderNumber']?.toString(),
        deliveryFee: _money(map['deliveryFee']),
        commission: _money(map['commission']),
        tip: _money(map['tip']),
        cashCollected: _money(map['cashCollected']),
        method: map['method']?.toString(),
        note: map['note']?.toString(),
      );

  final String kind;
  final double amount;
  final DateTime? createdAt;
  final String? orderNumber;
  final double deliveryFee;
  final double commission;
  final double tip;
  final double cashCollected;
  final String? method;
  final String? note;
}

/// The courier's account with Sangoub, as the server reports it.
class CourierAccount {
  const CourierAccount({
    required this.balance,
    required this.cashHeld,
    required this.commissionPercent,
    required this.cashLimit,
    required this.blocked,
    required this.entries,
  });

  factory CourierAccount.fromMap(Map<String, dynamic> map) => CourierAccount(
    balance: _money(map['balance']),
    cashHeld: _money(map['cashHeld']),
    commissionPercent: _money(map['commissionPercent']),
    cashLimit: _money(map['cashLimit']),
    blocked: map['blocked'] == true,
    entries: [
      for (final item in (map['entries'] as List? ?? const []))
        if (item is Map)
          CourierLedgerEntry.fromMap(Map<String, dynamic>.from(item)),
    ],
  );

  final double balance;
  final double cashHeld;
  final double commissionPercent;
  final double cashLimit;
  final bool blocked;
  final List<CourierLedgerEntry> entries;
}

double _money(Object? value) {
  final number = value is num ? value.toDouble() : double.tryParse('$value');
  return number == null || !number.isFinite ? 0 : number;
}

const _methods = {
  'cash': 'نقدًا',
  'vodafone_cash': 'فودافون كاش',
  'instapay': 'إنستاباي',
  'bank_transfer': 'تحويل بنكي',
};

/// "حسابي مع سنجوب" on the earnings tab: who owes whom, and the latest
/// movements. Hidden for a store's own courier, who settles with the store.
class CourierAccountCard extends StatefulWidget {
  const CourierAccountCard({super.key, required this.service, this.refreshKey});

  final CourierService service;

  /// Changes when the tab is refreshed, so the account loads again.
  final Object? refreshKey;

  @override
  State<CourierAccountCard> createState() => _CourierAccountCardState();
}

class _CourierAccountCardState extends State<CourierAccountCard> {
  late Future<CourierAccount?> _account = _load();

  Future<CourierAccount?> _load() async {
    try {
      return CourierAccount.fromMap(await widget.service.sangoubAccount());
    } catch (_) {
      return null;
    }
  }

  @override
  void didUpdateWidget(covariant CourierAccountCard oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.refreshKey != widget.refreshKey) _account = _load();
  }

  @override
  Widget build(BuildContext context) => FutureBuilder<CourierAccount?>(
    future: _account,
    builder: (context, snapshot) {
      final account = snapshot.data;
      if (account == null) return const SizedBox.shrink();
      return Padding(
        padding: const EdgeInsets.only(bottom: 14),
        child: _AccountSummary(account: account),
      );
    },
  );
}

class _AccountSummary extends StatelessWidget {
  const _AccountSummary({required this.account});

  final CourierAccount account;

  @override
  Widget build(BuildContext context) {
    final owes = account.balance < -0.004;
    final owed = account.balance > 0.004;
    final headline = owes
        ? 'عليك لسنجوب ${courierMoney(-account.balance)}'
        : owed
        ? 'لك عند سنجوب ${courierMoney(account.balance)}'
        : 'حسابك متسوّي';
    final color = owes
        ? CourierColors.amber
        : owed
        ? CourierColors.green
        : CourierColors.ink;
    return CourierPanel(
      padding: const EdgeInsets.all(16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            'حسابي مع سنجوب',
            style: courierText(
              13,
              weight: FontWeight.w700,
              color: CourierColors.muted,
            ),
          ),
          const SizedBox(height: 4),
          Text(
            headline,
            key: const ValueKey('courier-account-balance'),
            style: courierText(20, weight: FontWeight.w900, color: color),
          ),
          const SizedBox(height: 6),
          Text(
            _explain(account),
            style: courierText(12, color: CourierColors.body, height: 1.6),
          ),
          if (account.blocked) ...[
            const SizedBox(height: 10),
            Container(
              key: const ValueKey('courier-account-blocked'),
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: CourierColors.amberSoft,
                borderRadius: BorderRadius.circular(14),
                border: Border.all(
                  color: CourierColors.amber.withValues(alpha: 0.3),
                ),
              ),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Icon(
                    Icons.pause_circle_rounded,
                    color: CourierColors.amber,
                    size: 20,
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      'الطلبات الجديدة موقوفة عنك لأن الكاش اللي معاك عدّى ${courierMoney(account.cashLimit)}. '
                      'سدّد لسنجوب بفودافون كاش أو إنستاباي وكلّم الدعم، وهترجعلك الطلبات.',
                      style: courierText(
                        12,
                        weight: FontWeight.w700,
                        color: CourierColors.amber,
                        height: 1.6,
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ],
          if (account.entries.isNotEmpty) ...[
            const SizedBox(height: 12),
            const Divider(height: 1, color: CourierColors.line),
            for (final entry in account.entries.take(5))
              _EntryRow(entry: entry),
            if (account.entries.length > 5)
              Align(
                alignment: AlignmentDirectional.centerStart,
                child: TextButton(
                  onPressed: () => Navigator.of(context).push(
                    MaterialPageRoute<void>(
                      builder: (_) =>
                          _AccountEntriesScreen(entries: account.entries),
                    ),
                  ),
                  child: Text(
                    'كل الحركات',
                    style: courierText(
                      13,
                      weight: FontWeight.w800,
                      color: CourierColors.blue,
                    ),
                  ),
                ),
              ),
          ],
        ],
      ),
    );
  }

  static String _explain(CourierAccount account) {
    final commission = account.commissionPercent > 0
        ? 'سنجوب بتاخد ${account.commissionPercent.toStringAsFixed(0)}% من رسوم التوصيل، والبقشيش كله ليك. '
        : 'رسوم التوصيل والبقشيش كلهم ليك. ';
    return '$commission'
        'طلبات الكاش بتحصّل فيها فلوس سنجوب، والطلبات المدفوعة أونلاين سنجوب بتديك فيها حقك.';
  }
}

class _EntryRow extends StatelessWidget {
  const _EntryRow({required this.entry});

  final CourierLedgerEntry entry;

  @override
  Widget build(BuildContext context) {
    final trip = entry.kind == 'trip';
    final title = trip
        ? 'طلب #${entry.orderNumber ?? '-'}'
        : 'تسوية ${_methods[entry.method] ?? ''}'.trim();
    final details = trip
        ? [
            'توصيل ${courierAmount(entry.deliveryFee)}',
            if (entry.commission > 0)
              'عمولة ${courierAmount(entry.commission)}',
            if (entry.tip > 0) 'بقشيش ${courierAmount(entry.tip)}',
            entry.cashCollected > 0
                ? 'حصّلت ${courierAmount(entry.cashCollected)} كاش'
                : 'مدفوع أونلاين',
          ].join('، ')
        : (entry.note ?? '');
    final positive = entry.amount >= 0;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 10),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(title, style: courierText(13, weight: FontWeight.w800)),
                if (details.isNotEmpty)
                  Text(
                    details,
                    style: courierText(
                      11.5,
                      color: CourierColors.muted,
                      height: 1.5,
                    ),
                  ),
              ],
            ),
          ),
          const SizedBox(width: 8),
          Text(
            '${positive ? '+' : '-'}${courierAmount(entry.amount.abs())}',
            textDirection: TextDirection.ltr,
            style: courierText(
              14,
              weight: FontWeight.w900,
              color: positive ? CourierColors.green : CourierColors.amber,
            ),
          ),
        ],
      ),
    );
  }
}

class _AccountEntriesScreen extends StatelessWidget {
  const _AccountEntriesScreen({required this.entries});

  final List<CourierLedgerEntry> entries;

  @override
  Widget build(BuildContext context) => Scaffold(
    backgroundColor: CourierColors.canvas,
    appBar: AppBar(
      title: Text(
        'حركات حسابي',
        style: courierText(16, weight: FontWeight.w800),
      ),
    ),
    body: ListView.separated(
      padding: const EdgeInsets.all(16),
      itemCount: entries.length,
      separatorBuilder: (_, _) =>
          const Divider(height: 1, color: CourierColors.line),
      itemBuilder: (_, index) => _EntryRow(entry: entries[index]),
    ),
  );
}
