import 'dart:async';
import 'dart:io';

import 'package:audioplayers/audioplayers.dart';
import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:http/http.dart' as http;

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
import '../../models/checkout_pricing.dart';
import '../../models/product_model.dart';
import '../../models/store_model.dart';
import '../../providers/auth_provider.dart';
import '../../providers/cart_provider.dart';
import '../../providers/catalog_provider.dart';
import '../../widgets/app_image.dart';
import '../../widgets/checkout_totals.dart' show formatCheckoutMoney;
import '../client/checkout_invoice_screen.dart';
import 'volt_courier_screen.dart';

const _ink = Color(0xFF0F172A);
const _muted = Color(0xFF64748B);
const _line = Color(0xFFE2E8F0);
const _canvas = Color(0xFFF8FAFC);
const _chosen = Color(0xFF08766B);
const _chosenSoft = Color(0xFFE6F4F2);
const _danger = Color(0xFFB42318);
const _warn = Color(0xFFB54708);
const _warnSoft = Color(0xFFFFF6E5);

const _mutedKey = 'sangoub_volt_voice_muted_v1';
const _aiAllowedKey = 'sangoub_ai_reading_allowed_v1';

enum _Busy { none, micStarting, recording, transcribing, readingPhoto }

/// "طلب مجمّع": the customer writes, dictates or photographs a shopping list,
/// picks a product for each line from the live catalog and sends the
/// selection to the cart. Mirrors the web `VoltShoppingList`.
class VoltShoppingScreen extends StatefulWidget {
  const VoltShoppingScreen({
    super.key,
    this.reader,
    this.recorder,
    this.playAudio,
    this.courierScreen,
    this.openCheckout,
  });

  final VoltListReader? reader;
  final AudioRecorder? recorder;

  /// Plays a spoken reply; tests replace the device player.
  final Future<void> Function(Uint8List wav)? playAudio;

  /// Opens the courier trip for lines no store has; tests replace it.
  final WidgetBuilder? courierScreen;

  /// Opens the checkout invoice screen; tests replace it.
  final Future<void> Function(BuildContext context)? openCheckout;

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
  bool _webOpus = false;
  Timer? _slowTimer;
  bool _slow = false;
  int _readRequest = 0;
  SharedPreferences? _preferences;

  /// What the customer last said, shown back to them while reviewing.
  String? _heard;

  /// Set after a voice list until the picks are ready to be spoken.
  bool _replyPending = false;
  String? _reply;
  Uint8List? _replyAudio;
  bool _muted = false;
  bool _aiAllowed = false;
  bool _speaking = false;
  int _replyRequest = 0;
  AudioPlayer? _player;
  StreamSubscription<void>? _playerDone;

  List<({ProductModel product, int quantity, int index})> _latestSelected =
      const [];
  List<ShoppingListLine> _latestLines = const [];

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
    _preferences = preferences;
    _muted = preferences?.getBool(_mutedKey) ?? false;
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
    _replyRequest++;
    _recordLimit?.cancel();
    unawaited(_playerDone?.cancel());
    final player = _player;
    if (player != null) unawaited(player.dispose());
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
    _clearReply();
    _inputFocus.requestFocus();
  }

  void _send() {
    final message = _input.text.trim();
    if (message.isEmpty || _isBusy) return;
    final appending = _draft.reviewing;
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
    _clearReply();
    _syncInput();
    _scrollTo(end: appending);
  }

  /// Changes how many of a line the customer wants, keeping the line's place
  /// so its product choice stays with it.
  void _setQuantity(int index, int quantity) {
    final lines = ShoppingListMatcher.parse(_draft.text);
    if (index >= lines.length || quantity < 1 || quantity > 99) return;
    lines[index] = ShoppingListLine(lines[index].name, quantity);
    HapticFeedback.selectionClick();
    _update(_draft.copyWith(text: ShoppingListMatcher.format(lines)));
  }

  void _removeLine(int index) {
    final lines = ShoppingListMatcher.parse(_draft.text);
    if (index >= lines.length) return;
    lines.removeAt(index);
    final choices = <int, String>{
      for (final MapEntry(:key, :value) in _draft.choices.entries)
        if (key != index) key > index ? key - 1 : key: value,
    };
    HapticFeedback.selectionClick();
    _update(
      lines.isEmpty
          ? VoltShoppingDraft.empty
          : _draft.copyWith(
              text: ShoppingListMatcher.format(lines),
              choices: choices,
            ),
    );
    if (lines.isEmpty) {
      _clearReply();
      _heard = null;
      _syncInput();
    }
  }

  /// Picks [product] for line [index]. Tapping the line's current product
  /// leaves the line out; a product from another store moves the whole list
  /// there while the cart is empty.
  void _choose(
    int index,
    ProductModel product,
    ProductModel? current,
    CatalogProvider catalog,
  ) {
    final choices = Map<int, String>.of(_draft.choices);
    if (current?.id == product.id) {
      choices[index] = ShoppingListMatcher.skipped;
    } else {
      if (current != null &&
          !CartProvider.sameStore(current.storeId, product.storeId)) {
        choices.removeWhere((_, id) {
          if (id == ShoppingListMatcher.skipped) return false;
          final chosen = catalog.products.where((p) => p.id == id).firstOrNull;
          return chosen == null ||
              !CartProvider.sameStore(chosen.storeId, product.storeId);
        });
      }
      choices[index] = product.id;
    }
    HapticFeedback.selectionClick();
    _update(_draft.copyWith(choices: choices));
  }

  /// Sends the lines no open store has to a Sangoub courier trip.
  Future<void> _handOff(List<ShoppingListLine> missing) async {
    if (missing.isEmpty) return;
    var description = 'اشتري: ${missing.map((line) => line.label).join('، ')}';
    if (description.length > 300) {
      description = '${description.substring(0, 299)}…';
    }
    final store = VoltDraftStore(_preferences);
    final trip = store.read(_ownerId);
    if (trip.requestId == null) {
      await store.write(_ownerId, trip.copyWith(description: description));
    }
    if (!mounted) return;
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: widget.courierScreen ?? (_) => const VoltCourierScreen(),
      ),
    );
  }

  // ── Spoken reply ───────────────────────────────────────────────────────

  void _clearReply() {
    _replyRequest++;
    _replyPending = false;
    _reply = null;
    _replyAudio = null;
    unawaited(_stopSpeaking());
  }

  static String _replyText({
    required String store,
    required int items,
    required int missing,
    required double total,
  }) {
    String count(int value) => switch (value) {
      1 => 'صنف واحد',
      2 => 'صنفين',
      _ => value <= 10 ? '$value أصناف' : '$value صنف',
    };
    if (items == 0) {
      return 'أهلاً بك في سنجوب. للأسف الأصناف دي مش متاحة في المتاجر المفتوحة دلوقتي، لكن تقدر تخلّي مندوب سنجوب يجيبها لك من أي مكان.';
    }
    var text =
        'أهلاً بك في سنجوب. لقيت لك ${count(items)} من $store. الإجمالي ${formatCheckoutMoney(total)} شامل التوصيل والخدمة.';
    if (missing == 1) {
      text += ' وفيه صنف مش لاقيينه، تقدر تخلّي مندوب سنجوب يجيبه.';
    } else if (missing > 1) {
      text +=
          ' وفيه ${count(missing)} مش لاقيينهم، تقدر تخلّي مندوب سنجوب يجيبهم.';
    }
    text += ' لو تمام، قول لي تمام أو اضغط تأكيد لإصدار الفاتورة.';
    return text;
  }

  /// Answers a voice list in a short sentence: what was found, where, and
  /// the total with delivery and service. The text always shows; the voice
  /// plays unless the customer muted it.
  Future<void> _speakReply({
    required String store,
    required int items,
    required int missing,
    required double total,
  }) async {
    final request = ++_replyRequest;
    setState(() {
      _reply = _replyText(
        store: store,
        items: items,
        missing: missing,
        total: total,
      );
      _replyAudio = null;
    });
    if (_muted) return;
    try {
      final spoken = await _reader.speak(
        store: store,
        items: items,
        missing: missing,
        total: total,
      );
      if (!mounted || request != _replyRequest) return;
      _replyAudio = spoken.wav;
      if (spoken.wav != null && !_muted) await _play(spoken.wav!);
    } on ApiRequestException {
      // The written reply is enough when speech is unavailable.
    }
  }

  Future<void> _play(Uint8List wav) async {
    final custom = widget.playAudio;
    setState(() => _speaking = true);
    if (custom != null) {
      try {
        await custom(wav);
      } finally {
        if (mounted) setState(() => _speaking = false);
      }
      return;
    }
    try {
      final player = _player ??= AudioPlayer();
      _playerDone ??= player.onPlayerComplete.listen((_) {
        if (mounted) setState(() => _speaking = false);
      });
      await player.setAudioContext(
        AudioContext(
          // Use the media channel so the call-center reply stays clearly
          // audible on phones and emulators regardless of ringer settings.
          android: const AudioContextAndroid(
            usageType: AndroidUsageType.media,
            contentType: AndroidContentType.speech,
            audioFocus: AndroidAudioFocus.gainTransientMayDuck,
          ),
          iOS: AudioContextIOS(category: AVAudioSessionCategory.playback),
        ),
      );
      await player.play(BytesSource(wav, mimeType: 'audio/wav'));
    } on Exception {
      if (mounted) setState(() => _speaking = false);
    }
  }

  Future<void> _stopSpeaking() async {
    if (_speaking && mounted) setState(() => _speaking = false);
    try {
      await _player?.stop();
    } on Exception {
      // Nothing is playing.
    }
  }

  void _toggleMute() {
    final muted = !_muted;
    setState(() => _muted = muted);
    unawaited(_preferences?.setBool(_mutedKey, muted));
    if (muted) unawaited(_stopSpeaking());
  }

  void _applyRecognition(String text) {
    final joined = [
      _draft.text.trim(),
      text.trim(),
    ].where((part) => part.isNotEmpty).join('\n');
    final appending = _draft.reviewing;
    _update(_draft.copyWith(text: joined, reviewing: true));
    _error = null;
    _syncInput();
    _scrollTo(end: appending);
  }

  /// A new list opens at its summary; a line added to it scrolls into view.
  void _scrollTo({required bool end}) {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!_scroll.hasClients) return;
      unawaited(
        _scroll.animateTo(
          end ? _scroll.position.maxScrollExtent : 0,
          duration: const Duration(milliseconds: 280),
          curve: Curves.easeOutCubic,
        ),
      );
    });
  }

  // ── Permission to use the AI service ───────────────────────────────────

  /// Asks once before a photo or a recording first goes to the outside AI
  /// service; the answer is kept on this device.
  Future<bool> _allowAiReading() async {
    if (_aiAllowed || (_preferences?.getBool(_aiAllowedKey) ?? false)) {
      return true;
    }
    final agreed = await showDialog<bool>(
      context: context,
      builder: (dialog) => AlertDialog(
        title: const Text('قراءة القائمة بالذكاء الاصطناعي'),
        content: const Text(
          'لتحويل التسجيل الصوتي أو صورة القائمة إلى منتجات، يتم إرسالها إلى خدمة ذكاء اصطناعي خارجية لقراءتها، بدون إرفاق بيانات الحساب.\n\nيمكن الرفض وكتابة القائمة يدويًا.',
        ),
        actions: [
          TextButton(
            key: const ValueKey('volt-ai-refuse'),
            onPressed: () => Navigator.pop(dialog, false),
            child: const Text('كتابة القائمة'),
          ),
          TextButton(
            key: const ValueKey('volt-ai-allow'),
            onPressed: () => Navigator.pop(dialog, true),
            child: const Text('موافقة'),
          ),
        ],
      ),
    );
    if (agreed != true) return false;
    _aiAllowed = true;
    unawaited(_preferences?.setBool(_aiAllowedKey, true));
    return true;
  }

  // ── Photo ──────────────────────────────────────────────────────────────

  Future<void> _pickPhoto() async {
    if (_isBusy) return;
    if (!await _allowAiReading() || !mounted) return;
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
      _clearReply();
      _heard = null;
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
    if (!await _allowAiReading() || !mounted || _isBusy) return;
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
      // A browser records into memory: Chrome and Firefox only make Opus in
      // WebM, Safari makes AAC in MP4. The server accepts both.
      _webOpus = kIsWeb && await recorder.isEncoderSupported(AudioEncoder.opus);
      final path = kIsWeb
          ? ''
          : '${Directory.systemTemp.path}/volt_list_${DateTime.now().millisecondsSinceEpoch}.m4a';
      await recorder.start(
        RecordConfig(
          encoder: _webOpus ? AudioEncoder.opus : AudioEncoder.aacLc,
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
    setState(() {
      _busy = _Busy.transcribing;
      _slow = false;
    });
    _slowTimer?.cancel();
    _slowTimer = Timer(const Duration(seconds: 8), () {
      if (mounted && request == _readRequest && _busy == _Busy.transcribing) {
        setState(() => _slow = true);
      }
    });
    try {
      final path = await recorder.stop();
      if (path == null) {
        throw const ApiRequestException('لم يُسجَّل صوت. حاول مرة أخرى.');
      }
      final Uint8List bytes;
      if (kIsWeb) {
        // On the web the recorder answers with a blob: address in memory.
        bytes = (await http.get(Uri.parse(path))).bodyBytes;
      } else {
        final audioFile = File(path);
        bytes = await audioFile.readAsBytes();
        unawaited(audioFile.delete().then((_) {}, onError: (_) {}));
      }
      final awaitingConfirmation = _latestSelected.isNotEmpty;
      final turn = await _reader.readVoiceTurn(
        bytes,
        mimeType: _webOpus ? 'audio/webm' : 'audio/mp4',
        awaitingConfirmation: awaitingConfirmation,
      );
      if (!mounted || request != _readRequest) return;
      if (turn.intent == 'confirm' && _latestSelected.isNotEmpty) {
        unawaited(_stopSpeaking());
        final selected = _latestSelected;
        final lines = _latestLines;
        setState(() {
          _heard = 'تمام، أكد الطلب';
          _busy = _Busy.none;
          _slow = false;
        });
        await _addSelection(selected, lines);
        return;
      }
      if (turn.intent == 'cancel') {
        unawaited(_stopSpeaking());
        _clearReply();
        _heard = 'إلغاء التأكيد';
        _reply = 'تم إلغاء التأكيد. تقدر تعدّل الأصناف أو تسجّل طلب جديد.';
        return;
      }
      final text = turn.text;
      if (text.trim().isEmpty) {
        throw const ApiRequestException(
          'ماسمعتش أسماء أصناف. قول الصنف والعدد، مثلًا: 2 سكر وكيس رز.',
        );
      }
      _clearReply();
      _applyRecognition(text);
      _heard = text.trim();
      _replyPending = true;
    } on ApiRequestException catch (error) {
      if (mounted && request == _readRequest) _error = error.message;
    } on FileSystemException {
      if (mounted && request == _readRequest) {
        _error = 'تعذر قراءة التسجيل. حاول مرة أخرى.';
      }
    } finally {
      _slowTimer?.cancel();
      if (mounted && request == _readRequest) {
        setState(() {
          _busy = _Busy.none;
          _slow = false;
        });
      }
    }
  }

  /// Drops the recording without sending it.
  Future<void> _cancelRecording() async {
    _recordLimit?.cancel();
    final recorder = _recorder;
    if (recorder == null || _busy != _Busy.recording) return;
    _readRequest++;
    setState(() => _busy = _Busy.none);
    try {
      await recorder.cancel();
    } catch (_) {}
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
    _clearReply();
    _heard = null;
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
    await (widget.openCheckout ?? showCheckoutModal)(context);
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

    final candidates = [
      for (var index = 0; index < lines.length; index++)
        ShoppingListMatcher.suggestions(
          lines[index].name,
          catalog.products,
          orderable: orderable,
          selectedId: _draft.choices[index],
        ),
    ];
    final plan = ShoppingListMatcher.autoPick(
      candidates: candidates,
      choices: _draft.choices,
      orderable: orderable,
      sameStore: CartProvider.sameStore,
      lockedStoreId: cart.storeId,
    );
    final storeId = plan.storeId;
    final store = storeId == null ? null : catalog.getStoreById(storeId);
    final storeName = store?.name ?? 'المتجر';
    final selected = [
      for (final MapEntry(key: index, value: product) in plan.picks.entries)
        (product: product, quantity: lines[index].quantity, index: index),
    ]..sort((a, b) => a.index.compareTo(b.index));
    _latestSelected = selected;
    _latestLines = lines;
    final missing = catalog.isLoading
        ? const <ShoppingListLine>[]
        : [
            for (var index = 0; index < lines.length; index++)
              if (!plan.picks.containsKey(index) &&
                  _draft.choices[index] != ShoppingListMatcher.skipped)
                lines[index],
          ];
    final selectionTotal = selected.fold(
      0.0,
      (sum, item) => sum + item.product.price * item.quantity,
    );
    final estimate = CheckoutPricing.estimate(
      subtotal: (cart.storeId == null ? 0 : cart.subtotal) + selectionTotal,
      deliveryFee: store?.deliveryFee ?? 0,
      discount: cart.discount,
    ).total;

    if (_replyPending && !catalog.isLoading && lines.isNotEmpty) {
      _replyPending = false;
      final items = selected.length;
      final missed = missing.length;
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (!mounted) return;
        unawaited(
          _speakReply(
            store: storeName,
            items: items,
            missing: missed,
            total: estimate,
          ),
        );
      });
    }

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
          actions: [
            IconButton(
              key: const ValueKey('volt-shopping-mute'),
              tooltip: _muted ? 'تشغيل الرد الصوتي' : 'كتم الرد الصوتي',
              icon: Icon(
                _muted ? Icons.volume_off_rounded : Icons.volume_up_rounded,
              ),
              onPressed: _toggleMute,
            ),
          ],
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
                  if (_draft.reviewing && _heard != null) _HeardBubble(_heard!),
                  if (_reply != null)
                    _ReplyBubble(
                      text: _reply!,
                      speaking: _speaking,
                      muted: _muted,
                      onReplay: _replyAudio == null || _muted || _speaking
                          ? null
                          : () => _play(_replyAudio!),
                      confirmTotal: selected.isEmpty ? null : estimate,
                      onConfirmInvoice: selected.isEmpty || _isBusy
                          ? null
                          : () {
                              unawaited(_stopSpeaking());
                              unawaited(_addSelection(selected, lines));
                            },
                    ),
                  if (_photoNotice != null) _Bubble(_photoNotice!),
                  if (lines.isNotEmpty) ...[
                    _Summary(
                      loading: catalog.isLoading,
                      storeName: store == null ? null : storeName,
                      deliveryTime: store?.deliveryTime ?? '',
                      found: selected.length,
                      wanted: lines.length,
                      total: selected.isEmpty ? null : estimate,
                    ),
                    const SizedBox(height: 14),
                    for (var index = 0; index < lines.length; index++)
                      _LineMatches(
                        key: ValueKey('volt-line-$index-${lines[index].name}'),
                        line: lines[index],
                        matches: candidates[index],
                        loading: catalog.isLoading,
                        picked: plan.picks[index],
                        skipped:
                            _draft.choices[index] ==
                            ShoppingListMatcher.skipped,
                        planStoreName: store == null ? null : storeName,
                        storeOf: catalog.getStoreById,
                        reason: (product) => _reason(
                          product,
                          catalog,
                          planStoreId: storeId,
                          locked: cart.storeId != null,
                        ),
                        busy: _isBusy,
                        onEdit: _editList,
                        onQuantity: (quantity) => _setQuantity(index, quantity),
                        onRemove: () => _removeLine(index),
                        onChoose: (product) =>
                            _choose(index, product, plan.picks[index], catalog),
                      ),
                    if (missing.isNotEmpty)
                      _CourierHandOff(
                        missing: missing,
                        onTap: _isBusy ? null : () => _handOff(missing),
                      ),
                  ],
                ],
              ),
            ),
            if (lines.isNotEmpty)
              _AddBar(
                count: selected.length,
                total: selectionTotal,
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
              onCancelRecording: _cancelRecording,
              slow: _slow,
            ),
          ],
        ),
      ),
    );
  }

  /// Why a matching product cannot go in this cart, or null when it can.
  /// A product from another store is still tappable while the cart is empty.
  ({String text, bool tappable})? _reason(
    ProductModel product,
    CatalogProvider catalog, {
    required String? planStoreId,
    required bool locked,
  }) {
    final store = catalog.getStoreById(product.storeId);
    if (store == null || store.isClosed) {
      return (text: 'مغلق الآن', tappable: false);
    }
    if (store.isBusy) return (text: 'مشغول الآن', tappable: false);
    if (!store.isOpen) return (text: 'غير متاح الآن', tappable: false);
    if (!product.isAvailable) return (text: 'غير متوفر', tappable: false);
    if (product.optionGroups.any((group) => group.required)) {
      return (text: 'اختاره من صفحة المتجر', tappable: false);
    }
    if (planStoreId != null &&
        !CartProvider.sameStore(product.storeId, planStoreId)) {
      return locked
          ? (text: 'من متجر تاني', tappable: false)
          : (text: 'من متجر تاني، اضغط للتبديل', tappable: true);
    }
    return null;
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

/// The customer's own words, echoed back so a misheard item is easy to spot.
class _HeardBubble extends StatelessWidget {
  const _HeardBubble(this.text);

  final String text;

  @override
  Widget build(BuildContext context) => Align(
    alignment: AlignmentDirectional.centerEnd,
    child: Container(
      key: const ValueKey('volt-shopping-heard'),
      margin: const EdgeInsets.only(bottom: 10),
      constraints: const BoxConstraints(maxWidth: 420),
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
      decoration: const BoxDecoration(
        color: _chosenSoft,
        borderRadius: BorderRadiusDirectional.only(
          topStart: Radius.circular(16),
          topEnd: Radius.circular(4),
          bottomStart: Radius.circular(16),
          bottomEnd: Radius.circular(16),
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              const Icon(Icons.graphic_eq_rounded, size: 16, color: _chosen),
              const SizedBox(width: 6),
              Text(
                'سمعتك تقول:',
                style: GoogleFonts.cairo(
                  fontSize: 12,
                  fontWeight: FontWeight.w800,
                  color: _chosen,
                ),
              ),
            ],
          ),
          const SizedBox(height: 2),
          Text(
            text.replaceAll('\n', '، '),
            style: GoogleFonts.cairo(fontSize: 13, color: _ink, height: 1.7),
          ),
        ],
      ),
    ),
  );
}

/// Sangoub's short answer to a voice list. The words always show, so the
/// reply still works with the sound off.
class _ReplyBubble extends StatelessWidget {
  const _ReplyBubble({
    required this.text,
    required this.speaking,
    required this.muted,
    required this.onReplay,
    this.onConfirmInvoice,
    this.confirmTotal,
  });

  final String text;
  final bool speaking;
  final bool muted;
  final VoidCallback? onReplay;
  final VoidCallback? onConfirmInvoice;
  final double? confirmTotal;

  @override
  Widget build(BuildContext context) => Align(
    alignment: AlignmentDirectional.centerStart,
    child: Container(
      key: const ValueKey('volt-shopping-reply'),
      margin: const EdgeInsets.only(bottom: 12),
      constraints: const BoxConstraints(maxWidth: 440),
      padding: const EdgeInsetsDirectional.fromSTEB(14, 10, 10, 12),
      decoration: BoxDecoration(
        color: Colors.white,
        border: Border.all(
          color: onConfirmInvoice != null ? _chosen : _line,
          width: onConfirmInvoice != null ? 1.5 : 1,
        ),
        borderRadius: const BorderRadiusDirectional.only(
          topStart: Radius.circular(4),
          topEnd: Radius.circular(16),
          bottomStart: Radius.circular(16),
          bottomEnd: Radius.circular(16),
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Icon(
                Icons.support_agent_rounded,
                size: 18,
                color: speaking ? AppColors.primary : _chosen,
              ),
              const SizedBox(width: 6),
              Expanded(
                child: Text(
                  'مساعد سنجوب الصوتي',
                  style: GoogleFonts.cairo(
                    fontSize: 12,
                    fontWeight: FontWeight.w800,
                    color: _chosen,
                  ),
                ),
              ),
              if (!muted)
                IconButton(
                  key: const ValueKey('volt-shopping-replay'),
                  tooltip: speaking ? 'بيتكلم الآن' : 'اسمع الرد تاني',
                  onPressed: onReplay,
                  visualDensity: VisualDensity.compact,
                  padding: EdgeInsets.zero,
                  constraints: const BoxConstraints(
                    minWidth: 32,
                    minHeight: 32,
                  ),
                  icon: Icon(
                    speaking ? Icons.graphic_eq_rounded : Icons.replay_rounded,
                    size: 19,
                    color: speaking ? AppColors.primary : _muted,
                  ),
                ),
            ],
          ),
          const SizedBox(height: 4),
          Semantics(
            liveRegion: true,
            child: Text(
              text,
              style: GoogleFonts.cairo(
                fontSize: 13.5,
                fontWeight: FontWeight.w700,
                color: _ink,
                height: 1.7,
              ),
            ),
          ),
          if (onConfirmInvoice != null && confirmTotal != null) ...[
            const SizedBox(height: 10),
            FilledButton.icon(
              key: const ValueKey('volt-shopping-confirm-invoice'),
              onPressed: onConfirmInvoice,
              icon: const Icon(Icons.receipt_long_rounded, size: 18),
              label: Text(
                'تأكيد الطلب وإصدار الفاتورة (${formatCheckoutMoney(confirmTotal!)})',
              ),
              style: FilledButton.styleFrom(
                backgroundColor: _chosen,
                foregroundColor: Colors.white,
                minimumSize: const Size.fromHeight(44),
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(12),
                ),
                textStyle: GoogleFonts.cairo(
                  fontSize: 13,
                  fontWeight: FontWeight.w900,
                ),
              ),
            ),
            if (!muted) ...[
              const SizedBox(height: 6),
              Text(
                'أو اضغط الميكروفون وقول «تمام» للتأكيد بالصوت',
                textAlign: TextAlign.center,
                style: GoogleFonts.cairo(
                  fontSize: 11.5,
                  fontWeight: FontWeight.w600,
                  color: _muted,
                ),
              ),
            ],
          ],
        ],
      ),
    ),
  );
}

/// The whole order at a glance: one store, how many lines it covers, when
/// it arrives and what it costs with delivery and service.
class _Summary extends StatelessWidget {
  const _Summary({
    required this.loading,
    required this.storeName,
    required this.deliveryTime,
    required this.found,
    required this.wanted,
    required this.total,
  });

  final bool loading;
  final String? storeName;
  final String deliveryTime;
  final int found;
  final int wanted;
  final double? total;

  @override
  Widget build(BuildContext context) {
    final String title;
    final String detail;
    if (loading && storeName == null) {
      title = 'بندوّر في المتاجر…';
      detail = 'بنجهز لك أنسب منتج لكل صنف.';
    } else if (storeName == null) {
      title = 'الأصناف دي مش متاحة في متجر مفتوح دلوقتي';
      detail = 'مندوب سنجوب يقدر يشتريها لك من أي مكان.';
    } else {
      title = 'طلبك من $storeName';
      detail = [
        '$found من $wanted ${wanted == 1 ? 'صنف' : 'أصناف'}',
        if (deliveryTime.isNotEmpty) 'يوصل خلال $deliveryTime',
      ].join('، ');
    }
    return Semantics(
      container: true,
      liveRegion: true,
      child: Container(
        key: const ValueKey('volt-shopping-summary'),
        padding: const EdgeInsets.fromLTRB(16, 14, 16, 14),
        decoration: BoxDecoration(
          color: _ink,
          borderRadius: BorderRadius.circular(18),
        ),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.end,
          children: [
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    title,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: GoogleFonts.cairo(
                      fontSize: 16,
                      fontWeight: FontWeight.w900,
                      color: Colors.white,
                      height: 1.4,
                    ),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    detail,
                    style: GoogleFonts.cairo(
                      fontSize: 12,
                      color: const Color(0xFFCBD5E1),
                      height: 1.5,
                    ),
                  ),
                ],
              ),
            ),
            if (total != null) ...[
              const SizedBox(width: 12),
              Column(
                crossAxisAlignment: CrossAxisAlignment.end,
                children: [
                  Text(
                    formatCheckoutMoney(total!),
                    style: GoogleFonts.cairo(
                      fontSize: 19,
                      fontWeight: FontWeight.w900,
                      color: Colors.white,
                      fontFeatures: const [FontFeature.tabularFigures()],
                    ),
                  ),
                  Text(
                    'شامل التوصيل والخدمة',
                    style: GoogleFonts.cairo(
                      fontSize: 10.5,
                      color: const Color(0xFF99F6E4),
                    ),
                  ),
                ],
              ),
            ],
          ],
        ),
      ),
    );
  }
}

/// One list line: what the customer asked for, how many, and the product
/// Sangoub picked for it, with the other matches beside it.
class _LineMatches extends StatefulWidget {
  const _LineMatches({
    super.key,
    required this.line,
    required this.matches,
    required this.loading,
    required this.picked,
    required this.skipped,
    required this.planStoreName,
    required this.storeOf,
    required this.reason,
    required this.busy,
    required this.onEdit,
    required this.onQuantity,
    required this.onRemove,
    required this.onChoose,
  });

  final ShoppingListLine line;
  final List<ProductModel> matches;
  final bool loading;
  final ProductModel? picked;
  final bool skipped;
  final String? planStoreName;
  final StoreModel? Function(String storeId) storeOf;
  final ({String text, bool tappable})? Function(ProductModel product) reason;
  final bool busy;
  final VoidCallback onEdit;
  final ValueChanged<int> onQuantity;
  final VoidCallback onRemove;
  final ValueChanged<ProductModel> onChoose;

  @override
  State<_LineMatches> createState() => _LineMatchesState();
}

class _LineMatchesState extends State<_LineMatches> {
  bool _expanded = false;

  @override
  Widget build(BuildContext context) {
    final _LineMatches(
      :line,
      :matches,
      :loading,
      :picked,
      :skipped,
      :planStoreName,
      :storeOf,
      :reason,
      :busy,
      :onEdit,
      :onQuantity,
      :onRemove,
      :onChoose,
    ) = widget;
    final compact = picked != null && !_expanded;
    final ordered = [
      ?picked,
      for (final product in matches)
        if (product.id != picked?.id) product,
    ];
    final String? note;
    if (picked != null) {
      note = null;
    } else if (skipped) {
      note = 'مش هيتضاف للسلة. اختار منتج لو غيرت رأيك.';
    } else if (loading) {
      note = 'بندوّر في المتاجر…';
    } else if (matches.isEmpty) {
      note =
          'مالقيناش «${line.name.split('|').first.trim()}» في المتاجر المفتوحة.';
    } else {
      note = planStoreName == null
          ? 'مش متاح دلوقتي.'
          : 'مش متاح دلوقتي في $planStoreName.';
    }
    final Color mark = picked != null
        ? _chosen
        : skipped || loading
        ? _muted
        : _warn;
    return Padding(
      padding: const EdgeInsets.only(bottom: 18),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Icon(
                picked != null
                    ? Icons.check_circle_rounded
                    : skipped
                    ? Icons.remove_circle_outline_rounded
                    : Icons.error_outline_rounded,
                size: 20,
                color: mark,
              ),
              const SizedBox(width: 8),
              Expanded(
                child: Semantics(
                  button: true,
                  label: 'تعديل القائمة، ${line.label}',
                  excludeSemantics: true,
                  child: InkWell(
                    onTap: busy ? null : onEdit,
                    borderRadius: BorderRadius.circular(8),
                    child: Padding(
                      padding: const EdgeInsets.symmetric(vertical: 6),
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
                  ),
                ),
              ),
              const SizedBox(width: 8),
              _Stepper(
                quantity: line.quantity,
                name: line.name,
                onQuantity: busy ? null : onQuantity,
                onRemove: busy ? null : onRemove,
              ),
            ],
          ),
          if (note != null)
            Padding(
              padding: const EdgeInsetsDirectional.only(start: 28, bottom: 6),
              child: Text(
                note,
                style: GoogleFonts.cairo(
                  fontSize: 12,
                  color: picked == null && !skipped && !loading
                      ? _warn
                      : _muted,
                  height: 1.6,
                ),
              ),
            ),
          if (compact) ...[
            const SizedBox(height: 4),
            _PickedRow(
              product: picked,
              storeName: storeOf(picked.storeId)?.name ?? picked.storeName,
              quantity: line.quantity,
              alternatives: ordered.length - 1,
              onRemove: busy ? null : () => onChoose(picked),
              onAlternatives: () => setState(() => _expanded = true),
            ),
          ] else if (ordered.isNotEmpty) ...[
            const SizedBox(height: 4),
            SizedBox(
              height: 226,
              child: ListView.separated(
                scrollDirection: Axis.horizontal,
                itemCount: ordered.length,
                separatorBuilder: (_, _) => const SizedBox(width: 10),
                itemBuilder: (context, index) {
                  final product = ordered[index];
                  final store = storeOf(product.storeId);
                  final chosen = product.id == picked?.id;
                  final why = chosen ? null : reason(product);
                  return _ProductChoice(
                    product: product,
                    storeName: store?.name ?? product.storeName,
                    deliveryTime: store?.deliveryTime ?? '',
                    chosen: chosen,
                    badge: why?.text,
                    selectable: chosen || why == null || why.tappable,
                    onTap: busy ? null : () => onChoose(product),
                  );
                },
              ),
            ),
          ],
        ],
      ),
    );
  }
}

/// The product picked for a line, on one row, so a long list stays short.
class _PickedRow extends StatelessWidget {
  const _PickedRow({
    required this.product,
    required this.storeName,
    required this.quantity,
    required this.alternatives,
    required this.onRemove,
    required this.onAlternatives,
  });

  final ProductModel product;
  final String storeName;
  final int quantity;
  final int alternatives;
  final VoidCallback? onRemove;
  final VoidCallback onAlternatives;

  @override
  Widget build(BuildContext context) => Container(
    key: ValueKey('volt-picked-${product.id}'),
    padding: const EdgeInsetsDirectional.fromSTEB(8, 8, 4, 8),
    decoration: BoxDecoration(
      color: _chosenSoft,
      borderRadius: BorderRadius.circular(14),
      border: Border.all(color: _chosen.withValues(alpha: .35)),
    ),
    child: Row(
      children: [
        Container(
          width: 52,
          height: 52,
          padding: const EdgeInsets.all(4),
          decoration: BoxDecoration(
            color: Colors.white,
            borderRadius: BorderRadius.circular(10),
          ),
          child: AppImage(
            urlOrPath: product.imageUrl,
            fit: BoxFit.contain,
            fallbackIcon: Icons.inventory_2_outlined,
          ),
        ),
        const SizedBox(width: 10),
        Expanded(
          child: Semantics(
            label:
                '${product.name}، $storeName، ${formatCheckoutMoney(product.price)}، تم الاختيار',
            excludeSemantics: true,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  product.name,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: GoogleFonts.cairo(
                    fontSize: 13,
                    fontWeight: FontWeight.w800,
                    color: _ink,
                    height: 1.35,
                  ),
                ),
                Text(
                  quantity > 1
                      ? '${formatCheckoutMoney(product.price)} × $quantity'
                      : formatCheckoutMoney(product.price),
                  style: GoogleFonts.cairo(
                    fontSize: 12.5,
                    fontWeight: FontWeight.w900,
                    color: _chosen,
                  ),
                ),
              ],
            ),
          ),
        ),
        if (alternatives > 0)
          TextButton(
            onPressed: onAlternatives,
            style: TextButton.styleFrom(
              foregroundColor: _ink,
              padding: const EdgeInsets.symmetric(horizontal: 8),
              minimumSize: const Size(48, 40),
              textStyle: GoogleFonts.cairo(
                fontSize: 12,
                fontWeight: FontWeight.w800,
              ),
            ),
            child: Text('البدائل ($alternatives)'),
          ),
        IconButton(
          tooltip: 'شيل ${product.name} من السلة',
          onPressed: onRemove,
          icon: const Icon(Icons.close_rounded, size: 18, color: _muted),
        ),
      ],
    ),
  );
}

class _Stepper extends StatelessWidget {
  const _Stepper({
    required this.quantity,
    required this.name,
    required this.onQuantity,
    required this.onRemove,
  });

  final int quantity;
  final String name;
  final ValueChanged<int>? onQuantity;
  final VoidCallback? onRemove;

  @override
  Widget build(BuildContext context) {
    Widget button({
      required String tooltip,
      required IconData icon,
      required VoidCallback? onTap,
      Color color = _ink,
    }) => SizedBox(
      width: 36,
      height: 36,
      child: IconButton(
        tooltip: tooltip,
        onPressed: onTap,
        padding: EdgeInsets.zero,
        icon: Icon(icon, size: 18, color: onTap == null ? _muted : color),
      ),
    );
    final quantityChange = onQuantity;
    return Container(
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: _line),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          button(
            tooltip: 'زوّد $name',
            icon: Icons.add_rounded,
            onTap: quantityChange == null || quantity >= 99
                ? null
                : () => quantityChange(quantity + 1),
          ),
          SizedBox(
            width: 24,
            child: Text(
              '$quantity',
              key: ValueKey('volt-quantity-$name'),
              textAlign: TextAlign.center,
              semanticsLabel: 'الكمية $quantity',
              style: GoogleFonts.cairo(
                fontSize: 14,
                fontWeight: FontWeight.w900,
                color: _ink,
                fontFeatures: const [FontFeature.tabularFigures()],
              ),
            ),
          ),
          if (quantity > 1)
            button(
              tooltip: 'قلّل $name',
              icon: Icons.remove_rounded,
              onTap: quantityChange == null
                  ? null
                  : () => quantityChange(quantity - 1),
            )
          else
            button(
              tooltip: 'شيل $name من القائمة',
              icon: Icons.delete_outline_rounded,
              color: _danger,
              onTap: onRemove,
            ),
        ],
      ),
    );
  }
}

/// Lines no open store has go to a Sangoub courier, who buys them anywhere.
String _plainName(ShoppingListLine line) => line.name.split('|').first.trim();

class _CourierHandOff extends StatelessWidget {
  const _CourierHandOff({required this.missing, required this.onTap});

  final List<ShoppingListLine> missing;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) => Container(
    margin: const EdgeInsets.only(top: 2, bottom: 8),
    padding: const EdgeInsets.fromLTRB(14, 12, 14, 12),
    decoration: BoxDecoration(
      color: _warnSoft,
      borderRadius: BorderRadius.circular(16),
      border: Border.all(color: const Color(0xFFFEDF89)),
    ),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(
          missing.length == 1
              ? 'صنف مش لاقيينه: ${_plainName(missing.first)}'
              : '${missing.length} أصناف مش لاقيينها: ${missing.map(_plainName).join('، ')}',
          maxLines: 3,
          overflow: TextOverflow.ellipsis,
          style: GoogleFonts.cairo(
            fontSize: 13,
            fontWeight: FontWeight.w800,
            color: _ink,
            height: 1.6,
          ),
        ),
        Text(
          'مندوب سنجوب يشتريها لك من أي محل ويوصلها.',
          style: GoogleFonts.cairo(fontSize: 12, color: _muted, height: 1.6),
        ),
        const SizedBox(height: 8),
        OutlinedButton.icon(
          key: const ValueKey('volt-shopping-courier'),
          onPressed: onTap,
          icon: const Icon(Icons.delivery_dining_rounded, size: 20),
          label: Text(
            missing.length == 1
                ? 'خلّي مندوب سنجوب يجيبه'
                : 'خلّي مندوب سنجوب يجيبها',
          ),
          style: OutlinedButton.styleFrom(
            foregroundColor: _warn,
            side: const BorderSide(color: _warn),
            minimumSize: const Size.fromHeight(44),
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(12),
            ),
            textStyle: GoogleFonts.cairo(
              fontSize: 13.5,
              fontWeight: FontWeight.w900,
            ),
          ),
        ),
      ],
    ),
  );
}

class _ProductChoice extends StatelessWidget {
  const _ProductChoice({
    required this.product,
    required this.storeName,
    required this.deliveryTime,
    required this.chosen,
    required this.badge,
    required this.selectable,
    required this.onTap,
  });

  final ProductModel product;
  final String storeName;
  final String deliveryTime;
  final bool chosen;
  final String? badge;
  final bool selectable;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final state = chosen
        ? 'تم الاختيار، اضغط لإزالته من السلة'
        : badge ?? 'اختر المنتج';
    final blocked = !selectable;
    return Semantics(
      button: true,
      selected: chosen,
      enabled: selectable,
      label:
          '${product.name}، $storeName، ${formatCheckoutMoney(product.price)}، $state',
      excludeSemantics: true,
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
          onTap: selectable ? onTap : null,
          child: SizedBox(
            width: 152,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Stack(
                  children: [
                    Container(
                      height: 132,
                      width: double.infinity,
                      color: _canvas,
                      child: Opacity(
                        opacity: blocked ? .45 : 1,
                        child: AppImage(
                          urlOrPath: product.imageUrl,
                          width: 152,
                          height: 132,
                          fit: BoxFit.cover,
                          fallbackIcon: Icons.inventory_2_outlined,
                        ),
                      ),
                    ),
                    if (chosen || badge != null)
                      PositionedDirectional(
                        top: 6,
                        start: 6,
                        end: 6,
                        child: Align(
                          alignment: AlignmentDirectional.centerStart,
                          child: Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 8,
                              vertical: 2,
                            ),
                            decoration: BoxDecoration(
                              color: chosen
                                  ? _chosen
                                  : blocked
                                  ? _ink
                                  : _warn,
                              borderRadius: BorderRadius.circular(8),
                            ),
                            child: Text(
                              chosen ? 'اخترناه لك' : badge!,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: GoogleFonts.cairo(
                                fontSize: 10.5,
                                fontWeight: FontWeight.w800,
                                color: Colors.white,
                              ),
                            ),
                          ),
                        ),
                      ),
                  ],
                ),
                Expanded(
                  child: Padding(
                    padding: const EdgeInsets.fromLTRB(10, 6, 10, 6),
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
                            color: blocked ? _muted : _ink,
                            height: 1.35,
                          ),
                        ),
                        Text(
                          deliveryTime.isEmpty
                              ? storeName
                              : '$storeName · $deliveryTime',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: GoogleFonts.cairo(fontSize: 11, color: _muted),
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
                                  color: chosen
                                      ? _chosen
                                      : blocked
                                      ? _muted
                                      : _ink,
                                ),
                              ),
                            ),
                            if (!blocked)
                              Icon(
                                chosen
                                    ? Icons.check_circle_rounded
                                    : Icons.add_circle_outline_rounded,
                                size: 20,
                                color: chosen ? _chosen : AppColors.primary,
                              ),
                          ],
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
            ? 'مفيش أصناف جاهزة للسلة'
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
    required this.onCancelRecording,
    this.slow = false,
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
  final VoidCallback onCancelRecording;
  final bool slow;

  String? get _status => switch (busy) {
    _Busy.micStarting => 'اسمح باستخدام الميكروفون…',
    _Busy.recording => 'بنسجّل… اضغط إرسال لما تخلص',
    _Busy.transcribing =>
      slow ? 'بياخد وقت أطول شوية… لسه بنحوّل صوتك لطلب' : 'بنحوّل صوتك لطلب…',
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
        tooltip: 'إرسال التسجيل',
        color: AppColors.primary,
        icon: Icons.send_rounded,
        flip: true,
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
                      if (busy == _Busy.recording)
                        TextButton(
                          key: const ValueKey('volt-shopping-cancel-recording'),
                          onPressed: onCancelRecording,
                          style: TextButton.styleFrom(
                            foregroundColor: _danger,
                            visualDensity: VisualDensity.compact,
                          ),
                          child: Text(
                            'إلغاء',
                            style: GoogleFonts.cairo(
                              fontSize: 12,
                              fontWeight: FontWeight.w700,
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
