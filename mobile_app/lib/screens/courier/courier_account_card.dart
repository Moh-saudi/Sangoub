import 'package:flutter/material.dart';

import '../../core/services/courier_service.dart';
import '../../design/design.dart';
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
  const CourierAccountCard({
    super.key,
    required this.service,
    this.refreshKey,
    this.dock,
  });

  final CourierService service;

  /// Changes when the tab is refreshed, so the account loads again.
  final Object? refreshKey;

  /// The sections of the app, which stay at the bottom of a page opened
  /// above this one too.
  final WidgetBuilder? dock;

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
        padding: const EdgeInsets.only(bottom: Gap.l),
        child: _AccountSummary(account: account, dock: widget.dock),
      );
    },
  );
}

class _AccountSummary extends StatelessWidget {
  const _AccountSummary({required this.account, this.dock});

  final CourierAccount account;
  final WidgetBuilder? dock;

  @override
  Widget build(BuildContext context) {
    final owes = account.balance < -0.004;
    final owed = account.balance > 0.004;
    final headline = owes
        ? 'عليك لسنجوب ${courierMoney(-account.balance)}'
        : owed
        ? 'لك عند سنجوب ${courierMoney(account.balance)}'
        : 'لا توجد مستحقات';
    final color = owes
        ? Palette.warning
        : owed
        ? Palette.success
        : Palette.ink;
    return CourierSection(
      title: 'حسابي مع سنجوب',
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(
            headline,
            key: const ValueKey('courier-account-balance'),
            style: context.type.page(color: color),
          ),
          const SizedBox(height: Gap.xs),
          Text(_explain(account), style: context.type.note()),
          if (account.blocked) ...[
            const SizedBox(height: Gap.m),
            AppNote.warning(
              'توقفت الطلبات الجديدة لأن النقد الذي بحوزتك تجاوز '
              '${courierMoney(account.cashLimit)}. سدّد لسنجوب عبر فودافون كاش '
              'أو إنستاباي ثم تواصل مع الدعم لتعود الطلبات.',
              key: const ValueKey('courier-account-blocked'),
            ),
          ],
          if (account.entries.isNotEmpty) ...[
            const SizedBox(height: Gap.m),
            const Divider(height: 1, color: Palette.line),
            for (final entry in account.entries.take(3))
              _EntryRow(entry: entry),
            if (account.entries.length > 3)
              AppButton.quiet(
                'جميع المعاملات',
                onPressed: () => Navigator.of(context).push(
                  MaterialPageRoute<void>(
                    builder: (_) => _AccountEntriesScreen(
                      entries: account.entries,
                      dock: dock,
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
        ? 'عمولة سنجوب ${courierAmount(account.commissionPercent)}% من رسوم التوصيل، والإكرامية لك بالكامل. '
        : 'رسوم التوصيل والإكرامية لك بالكامل. ';
    return '$commission'
        'في الطلبات النقدية تحصّل المبلغ نيابة عن سنجوب، وفي الطلبات المدفوعة إلكترونيًا يضيف سنجوب مستحقاتك إلى حسابك.';
  }
}

class _EntryRow extends StatelessWidget {
  const _EntryRow({required this.entry});

  final CourierLedgerEntry entry;

  @override
  Widget build(BuildContext context) {
    final trip = entry.kind == 'trip';
    final title = trip
        ? 'طلب ${courierOrderNumber(entry.orderNumber ?? '-')}'
        : 'تسوية ${_methods[entry.method] ?? ''}'.trim();
    final details = trip
        ? [
            'توصيل ${courierAmount(entry.deliveryFee)}',
            if (entry.commission > 0)
              'عمولة ${courierAmount(entry.commission)}',
            if (entry.tip > 0) 'إكرامية ${courierAmount(entry.tip)}',
            entry.cashCollected > 0
                ? 'تحصيل نقدي ${courierAmount(entry.cashCollected)}'
                : 'مدفوع إلكترونيًا',
          ].join('، ')
        : (entry.note ?? '');
    final positive = entry.amount >= 0;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: Gap.m),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(title, style: context.type.body(strong: true)),
                if (details.isNotEmpty)
                  Text(details, style: context.type.note()),
              ],
            ),
          ),
          const SizedBox(width: Gap.s),
          Text(
            '${positive ? '+' : '-'}${courierAmount(entry.amount.abs())}',
            textDirection: TextDirection.ltr,
            style: context.type.title(
              color: positive ? Palette.success : Palette.warning,
            ),
          ),
        ],
      ),
    );
  }
}

class _AccountEntriesScreen extends StatelessWidget {
  const _AccountEntriesScreen({required this.entries, this.dock});

  final List<CourierLedgerEntry> entries;
  final WidgetBuilder? dock;

  @override
  Widget build(BuildContext context) => DesignScope(
    type: AppType.work,
    child: ColoredBox(
      color: Palette.canvas,
      child: AppSwipe(
        leavesRoute: true,
        onBack: () => Navigator.of(context).pop(),
        child: Scaffold(
          backgroundColor: Palette.canvas,
          appBar: AppBar(
            backgroundColor: Palette.surface,
            surfaceTintColor: Palette.surface,
            automaticallyImplyLeading: false,
            centerTitle: false,
            titleSpacing: 0,
            leading: AppIconButton(
              icon: AppIcons.arrowLeft,
              tooltip: 'رجوع',
              onPressed: () => Navigator.of(context).pop(),
            ),
            title: Text('معاملات حسابي', style: AppType.work.page()),
          ),
          bottomNavigationBar: dock?.call(context),
          body: Builder(
            builder: (context) => ListView.separated(
              padding: appListPadding(context),
              itemCount: entries.length,
              separatorBuilder: (_, _) =>
                  const Divider(height: 1, color: Palette.line),
              itemBuilder: (_, index) => _EntryRow(entry: entries[index]),
            ),
          ),
        ),
      ),
    ),
  );
}
