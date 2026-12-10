import 'dart:async';
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:image_picker/image_picker.dart';
import 'package:provider/provider.dart';
import 'package:record/record.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../../core/constants/colors.dart';
import '../../core/services/api_service.dart';
import '../../core/services/shopping_list_matcher.dart';
import '../../core/services/volt_draft_store.dart';
import '../../core/services/volt_list_reader.dart';
import '../../models/product_model.dart';
import '../../providers/auth_provider.dart';
import '../../providers/cart_provider.dart';
import '../../providers/catalog_provider.dart';
import '../../widgets/app_image.dart';
import '../../widgets/checkout_totals.dart' show formatCheckoutMoney;
import '../client/checkout_invoice_screen.dart';

const _ink = Color(0xFF0F172A);
const _muted = Color(0xFF64748B);
const _line = Color(0xFFE2E8F0);
const _canvas = Color(0xFFF8FAFC);
const _chosen = Color(0xFF08766B);
const _chosenSoft = Color(0xFFE6F4F2);
const _danger = Color(0xFFB42318);

enum _Busy { none, micStarting, recording, transcribing, readingPhoto }

/// "طلب مجمّع": the customer writes, dictates or photographs a shopping list,
/// picks a product for each line from the live catalog and sends the
/// selection to the cart. Mirrors the web `VoltShoppingList`.
class VoltShoppingScreen extends StatefulWidget {
  const VoltShoppingScreen({super.key, this.reader, this.recorder});

  final VoltListReader? reader;
  final AudioRecorder? recorder;

  @override
  State<VoltShoppingScreen> createState() => _VoltShoppingScreenState();
}

class _VoltShoppingScreenState extends State<VoltShoppingScreen> {
  late final VoltListReader _reader = widget.reader ?? VoltListReader();
  AudioRecorder? _recorder;
  final _input = TextEditingController();
  final _inputFocus = FocusNode();
  final _scroll = ScrollController();

  VoltShoppingDraftStore _store = VoltShoppingDraftStore(null);
  VoltShoppingDraft _draft = VoltShoppingDraft.empty;
  String? _ownerId;
  bool _ready = false;

  _Busy _busy = _Busy.none;
  String? _error;
  String? _photoNotice;
  Timer? _recordLimit;
  int _readRequest = 0;

  bool get _isBusy => _busy != _Busy.none;

  @override
  void initState() {
    super.initState();
    _input.addListener(_onInput);
    unawaited(_start());
  }

  Future<void> _start() async {
    SharedPreferences? preferences;
    try {
      preferences = await SharedPreferences.getInstance();
    } catch (_) {
      // The list still works for this visit without a saved draft.
    }
    if (!mounted) return;
    _store = VoltShoppingDraftStore(preferences);
    await _switchOwner(context.read<AuthProvider>().authenticatedUserId);
    if (mounted) setState(() => _ready = true);
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final owner = Provider.of<AuthProvider>(context).authenticatedUserId;
    if (_ready && owner != _ownerId) unawaited(_switchOwner(owner));
  }

  Future<void> _switchOwner(String? owner) async {
    _ownerId = owner;
    final draft = owner == null
        ? _store.read(null)
        : await _store.adoptGuestDraft(owner);
    if (!mounted || owner != _ownerId) return;
    setState(() => _draft = draft);
    _syncInput();
  }

  @override
  void dispose() {
    _readRequest++;
    _recordLimit?.cancel();
    final recorder = _recorder;
    if (recorder != null) unawaited(recorder.dispose());
    _input.removeListener(_onInput);
    _input.dispose();
    _inputFocus.dispose();
    _scroll.dispose();
    super.dispose();
  }

  // ── Draft ──────────────────────────────────────────────────────────────

  void _update(VoltShoppingDraft next) {
    setState(() => _draft = next);
    unawaited(_store.write(_ownerId, next));
  }

  /// While composing, the field holds the whole list; while reviewing, it
  /// holds the next line to add.
  void _syncInput() {
    final text = _draft.reviewing ? '' : _draft.text;
    if (_input.text != text) {
      _input.value = TextEditingValue(
        text: text,
        selection: TextSelection.collapsed(offset: text.length),
      );
    }
  }

  void _onInput() {
    if (!_draft.reviewing && _input.text != _draft.text) {
      _update(VoltShoppingDraft(text: _input.text));
      if (_error != null) setState(() => _error = null);
    } else {
      setState(() {});
    }
  }

  void _editList() {
    _update(VoltShoppingDraft(text: _draft.text));
    _syncInput();
    _photoNotice = null;
    _inputFocus.requestFocus();
  }

  void _send() {
    final message = _input.text.trim();
    if (message.isEmpty || _isBusy) return;
    final lines = ShoppingListMatcher.parse(message);
    if (lines.any((line) => line.quantity < 1 || line.quantity > 99)) {
      setState(() => _error = 'عدد العبوات لكل صنف من 1 إلى 99.');
      return;
    }
    _update(
      _draft.copyWith(
        text: _draft.reviewing ? '${_draft.text}\n$message' : message,
        reviewing: true,
      ),
    );
    setState(() {
      _error = null;
      _photoNotice = null;
    });
    _syncInput();
    _scrollToEnd();
  }

  void _applyRecognition(String text) {
    final joined = [
      _draft.text.trim(),
      text.trim(),
    ].where((part) => part.isNotEmpty).join('\n');
    _update(_draft.copyWith(text: joined, reviewing: true));
    _error = null;
    _syncInput();
    _scrollToEnd();
  }

  void _scrollToEnd() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!_scroll.hasClients) return;
      unawaited(
        _scroll.animateTo(
          _scroll.position.maxScrollExtent,
          duration: const Duration(milliseconds: 280),
          curve: Curves.easeOutCubic,
        ),
      );
    });
  }

  // ── Photo ──────────────────────────────────────────────────────────────

  Future<void> _pickPhoto() async {
    if (_isBusy) return;
    final source = await showModalBottomSheet<ImageSource>(
      context: context,
      showDragHandle: true,
      builder: (sheet) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            ListTile(
              leading: const Icon(Icons.photo_camera_outlined),
              title: Text('صوّر القائمة', style: GoogleFonts.cairo()),
              onTap: () => Navigator.pop(sheet, ImageSource.camera),
            ),
            ListTile(
              leading: const Icon(Icons.photo_library_outlined),
              title: Text('اختر صورة من الجهاز', style: GoogleFonts.cairo()),
              onTap: () => Navigator.pop(sheet, ImageSource.gallery),
            ),
            const SizedBox(height: 8),
          ],
        ),
      ),
    );
    if (source == null || !mounted) return;
    XFile? file;
    try {
      file = await ImagePicker().pickImage(source: source, maxWidth: 2400);
    } on PlatformException {
      setState(
        () => _error = 'اسمح لسنجوب باستخدام الكاميرا أو الصور من الإعدادات.',
      );
      return;
    }
    if (file == null || !mounted) return;
    final request = ++_readRequest;
    setState(() {
      _busy = _Busy.readingPhoto;
      _error = null;
      _photoNotice = null;
    });
    try {
      final result = await _reader.readPhoto(await file.readAsBytes());
      if (!mounted || request != _readRequest) return;
      if (result.text.trim().isEmpty) {
        throw const ApiRequestException(
          'القائمة غير واضحة. جرّب صورة أخرى أو اكتب الأصناف.',
        );
      }
      _applyRecognition(result.text);
      _photoNotice = result.needsReview
          ? 'في الصورة كتابة غير واضحة أو مقصوصة. راجع الأصناف والكميات وأكمل الناقص.'
          : 'راجع الأصناف والكميات قبل الإضافة إلى السلة.';
    } on ApiRequestException catch (error) {
      if (mounted && request == _readRequest) _error = error.message;
    } finally {
      if (mounted && request == _readRequest) {
        setState(() => _busy = _Busy.none);
      }
    }
  }

  // ── Voice ──────────────────────────────────────────────────────────────

  Future<void> _startRecording() async {
    if (_isBusy) return;
    setState(() {
      _busy = _Busy.micStarting;
      _error = null;
    });
    final recorder = _recorder ??= widget.recorder ?? AudioRecorder();
    try {
      if (!await recorder.hasPermission()) {
        if (mounted) {
          setState(() {
            _busy = _Busy.none;
            _error =
                'اسمح لسنجوب باستخدام الميكروفون من الإعدادات لتسجيل القائمة.';
          });
        }
        return;
      }
      final path =
          '${Directory.systemTemp.path}/volt_list_${DateTime.now().millisecondsSinceEpoch}.m4a';
      await recorder.start(
        const RecordConfig(
          encoder: AudioEncoder.aacLc,
          bitRate: 32000,
          sampleRate: 16000,
          numChannels: 1,
        ),
        path: path,
      );
      if (!mounted) {
        unawaited(recorder.cancel());
        return;
      }
      HapticFeedback.lightImpact();
      setState(() => _busy = _Busy.recording);
      _recordLimit = Timer(const Duration(seconds: 90), _stopRecording);
    } on Exception {
      if (mounted) {
        setState(() {
          _busy = _Busy.none;
          _error = 'تعذر تشغيل الميكروفون. اكتب القائمة أو صوّرها.';
        });
      }
    }
  }

  Future<void> _stopRecording() async {
    _recordLimit?.cancel();
    final recorder = _recorder;
    if (recorder == null || _busy != _Busy.recording) return;
    final request = ++_readRequest;
    setState(() => _busy = _Busy.transcribing);
    try {
      final path = await recorder.stop();
      if (path == null) {
        throw const ApiRequestException('لم يُسجَّل صوت. حاول مرة أخرى.');
      }
      final audioFile = File(path);
      final bytes = await audioFile.readAsBytes();
      unawaited(audioFile.delete().then((_) {}, onError: (_) {}));
      final text = await _reader.readVoice(bytes);
      if (!mounted || request != _readRequest) return;
      if (text.trim().isEmpty) {
        throw const ApiRequestException(
          'لم نفهم التسجيل. تكلم بوضوح أو اكتب القائمة.',
        );
      }
      _applyRecognition(text);
    } on ApiRequestException catch (error) {
      if (mounted && request == _readRequest) _error = error.message;
    } on FileSystemException {
      if (mounted && request == _readRequest) {
        _error = 'تعذر قراءة التسجيل. حاول مرة أخرى.';
      }
    } finally {
      if (mounted && request == _readRequest) {
        setState(() => _busy = _Busy.none);
      }
    }
  }

  // ── Cart ───────────────────────────────────────────────────────────────

  bool _orderable(ProductModel product, CatalogProvider catalog) =>
      product.isAvailable &&
      catalog.canOrderFromStore(product.storeId) &&
      !product.optionGroups.any((group) => group.required);

  Future<void> _addSelection(
    List<({ProductModel product, int quantity, int index})> selected,
    List<ShoppingListLine> lines,
  ) async {
    final cart = context.read<CartProvider>();
    final storeId = cart.storeId ?? selected.first.product.storeId;
    if (selected.any(
      (item) => !CartProvider.sameStore(item.product.storeId, storeId),
    )) {
      setState(() => _error = 'اختر الأصناف من متجر واحد في كل سلة.');
      return;
    }
    for (final item in selected) {
      if (!cart.addProduct(item.product, quantity: item.quantity)) {
        setState(
          () => _error =
              'تعذر إضافة «${item.product.name}». تحقق من أن المتجر مفتوح.',
        );
        return;
      }
    }
    HapticFeedback.mediumImpact();
    final added = {for (final item in selected) item.index};
    final remaining = [
      for (var index = 0; index < lines.length; index++)
        if (!added.contains(index)) lines[index],
    ];
    _update(VoltShoppingDraft(text: ShoppingListMatcher.format(remaining)));
    _syncInput();
    setState(() {
      _error = null;
      _photoNotice = null;
    });
    await showCheckoutModal(context);
  }

  // ── UI ─────────────────────────────────────────────────────────────────

  @override
  Widget build(BuildContext context) {
    final catalog = context.watch<CatalogProvider>();
    final cart = context.watch<CartProvider>();
    final lines = _draft.reviewing
        ? ShoppingListMatcher.parse(_draft.text)
        : const <ShoppingListLine>[];
    bool orderable(ProductModel product) => _orderable(product, catalog);

    final selected = <({ProductModel product, int quantity, int index})>[];
    for (var index = 0; index < lines.length; index++) {
      final id = _draft.choices[index];
      if (id == null) continue;
      final product = catalog.products.where((p) => p.id == id).firstOrNull;
      if (product != null && orderable(product)) {
        selected.add((
          product: product,
          quantity: lines[index].quantity,
          index: index,
        ));
      }
    }
    final storeId = cart.storeId ?? selected.firstOrNull?.product.storeId;

    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: SystemUiOverlayStyle.light,
      child: Scaffold(
        backgroundColor: _canvas,
        appBar: AppBar(
          backgroundColor: _ink,
          foregroundColor: Colors.white,
          iconTheme: const IconThemeData(color: Colors.white),
          systemOverlayStyle: SystemUiOverlayStyle.light,
          elevation: 0,
          scrolledUnderElevation: 0,
          titleSpacing: 0,
          leading: IconButton(
            tooltip: 'رجوع إلى اختيارات فولت',
            icon: const Icon(Icons.arrow_forward_rounded),
            onPressed: () => Navigator.of(context).maybePop(),
          ),
          title: Text(
            'طلب مجمّع',
            style: GoogleFonts.cairo(
              fontSize: 17,
              fontWeight: FontWeight.w900,
              color: Colors.white,
            ),
          ),
        ),
        body: Column(
          children: [
            Expanded(
              child: ListView(
                controller: _scroll,
                padding: const EdgeInsets.fromLTRB(16, 16, 16, 24),
                children: [
                  if (!_draft.reviewing)
                    const _Bubble(
                      'محتاج إيه؟ اكتب طلبك صنفًا في كل سطر، سجّل بصوتك، أو صوّر القائمة.',
                    ),
                  if (!_draft.reviewing && cart.storeId != null)
                    _Bubble(
                      'سلتك فيها أصناف من ${catalog.getStoreById(cart.storeId!)?.name ?? 'متجر'}، فهنقترح من نفس المتجر.',
                    ),
                  if (_photoNotice != null) _Bubble(_photoNotice!),
                  if (lines.isNotEmpty) ...[
                    Padding(
                      padding: const EdgeInsets.only(bottom: 4, top: 4),
                      child: Text(
                        'اختر منتجًا لكل صنف',
                        style: GoogleFonts.cairo(
                          fontSize: 15,
                          fontWeight: FontWeight.w900,
                          color: _ink,
                        ),
                      ),
                    ),
                    Text(
                      'اضغط على أي صنف لتعديل القائمة.',
                      style: GoogleFonts.cairo(fontSize: 12, color: _muted),
                    ),
                    const SizedBox(height: 12),
                    for (var index = 0; index < lines.length; index++)
                      _LineMatches(
                        key: ValueKey('volt-line-$index-${lines[index].name}'),
                        line: lines[index],
                        matches: ShoppingListMatcher.suggestions(
                          lines[index].name,
                          catalog.products,
                          orderable: orderable,
                          selectedId: _draft.choices[index],
                        ),
                        loading: catalog.isLoading,
                        chosenId: _draft.choices[index],
                        storeName: (id) => catalog.getStoreById(id)?.name,
                        deliveryTime: (id) =>
                            catalog.getStoreById(id)?.deliveryTime ?? '',
                        selectable: (product) =>
                            orderable(product) &&
                            (storeId == null ||
                                CartProvider.sameStore(
                                  product.storeId,
                                  storeId,
                                )),
                        onEdit: _isBusy ? null : _editList,
                        onChoose: (product) {
                          final choices = Map<int, String>.of(_draft.choices);
                          if (choices[index] == product.id) {
                            choices.remove(index);
                          } else {
                            choices[index] = product.id;
                          }
                          HapticFeedback.selectionClick();
                          _update(_draft.copyWith(choices: choices));
                        },
                      ),
                  ],
                ],
              ),
            ),
            if (lines.isNotEmpty)
              _AddBar(
                count: selected.length,
                total: selected.fold(
                  0.0,
                  (sum, item) => sum + item.product.price * item.quantity,
                ),
                onAdd: selected.isEmpty || _isBusy
                    ? null
                    : () => _addSelection(selected, lines),
              ),
            _Composer(
              controller: _input,
              focusNode: _inputFocus,
              reviewing: _draft.reviewing,
              busy: _busy,
              error: _error,
              onSend: _send,
              onPhoto: _pickPhoto,
              onMic: _startRecording,
              onStop: _stopRecording,
            ),
          ],
        ),
      ),
    );
  }
}

class _Bubble extends StatelessWidget {
  const _Bubble(this.text);

  final String text;

  @override
  Widget build(BuildContext context) => Align(
    alignment: AlignmentDirectional.centerStart,
    child: Container(
      margin: const EdgeInsets.only(bottom: 10),
      constraints: const BoxConstraints(maxWidth: 420),
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
      decoration: const BoxDecoration(
        color: Colors.white,
        border: Border.fromBorderSide(BorderSide(color: _line)),
        borderRadius: BorderRadiusDirectional.only(
          topStart: Radius.circular(4),
          topEnd: Radius.circular(16),
          bottomStart: Radius.circular(16),
          bottomEnd: Radius.circular(16),
        ),
      ),
      child: Text(
        text,
        style: GoogleFonts.cairo(fontSize: 13, color: _ink, height: 1.7),
      ),
    ),
  );
}

/// One list line as a receipt row, with the matching products under it.
class _LineMatches extends StatelessWidget {
  const _LineMatches({
    super.key,
    required this.line,
    required this.matches,
    required this.loading,
    required this.chosenId,
    required this.storeName,
    required this.deliveryTime,
    required this.selectable,
    required this.onEdit,
    required this.onChoose,
  });

  final ShoppingListLine line;
  final List<ProductModel> matches;
  final bool loading;
  final String? chosenId;
  final String? Function(String storeId) storeName;
  final String Function(String storeId) deliveryTime;
  final bool Function(ProductModel product) selectable;
  final VoidCallback? onEdit;
  final ValueChanged<ProductModel> onChoose;

  @override
  Widget build(BuildContext context) {
    final chosen = chosenId != null && matches.any((p) => p.id == chosenId);
    return Padding(
      padding: const EdgeInsets.only(bottom: 18),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Semantics(
            button: true,
            label: 'تعديل القائمة، ${line.label}',
            child: InkWell(
              onTap: onEdit,
              borderRadius: BorderRadius.circular(10),
              child: Padding(
                padding: const EdgeInsets.symmetric(vertical: 6),
                child: Row(
                  children: [
                    Container(
                      constraints: const BoxConstraints(minWidth: 30),
                      height: 30,
                      alignment: Alignment.center,
                      padding: const EdgeInsets.symmetric(horizontal: 6),
                      decoration: BoxDecoration(
                        color: chosen ? _chosen : _ink,
                        borderRadius: BorderRadius.circular(8),
                      ),
                      child: chosen
                          ? const Icon(
                              Icons.check_rounded,
                              size: 18,
                              color: Colors.white,
                            )
                          : Text(
                              '${line.quantity}',
                              style: GoogleFonts.cairo(
                                fontSize: 14,
                                fontWeight: FontWeight.w900,
                                color: Colors.white,
                                fontFeatures: const [
                                  FontFeature.tabularFigures(),
                                ],
                              ),
                            ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Text(
                        line.name,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: GoogleFonts.cairo(
                          fontSize: 15,
                          fontWeight: FontWeight.w800,
                          color: _ink,
                          height: 1.4,
                        ),
                      ),
                    ),
                    if (line.quantity > 1)
                      Text(
                        '× ${line.quantity}',
                        style: GoogleFonts.cairo(fontSize: 12, color: _muted),
                      ),
                    const SizedBox(width: 4),
                    const Icon(Icons.edit_outlined, size: 16, color: _muted),
                  ],
                ),
              ),
            ),
          ),
          const SizedBox(height: 6),
          if (matches.isEmpty)
            Text(
              loading
                  ? 'بندوّر في المتاجر…'
                  : 'مالقيناش منتج مطابق. اكتب اسم الصنف أو الماركة بشكل مختلف.',
              style: GoogleFonts.cairo(
                fontSize: 12,
                color: _muted,
                height: 1.6,
              ),
            )
          else
            SizedBox(
              height: 214,
              child: ListView.separated(
                scrollDirection: Axis.horizontal,
                itemCount: matches.length,
                separatorBuilder: (_, _) => const SizedBox(width: 10),
                itemBuilder: (context, index) {
                  final product = matches[index];
                  return _ProductChoice(
                    product: product,
                    storeName: storeName(product.storeId) ?? product.storeName,
                    deliveryTime: deliveryTime(product.storeId),
                    chosen: product.id == chosenId,
                    selectable: selectable(product),
                    onTap: () => onChoose(product),
                  );
                },
              ),
            ),
        ],
      ),
    );
  }
}

class _ProductChoice extends StatelessWidget {
  const _ProductChoice({
    required this.product,
    required this.storeName,
    required this.deliveryTime,
    required this.chosen,
    required this.selectable,
    required this.onTap,
  });

  final ProductModel product;
  final String storeName;
  final String deliveryTime;
  final bool chosen;
  final bool selectable;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final state = chosen
        ? 'تم الاختيار'
        : selectable
        ? 'اختر المنتج'
        : 'غير متاح لهذه السلة';
    return Semantics(
      button: true,
      selected: chosen,
      enabled: selectable || chosen,
      label:
          '${product.name}، $storeName، ${formatCheckoutMoney(product.price)}، $state',
      excludeSemantics: true,
      child: Opacity(
        opacity: selectable || chosen ? 1 : .5,
        child: Material(
          color: chosen ? _chosenSoft : Colors.white,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(16),
            side: BorderSide(
              color: chosen ? _chosen : _line,
              width: chosen ? 2 : 1,
            ),
          ),
          clipBehavior: Clip.antiAlias,
          child: InkWell(
            onTap: selectable || chosen ? onTap : null,
            child: SizedBox(
              width: 152,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Container(
                    height: 92,
                    width: double.infinity,
                    color: _canvas,
                    padding: const EdgeInsets.all(8),
                    child: AppImage(
                      urlOrPath: product.imageUrl,
                      fit: BoxFit.contain,
                      fallbackIcon: Icons.inventory_2_outlined,
                    ),
                  ),
                  Expanded(
                    child: Padding(
                      padding: const EdgeInsets.fromLTRB(10, 8, 10, 8),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            product.name,
                            maxLines: 2,
                            overflow: TextOverflow.ellipsis,
                            style: GoogleFonts.cairo(
                              fontSize: 12.5,
                              fontWeight: FontWeight.w800,
                              color: _ink,
                              height: 1.35,
                            ),
                          ),
                          Text(
                            storeName,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: GoogleFonts.cairo(
                              fontSize: 11,
                              color: _muted,
                            ),
                          ),
                          const Spacer(),
                          Row(
                            children: [
                              Expanded(
                                child: Text(
                                  formatCheckoutMoney(product.price),
                                  style: GoogleFonts.cairo(
                                    fontSize: 13,
                                    fontWeight: FontWeight.w900,
                                    color: chosen ? _chosen : _ink,
                                  ),
                                ),
                              ),
                              Icon(
                                chosen
                                    ? Icons.check_circle_rounded
                                    : Icons.add_circle_outline_rounded,
                                size: 20,
                                color: chosen
                                    ? _chosen
                                    : selectable
                                    ? AppColors.primary
                                    : _muted,
                              ),
                            ],
                          ),
                          if (deliveryTime.isNotEmpty)
                            Text(
                              'التوصيل: $deliveryTime',
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: GoogleFonts.cairo(
                                fontSize: 10.5,
                                color: _muted,
                              ),
                            ),
                        ],
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _AddBar extends StatelessWidget {
  const _AddBar({
    required this.count,
    required this.total,
    required this.onAdd,
  });

  final int count;
  final double total;
  final VoidCallback? onAdd;

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.fromLTRB(16, 10, 16, 10),
    decoration: const BoxDecoration(
      color: Colors.white,
      border: Border(top: BorderSide(color: _line)),
    ),
    child: FilledButton(
      key: const ValueKey('volt-shopping-add'),
      onPressed: onAdd,
      style: FilledButton.styleFrom(
        backgroundColor: AppColors.primary,
        disabledBackgroundColor: const Color(0xFFF1F5F9),
        disabledForegroundColor: _muted,
        minimumSize: const Size.fromHeight(50),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
        textStyle: GoogleFonts.cairo(fontSize: 14, fontWeight: FontWeight.w900),
      ),
      child: Text(
        count == 0
            ? 'اختر منتجًا لصنف واحد على الأقل'
            : 'أضف $count ${count == 1 ? 'صنف' : 'أصناف'} إلى السلة (${formatCheckoutMoney(total)})',
      ),
    ),
  );
}

class _Composer extends StatelessWidget {
  const _Composer({
    required this.controller,
    required this.focusNode,
    required this.reviewing,
    required this.busy,
    required this.error,
    required this.onSend,
    required this.onPhoto,
    required this.onMic,
    required this.onStop,
  });

  final TextEditingController controller;
  final FocusNode focusNode;
  final bool reviewing;
  final _Busy busy;
  final String? error;
  final VoidCallback onSend;
  final VoidCallback onPhoto;
  final VoidCallback onMic;
  final VoidCallback onStop;

  String? get _status => switch (busy) {
    _Busy.micStarting => 'اسمح باستخدام الميكروفون…',
    _Busy.recording => 'بنسجّل… اضغط المربع لما تخلص',
    _Busy.transcribing => 'بنحوّل صوتك لقائمة…',
    _Busy.readingPhoto => 'بنقرأ الصورة…',
    _Busy.none => null,
  };

  @override
  Widget build(BuildContext context) {
    final idle = busy == _Busy.none;
    final hasText = controller.text.trim().isNotEmpty;
    final Widget action;
    if (busy == _Busy.recording) {
      action = _RoundAction(
        key: const ValueKey('volt-shopping-stop'),
        tooltip: 'إيقاف التسجيل',
        color: _danger,
        icon: Icons.stop_rounded,
        onTap: onStop,
      );
    } else if (hasText) {
      action = _RoundAction(
        key: const ValueKey('volt-shopping-send'),
        tooltip: 'إرسال القائمة',
        color: AppColors.primary,
        icon: Icons.send_rounded,
        flip: true,
        onTap: idle ? onSend : null,
      );
    } else {
      action = _RoundAction(
        key: const ValueKey('volt-shopping-mic'),
        tooltip: 'سجّل بصوتك',
        color: AppColors.primary,
        icon: Icons.mic_rounded,
        onTap: idle ? onMic : null,
      );
    }
    final status = _status;
    return Container(
      color: Colors.white,
      child: SafeArea(
        top: false,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(12, 8, 12, 10),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              if (status != null)
                Padding(
                  padding: const EdgeInsets.only(bottom: 6, right: 4, left: 4),
                  child: Row(
                    children: [
                      SizedBox(
                        width: 12,
                        height: 12,
                        child: busy == _Busy.recording
                            ? const DecoratedBox(
                                decoration: BoxDecoration(
                                  color: _danger,
                                  shape: BoxShape.circle,
                                ),
                              )
                            : const CircularProgressIndicator(strokeWidth: 2),
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Semantics(
                          liveRegion: true,
                          child: Text(
                            status,
                            style: GoogleFonts.cairo(
                              fontSize: 12,
                              color: _muted,
                            ),
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              if (error != null)
                Padding(
                  padding: const EdgeInsets.only(bottom: 6, right: 4, left: 4),
                  child: Semantics(
                    liveRegion: true,
                    child: Text(
                      error!,
                      style: GoogleFonts.cairo(
                        fontSize: 12,
                        fontWeight: FontWeight.w700,
                        color: _danger,
                        height: 1.5,
                      ),
                    ),
                  ),
                ),
              Row(
                crossAxisAlignment: CrossAxisAlignment.end,
                children: [
                  Expanded(
                    child: Container(
                      decoration: BoxDecoration(
                        color: _canvas,
                        borderRadius: BorderRadius.circular(22),
                        border: Border.all(color: _line),
                      ),
                      child: Row(
                        crossAxisAlignment: CrossAxisAlignment.end,
                        children: [
                          Expanded(
                            child: TextField(
                              key: const ValueKey('volt-shopping-input'),
                              controller: controller,
                              focusNode: focusNode,
                              enabled: idle,
                              minLines: 1,
                              maxLines: reviewing ? 2 : 5,
                              maxLength: 16000,
                              textInputAction: TextInputAction.newline,
                              style: GoogleFonts.cairo(
                                fontSize: 14,
                                color: _ink,
                              ),
                              decoration: InputDecoration(
                                hintText: reviewing
                                    ? 'أضف صنفًا…'
                                    : 'اكتب طلبك…',
                                hintStyle: GoogleFonts.cairo(color: _muted),
                                counterText: '',
                                filled: false,
                                border: InputBorder.none,
                                enabledBorder: InputBorder.none,
                                focusedBorder: InputBorder.none,
                                disabledBorder: InputBorder.none,
                                contentPadding: const EdgeInsets.fromLTRB(
                                  14,
                                  12,
                                  14,
                                  12,
                                ),
                              ),
                            ),
                          ),
                          IconButton(
                            tooltip: 'صوّر القائمة',
                            onPressed: idle ? onPhoto : null,
                            icon: const Icon(Icons.photo_camera_outlined),
                            color: _muted,
                          ),
                        ],
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  action,
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _RoundAction extends StatelessWidget {
  const _RoundAction({
    super.key,
    required this.tooltip,
    required this.color,
    required this.icon,
    required this.onTap,
    this.flip = false,
  });

  final String tooltip;
  final Color color;
  final IconData icon;
  final VoidCallback? onTap;
  final bool flip;

  @override
  Widget build(BuildContext context) {
    Widget glyph = Icon(icon, color: Colors.white, size: 22);
    if (flip) {
      glyph = Transform.flip(flipX: true, child: glyph);
    }
    return Tooltip(
      message: tooltip,
      child: Semantics(
        button: true,
        label: tooltip,
        child: Material(
          color: onTap == null ? const Color(0xFFCBD5E1) : color,
          shape: const CircleBorder(),
          child: InkWell(
            customBorder: const CircleBorder(),
            onTap: onTap,
            child: SizedBox(width: 48, height: 48, child: Center(child: glyph)),
          ),
        ),
      ),
    );
  }
}
