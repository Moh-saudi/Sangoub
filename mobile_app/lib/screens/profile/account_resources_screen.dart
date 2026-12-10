import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:provider/provider.dart';
import 'package:uuid/uuid.dart';
import '../../core/constants/colors.dart';
import '../../core/services/customer_account_service.dart';
import '../../core/services/sangoub_support.dart';
import '../../models/account_resources.dart';
import '../../models/egyptian_mobile.dart';
import '../../providers/auth_provider.dart';
import '../../widgets/checkout_totals.dart';
import '../../widgets/customer_page_frame.dart';
import '../../widgets/storefront_icon.dart';
import '../../widgets/customer_skeleton.dart';

TextStyle _text(double size, {Color color = AppColors.accountInk}) =>
    GoogleFonts.cairo(
      fontSize: size,
      color: color,
      fontWeight: FontWeight.w700,
    );

Future<void> showCustomerCoupons(
  BuildContext context,
  Future<List<CustomerCoupon>> Function() load,
) => showModalBottomSheet<void>(
  context: context,
  isScrollControlled: true,
  useSafeArea: true,
  showDragHandle: true,
  backgroundColor: Colors.white,
  builder: (_) => _CouponSheet(load: load),
);

class _CouponSheet extends StatefulWidget {
  const _CouponSheet({required this.load});
  final Future<List<CustomerCoupon>> Function() load;
  @override
  State<_CouponSheet> createState() => _CouponSheetState();
}

class _CouponSheetState extends State<_CouponSheet> {
  late Future<List<CustomerCoupon>> _coupons = widget.load();
  String? _copiedCode;
  @override
  Widget build(BuildContext context) => SafeArea(
    child: Padding(
      padding: const EdgeInsets.fromLTRB(20, 0, 20, 20),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Row(
            children: [
              const StorefrontIcon('tag', color: AppColors.primary),
              const SizedBox(width: 8),
              Expanded(child: Text('الكوبونات', style: _text(16))),
              IconButton(
                tooltip: 'إغلاق',
                onPressed: () => Navigator.pop(context),
                icon: const Icon(Icons.close, size: 20),
              ),
            ],
          ),
          const Divider(color: AppColors.accountDivider),
          Flexible(
            child: FutureBuilder<List<CustomerCoupon>>(
              future: _coupons,
              builder: (context, snapshot) {
                if (!snapshot.hasData &&
                    snapshot.connectionState != ConnectionState.done) {
                  return const CustomerSkeleton(
                    layout: CustomerSkeletonLayout.coupons,
                    label: 'جارٍ تحميل الكوبونات…',
                    inline: true,
                  );
                }
                if (snapshot.hasError) {
                  return Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Text('تعذّر تحميل الكوبونات', style: _text(12)),
                      TextButton(
                        onPressed: () {
                          final next = widget.load();
                          setState(() {
                            _coupons = next;
                          });
                        },
                        child: const Text('إعادة المحاولة'),
                      ),
                    ],
                  );
                }
                final coupons = snapshot.data ?? [];
                if (coupons.isEmpty) {
                  return Padding(
                    padding: const EdgeInsets.symmetric(vertical: 32),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        const StorefrontIcon(
                          'tag',
                          size: 36,
                          color: Color(0xFFCBD5E1),
                        ),
                        const SizedBox(height: 8),
                        Text(
                          'لا توجد كوبونات متاحة',
                          style: _text(14),
                          textAlign: TextAlign.center,
                        ),
                      ],
                    ),
                  );
                }
                return ListView.separated(
                  shrinkWrap: true,
                  itemCount: coupons.length,
                  separatorBuilder: (_, _) => const SizedBox(height: 12),
                  itemBuilder: (context, index) {
                    final coupon = coupons[index];
                    return Container(
                      padding: const EdgeInsets.all(14),
                      decoration: BoxDecoration(
                        color: const Color(0xFFECFDF5),
                        border: Border.all(color: const Color(0xFFA7F3D0)),
                        borderRadius: BorderRadius.circular(16),
                      ),
                      child: Row(
                        children: [
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(coupon.title, style: _text(13)),
                                if (coupon.title.trim() != coupon.code)
                                  Text(
                                    coupon.code,
                                    textDirection: TextDirection.ltr,
                                    style: _text(
                                      12,
                                      color: AppColors.primaryDark,
                                    ),
                                  ),
                                Text(
                                  'خصم ${coupon.valueLabel}',
                                  style: _text(
                                    12,
                                    color: const Color(0xFF047857),
                                  ),
                                ),
                                if (coupon.description.isNotEmpty)
                                  Text(
                                    coupon.description,
                                    style: _text(
                                      11,
                                      color: AppColors.accountMuted,
                                    ),
                                  ),
                                if (coupon.minimum > 0)
                                  Text(
                                    'الحد الأدنى ${formatCheckoutMoney(coupon.minimum)}',
                                    style: _text(10),
                                  ),
                              ],
                            ),
                          ),
                          const SizedBox(width: 8),
                          OutlinedButton(
                            style: OutlinedButton.styleFrom(
                              minimumSize: const Size(44, 44),
                              padding: const EdgeInsets.symmetric(
                                horizontal: 8,
                              ),
                            ),
                            onPressed: () async {
                              await Clipboard.setData(
                                ClipboardData(text: coupon.code),
                              );
                              if (mounted) {
                                setState(() => _copiedCode = coupon.code);
                              }
                            },
                            child: Semantics(
                              liveRegion: true,
                              child: Text(
                                _copiedCode == coupon.code
                                    ? 'تم النسخ'
                                    : 'نسخ الكود',
                                style: _text(11, color: AppColors.primaryDark),
                              ),
                            ),
                          ),
                        ],
                      ),
                    );
                  },
                );
              },
            ),
          ),
        ],
      ),
    ),
  );
}

class CustomerCardsScreen extends StatefulWidget {
  const CustomerCardsScreen({super.key, required this.ownerId, this.service});
  final String ownerId;
  final CustomerAccountService? service;
  @override
  State<CustomerCardsScreen> createState() => _CustomerCardsScreenState();
}

class _CustomerCardsScreenState extends State<CustomerCardsScreen> {
  late final _service = widget.service ?? CustomerAccountService();
  List<CustomerSavedCard> _cards = [];
  bool _loading = true, _busy = false, _adding = false;
  String? _error;
  bool get _sameOwner =>
      context.read<AuthProvider>().authenticatedUserId == widget.ownerId;
  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final cards = await _service.cards();
      if (mounted && _sameOwner) setState(() => _cards = cards);
    } catch (_) {
      if (mounted && _sameOwner) {
        setState(() => _error = 'تعذر تحميل البطاقات. أعد المحاولة.');
      }
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _change(Future<void> Function() action) async {
    if (_busy || !_sameOwner) return;
    setState(() => _busy = true);
    try {
      await action();
      if (mounted && _sameOwner) await _load();
    } catch (_) {
      if (mounted && _sameOwner) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('تعذر حفظ التغيير. أعد المحاولة.')),
        );
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  void _add() {
    if (_sameOwner && !_busy) setState(() => _adding = true);
  }

  @override
  Widget build(BuildContext context) {
    final sameOwner =
        context.watch<AuthProvider>().authenticatedUserId == widget.ownerId;
    return CustomerPageFrame(
      title: _adding && sameOwner ? 'إضافة بطاقة' : 'البطاقات البنكية',
      onBack: _adding && sameOwner
          ? () {
              if (!_busy) setState(() => _adding = false);
            }
          : null,
      action: !_adding && sameOwner && !_loading && _cards.isNotEmpty
          ? TextButton(
              onPressed: _busy ? null : _add,
              child: Text('إضافة بطاقة', style: _text(12)),
            )
          : null,
      child: _adding && sameOwner
          ? _AddCardSheet(
              service: _service,
              ownerId: widget.ownerId,
              onBusyChanged: (busy) {
                if (mounted) setState(() => _busy = busy);
              },
              onSaved: (savedAsRequested) {
                setState(() => _adding = false);
                ScaffoldMessenger.of(context).showSnackBar(
                  SnackBar(
                    content: Text(
                      savedAsRequested
                          ? 'تم حفظ البطاقة'
                          : 'تم حفظ البطاقة، وتعذّر تعيينها كافتراضية.',
                    ),
                  ),
                );
                _load();
              },
            )
          : !sameOwner
          ? Center(child: Text('سجّل الدخول لإدارة بطاقاتك.', style: _text(13)))
          : _loading && _cards.isEmpty
          ? const CustomerSkeleton(
              layout: CustomerSkeletonLayout.cards,
              label: 'جارٍ تحميل البطاقات…',
            )
          : _error != null && _cards.isEmpty
          ? Center(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(_error!, style: _text(12)),
                  TextButton(
                    onPressed: _load,
                    child: const Text('إعادة المحاولة'),
                  ),
                ],
              ),
            )
          : RefreshIndicator(
              onRefresh: _load,
              child: ListView(
                padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
                physics: const AlwaysScrollableScrollPhysics(),
                children: [
                  if (_error != null)
                    ListTile(
                      title: Text(_error!, style: _text(12)),
                      trailing: TextButton(
                        onPressed: _load,
                        child: const Text('إعادة المحاولة'),
                      ),
                    ),
                  if (_cards.isEmpty)
                    Padding(
                      padding: const EdgeInsets.symmetric(vertical: 28),
                      child: Text(
                        'لا توجد بطاقات محفوظة',
                        style: _text(14),
                        textAlign: TextAlign.center,
                      ),
                    ),
                  for (final card in _cards)
                    Card(
                      margin: const EdgeInsets.only(bottom: 12),
                      child: Padding(
                        padding: const EdgeInsets.all(16),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              children: [
                                const StorefrontIcon('credit-card'),
                                const SizedBox(width: 10),
                                Expanded(
                                  child: Text(
                                    '${card.brand.toUpperCase()}  •••• ${card.last4}',
                                    textDirection: TextDirection.ltr,
                                    style: _text(14),
                                  ),
                                ),
                                if (card.isDefault)
                                  Text(
                                    'افتراضية',
                                    style: _text(11, color: AppColors.primary),
                                  ),
                              ],
                            ),
                            const SizedBox(height: 8),
                            Text(card.holder, style: _text(12)),
                            Text(
                              '${card.month}/${card.year}',
                              textDirection: TextDirection.ltr,
                              style: _text(11, color: AppColors.accountMuted),
                            ),
                            Wrap(
                              alignment: WrapAlignment.spaceBetween,
                              crossAxisAlignment: WrapCrossAlignment.center,
                              children: [
                                if (!card.isDefault)
                                  TextButton(
                                    onPressed: _busy
                                        ? null
                                        : () => _change(
                                            () => _service.makeDefault(card),
                                          ),
                                    child: const Text('تعيين كافتراضية'),
                                  ),
                                IconButton(
                                  tooltip: 'حذف البطاقة',
                                  onPressed: _busy
                                      ? null
                                      : () async {
                                          final confirmed = await showDialog<bool>(
                                            context: context,
                                            builder: (dialog) => AlertDialog(
                                              title: const Text('حذف البطاقة'),
                                              content: const Text(
                                                'هل أنت متأكد من حذف هذه البطاقة من حسابك؟',
                                              ),
                                              actions: [
                                                TextButton(
                                                  onPressed: () =>
                                                      Navigator.pop(
                                                        dialog,
                                                        false,
                                                      ),
                                                  child: const Text('إلغاء'),
                                                ),
                                                TextButton(
                                                  onPressed: () =>
                                                      Navigator.pop(
                                                        dialog,
                                                        true,
                                                      ),
                                                  child: const Text('حذف'),
                                                ),
                                              ],
                                            ),
                                          );
                                          if (confirmed == true && mounted) {
                                            await _change(
                                              () =>
                                                  _service.removeCard(card.id),
                                            );
                                          }
                                        },
                                  icon: const Icon(
                                    Icons.delete_outline,
                                    color: Colors.red,
                                    size: 20,
                                  ),
                                ),
                              ],
                            ),
                          ],
                        ),
                      ),
                    ),
                  if (_cards.isEmpty)
                    FilledButton.icon(
                      onPressed: _busy ? null : _add,
                      icon: const Icon(Icons.add, size: 18),
                      label: const Text('إضافة بطاقة'),
                    ),
                ],
              ),
            ),
    );
  }
}

class _AddCardSheet extends StatefulWidget {
  const _AddCardSheet({
    required this.service,
    required this.ownerId,
    required this.onSaved,
    required this.onBusyChanged,
  });
  final ValueChanged<bool> onSaved, onBusyChanged;
  final CustomerAccountService service;
  final String ownerId;

  @override
  State<_AddCardSheet> createState() => _AddCardSheetState();
}

class _AddCardSheetState extends State<_AddCardSheet> {
  final _form = GlobalKey<FormState>();
  final _last4 = TextEditingController();
  final _holder = TextEditingController();
  final _month = TextEditingController();
  final _year = TextEditingController();
  String? _brand;
  String? _error;
  bool _default = true;
  bool _busy = false;

  @override
  void dispose() {
    for (final controller in [_last4, _holder, _month, _year]) {
      controller.dispose();
    }
    super.dispose();
  }

  Future<void> _save() async {
    final auth = context.read<AuthProvider>();
    if (_busy ||
        auth.authenticatedUserId != widget.ownerId ||
        !_form.currentState!.validate()) {
      return;
    }
    FocusManager.instance.primaryFocus?.unfocus();
    setState(() {
      _busy = true;
      _error = null;
    });
    final onBusyChanged = widget.onBusyChanged;
    onBusyChanged(true);
    try {
      final savedAsRequested = await widget.service.addCard(
        last4: _last4.text,
        brand: _brand!,
        holder: _holder.text,
        month: _month.text,
        year: _year.text,
        setAsDefault: _default,
      );
      if (mounted && auth.authenticatedUserId == widget.ownerId) {
        widget.onSaved(savedAsRequested);
      }
    } catch (_) {
      if (mounted && auth.authenticatedUserId == widget.ownerId) {
        setState(() => _error = 'تعذّر حفظ البطاقة. حاول مرة أخرى.');
      }
    } finally {
      if (mounted) setState(() => _busy = false);
      onBusyChanged(false);
    }
  }

  InputDecoration _decoration(String label) => InputDecoration(
    labelText: label,
    counterText: '',
    errorMaxLines: 2,
    labelStyle: _text(11, color: AppColors.accountMuted),
    contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 12),
    filled: true,
    fillColor: Colors.white,
    border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
  );

  Widget _field(
    TextEditingController controller,
    String label, {
    required FormFieldValidator<String> validator,
    int? digits,
  }) => TextFormField(
    controller: controller,
    enabled: !_busy,
    keyboardType: digits == null ? TextInputType.name : TextInputType.number,
    textDirection: digits == null ? TextDirection.rtl : TextDirection.ltr,
    textInputAction: TextInputAction.next,
    enableSuggestions: false,
    autocorrect: false,
    maxLength: digits,
    inputFormatters: digits == null
        ? null
        : [FilteringTextInputFormatter.digitsOnly],
    style: _text(13),
    validator: validator,
    decoration: _decoration(label),
  );

  @override
  Widget build(BuildContext context) => ListView(
    keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
    padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
    children: [
      Text(
        'بيانات للتعرّف على البطاقة. للدفع، أدخل بياناتها في صفحة الدفع الآمن.',
        style: _text(12, color: AppColors.accountMuted),
      ),
      const SizedBox(height: 12),
      Form(
        key: _form,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            _field(
              _holder,
              'اسم حامل البطاقة',
              validator: (value) => (value?.trim().length ?? 0) >= 3
                  ? null
                  : 'أدخل اسم حامل البطاقة',
            ),
            const SizedBox(height: 12),
            DropdownButtonFormField<String>(
              initialValue: _brand,
              decoration: _decoration('نوع البطاقة'),
              isExpanded: true,
              items: [
                for (final brand in CustomerSavedCard.brands.entries)
                  DropdownMenuItem(value: brand.key, child: Text(brand.value)),
              ],
              onChanged: _busy ? null : (value) => _brand = value,
              validator: (value) => value == null ? 'اختر نوع البطاقة' : null,
            ),
            const SizedBox(height: 12),
            _field(
              _last4,
              'آخر 4 أرقام',
              digits: 4,
              validator: (value) =>
                  (value?.length ?? 0) == 4 ? null : 'أدخل 4 أرقام',
            ),
            const SizedBox(height: 12),
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Expanded(
                  child: _field(
                    _month,
                    'شهر الانتهاء',
                    digits: 2,
                    validator: (value) =>
                        CustomerSavedCard.validExpiry(
                          value ?? '',
                          _year.text,
                          DateTime.now(),
                        )
                        ? null
                        : 'راجع تاريخ الانتهاء',
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: _field(
                    _year,
                    'سنة الانتهاء',
                    digits: 2,
                    validator: (value) =>
                        (value?.length ?? 0) == 2 ? null : 'أدخل رقمين',
                  ),
                ),
              ],
            ),
            CheckboxListTile(
              contentPadding: EdgeInsets.zero,
              value: _default,
              onChanged: _busy
                  ? null
                  : (value) => setState(() => _default = value ?? false),
              title: Text('تعيين كبطاقة افتراضية', style: _text(12)),
              controlAffinity: ListTileControlAffinity.leading,
            ),
            if (_error case final error?) ...[
              Semantics(
                liveRegion: true,
                child: Text(
                  error,
                  style: _text(12, color: Colors.red.shade800),
                ),
              ),
              const SizedBox(height: 8),
            ],
            FilledButton(
              onPressed: _busy ? null : _save,
              child: Text(_busy ? 'جارٍ الحفظ…' : 'حفظ البطاقة'),
            ),
          ],
        ),
      ),
    ],
  );
}

Future<void> showCustomerPartner(
  BuildContext context, {
  CustomerAccountService? service,
}) => showModalBottomSheet<void>(
  context: context,
  isScrollControlled: true,
  useSafeArea: true,
  isDismissible: false,
  enableDrag: false,
  builder: (_) => _PartnerSheet(service: service ?? CustomerAccountService()),
);

class _PartnerSheet extends StatefulWidget {
  const _PartnerSheet({required this.service});
  final CustomerAccountService service;

  @override
  State<_PartnerSheet> createState() => _PartnerSheetState();
}

class _PartnerSheetState extends State<_PartnerSheet> {
  static const _types = {
    'supermarket': 'سوبر ماركت وبقالة',
    'produce': 'خضار وفواكه',
    'bakery': 'مخبز وحلويات',
    'butchery': 'لحوم ودواجن',
    'restaurant': 'مطعم ووجبات',
    'cafe': 'كافيه ومشروبات',
    'roastery': 'محمصة وعطارة',
    'other': 'نشاط آخر',
  };
  final _form = GlobalKey<FormState>();
  final _fields = {
    for (final key in [
      'businessName',
      'contactName',
      'phone',
      'branchesCount',
      'locationInCapital',
      'notes',
    ])
      key: TextEditingController(text: key == 'branchesCount' ? '1' : ''),
  };
  String _type = 'supermarket';
  String? _requestId;
  Map<String, String>? _sentValues;
  String? _error;
  bool _busy = false;
  bool _success = false;

  @override
  void dispose() {
    for (final controller in _fields.values) {
      controller.dispose();
    }
    super.dispose();
  }

  Future<void> _submit() async {
    if (_busy || !_form.currentState!.validate()) return;
    FocusManager.instance.primaryFocus?.unfocus();
    final values = {
      for (final entry in _fields.entries) entry.key: entry.value.text.trim(),
      'partnerType': _type,
    };
    values['phone'] = normalizeEgyptianMobile(values['phone']!);
    values['branchesCount'] =
        (int.tryParse(latinDigits(values['branchesCount']!)) ?? 1).toString();
    if (!mapEquals(_sentValues, values)) {
      _sentValues = values;
      _requestId = 'partner-${const Uuid().v4()}';
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await widget.service.submitPartner(values, requestId: _requestId);
      if (mounted) setState(() => _success = true);
    } catch (error) {
      if (mounted) {
        setState(
          () => _error = error is PartnerSubmissionException
              ? error.message
              : 'تعذّر إرسال الطلب. حاول مرة أخرى.',
        );
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _followUp() async {
    final opened = await openSangoubSupport(
      'مرحبًا، أود متابعة طلب الشراكة مع سنجوب.',
    );
    if (mounted && !opened) {
      setState(() => _error = 'تعذّر فتح واتساب. حاول مرة أخرى.');
    }
  }

  Widget _field(
    String key,
    String label, {
    required int limit,
    TextInputType? keyboardType,
    String? Function(String?)? validator,
    int lines = 1,
  }) => Padding(
    padding: const EdgeInsets.only(bottom: 12),
    child: TextFormField(
      controller: _fields[key],
      enabled: !_busy,
      keyboardType: keyboardType,
      textInputAction: lines == 1
          ? TextInputAction.next
          : TextInputAction.newline,
      maxLength: limit,
      maxLines: lines,
      decoration: InputDecoration(
        labelText: label,
        counterText: '',
        errorMaxLines: 2,
      ),
      validator: validator,
    ),
  );

  String? _required(String? value) =>
      value?.trim().isNotEmpty == true ? null : 'هذا الحقل مطلوب';

  @override
  Widget build(BuildContext context) => PopScope(
    canPop: !_busy,
    child: SafeArea(
      child: Padding(
        padding: EdgeInsets.only(
          bottom: MediaQuery.viewInsetsOf(context).bottom,
        ),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Padding(
              padding: const EdgeInsetsDirectional.only(start: 16, end: 6),
              child: Row(
                children: [
                  const StorefrontIcon('briefcase', color: AppColors.primary),
                  const SizedBox(width: 8),
                  Expanded(child: Text('طلب شراكة', style: _text(16))),
                  IconButton(
                    tooltip: 'إغلاق طلب الشراكة',
                    onPressed: _busy ? null : () => Navigator.of(context).pop(),
                    icon: const Icon(Icons.close_rounded),
                  ),
                ],
              ),
            ),
            const Divider(height: 1, color: AppColors.accountDivider),
            Flexible(
              child: SingleChildScrollView(
                keyboardDismissBehavior:
                    ScrollViewKeyboardDismissBehavior.onDrag,
                padding: const EdgeInsets.all(16),
                child: Form(
                  key: _form,
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      if (_success) ...[
                        const Icon(
                          Icons.check_circle_outline,
                          color: AppColors.statusDelivered,
                          size: 32,
                        ),
                        const SizedBox(height: 8),
                        Text(
                          'تم استلام طلب الشراكة',
                          textAlign: TextAlign.center,
                          style: _text(15),
                        ),
                        const SizedBox(height: 6),
                        Text(
                          'سيتواصل معك فريق سنجوب.',
                          textAlign: TextAlign.center,
                          style: _text(12),
                        ),
                        const SizedBox(height: 12),
                        OutlinedButton.icon(
                          onPressed: _followUp,
                          icon: const StorefrontIcon('whatsapp', size: 18),
                          label: const Text('المتابعة عبر واتساب'),
                        ),
                      ] else ...[
                        _field(
                          'businessName',
                          'اسم النشاط التجاري',
                          limit: 120,
                          validator: _required,
                        ),
                        DropdownButtonFormField<String>(
                          initialValue: _type,
                          isExpanded: true,
                          decoration: const InputDecoration(
                            labelText: 'نوع النشاط',
                          ),
                          items: [
                            for (final type in _types.entries)
                              DropdownMenuItem(
                                value: type.key,
                                child: Text(type.value, style: _text(12)),
                              ),
                          ],
                          onChanged: _busy
                              ? null
                              : (value) =>
                                    setState(() => _type = value ?? _type),
                        ),
                        const SizedBox(height: 12),
                        _field(
                          'branchesCount',
                          'عدد الفروع',
                          limit: 3,
                          keyboardType: TextInputType.number,
                          validator: (value) {
                            final text = latinDigits(value?.trim() ?? '');
                            if (text.isEmpty) return null;
                            final count = int.tryParse(text);
                            return count == null || count < 1 || count > 100
                                ? 'عدد الفروع من 1 إلى 100'
                                : null;
                          },
                        ),
                        _field(
                          'contactName',
                          'اسم المسؤول',
                          limit: 120,
                          validator: _required,
                        ),
                        _field(
                          'phone',
                          'رقم الهاتف (واتساب)',
                          limit: 30,
                          keyboardType: TextInputType.phone,
                          validator: (value) =>
                              isEgyptianMobile(
                                normalizeEgyptianMobile(value ?? ''),
                              )
                              ? null
                              : 'أدخل رقم هاتف مصريًا صحيحًا',
                        ),
                        _field(
                          'locationInCapital',
                          'عنوان الفرع الرئيسي',
                          limit: 240,
                        ),
                        _field(
                          'notes',
                          'ملاحظات إضافية (اختياري)',
                          limit: 1000,
                          lines: 3,
                        ),
                      ],
                      if (_success && _error != null)
                        Semantics(
                          liveRegion: true,
                          child: Text(
                            _error!,
                            style: _text(12, color: Colors.red.shade800),
                          ),
                        ),
                    ],
                  ),
                ),
              ),
            ),
            if (!_success && MediaQuery.viewInsetsOf(context).bottom == 0)
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 4, 16, 12),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    if (_error case final error?) ...[
                      Semantics(
                        liveRegion: true,
                        child: Text(
                          error,
                          style: _text(12, color: Colors.red.shade800),
                        ),
                      ),
                      const SizedBox(height: 8),
                    ],
                    FilledButton(
                      onPressed: _busy ? null : _submit,
                      child: Text(
                        _busy ? 'جارٍ الإرسال…' : 'إرسال طلب الشراكة',
                      ),
                    ),
                  ],
                ),
              ),
          ],
        ),
      ),
    ),
  );
}
