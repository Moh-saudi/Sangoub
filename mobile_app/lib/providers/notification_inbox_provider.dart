import 'dart:async';
import 'dart:math' as math;
import 'package:flutter/widgets.dart';
import '../core/services/api_service.dart';
import '../models/customer_notification.dart';

typedef NotificationInboxLoader = Future<Map<String, dynamic>> Function();
typedef NotificationReadSaver = Future<void> Function(String id, {bool all});

/// One account-scoped source for the header badge and notification inbox.
class NotificationInboxProvider extends ChangeNotifier
    with WidgetsBindingObserver {
  NotificationInboxProvider({
    NotificationInboxLoader? load,
    NotificationReadSaver? saveRead,
    Stream<void>? changes,
  }) : _load = load ?? ApiService().fetchNotificationInbox,
       _saveRead = saveRead ?? ApiService().markNotificationRead {
    WidgetsBinding.instance.addObserver(this);
    _changes = changes?.listen((_) => invalidate());
  }

  final NotificationInboxLoader _load;
  final NotificationReadSaver _saveRead;
  StreamSubscription<void>? _changes;
  String? _ownerId;
  int _epoch = 0;
  int _readRevision = 0;
  bool _disposed = false;
  bool _foreground = true;
  bool _refreshAgain = false;
  bool _loading = false;
  bool _hasLoaded = false;
  String? _error;
  int _unreadCount = 0;
  List<CustomerNotification> _rows = const [];
  List<CustomerNotification> _notifications = const [];
  Map<String, List<String>> _unreadIdsByEntry = const {};
  Future<void>? _request;
  final Map<String, Future<void>> _readRequests = {};

  String? get ownerId => _ownerId;
  bool get isGuest => _ownerId == null;
  bool get isLoading => _loading;
  bool get hasLoaded => _hasLoaded;
  bool get isUpdating => _readRequests.isNotEmpty;
  String? get errorMessage => _error;
  int get unreadCount => math.max(
    0,
    _unreadCount -
        _unreadIdsByEntry.values.fold(
          0,
          (total, ids) => total + ids.length - 1,
        ),
  );
  List<CustomerNotification> get notifications => _notifications;

  bool _current(int epoch) => !_disposed && epoch == _epoch;

  void setAccount(String? id) {
    if (_disposed || id == _ownerId) return;
    _ownerId = id;
    final epoch = ++_epoch;
    _readRevision++;
    _rows = const [];
    _notifications = const [];
    _unreadIdsByEntry = const {};
    _unreadCount = 0;
    _error = null;
    _hasLoaded = false;
    _loading = id != null;
    _request = null;
    _refreshAgain = false;
    _readRequests.clear();
    // ProxyProvider may update during a build. Clear private state immediately,
    // then notify/load once that build is complete.
    scheduleMicrotask(() {
      if (!_current(epoch)) return;
      notifyListeners();
      if (id != null) unawaited(refresh());
    });
  }

  Future<void> refresh() {
    if (_disposed || isGuest || !_foreground) return Future.value();
    if (_request != null) return _request!;
    _refreshAgain = false;
    _loading = true;
    _error = null;
    notifyListeners();
    return _request = _fetch(_epoch, _readRevision);
  }

  Future<void> _fetch(int epoch, int revision) async {
    try {
      final snapshot = NotificationInboxSnapshot.fromMap(
        await Future.sync(_load),
      );
      if (!_current(epoch)) return;
      if (revision == _readRevision) {
        _rows = snapshot.notifications;
        _groupEntries();
        _unreadCount = snapshot.unreadCount;
        _hasLoaded = true;
      } else {
        // An older list response must not undo a confirmed read operation.
        _refreshAgain = true;
      }
    } catch (_) {
      if (_current(epoch)) {
        _error = 'تعذر تحميل الإشعارات. تحقق من الاتصال وأعد المحاولة.';
      }
    } finally {
      if (_current(epoch)) {
        _loading = false;
        _request = null;
        notifyListeners();
        if (_refreshAgain && _foreground) {
          _refreshAgain = false;
          unawaited(refresh());
        }
      }
    }
  }

  void invalidate() {
    if (_disposed || isGuest) return;
    if (_request != null) {
      _refreshAgain = true;
    } else {
      unawaited(refresh());
    }
  }

  void _groupEntries() {
    final byEvent = <(String, CustomerOrderStage), String>{};
    final entries = <CustomerNotification>[];
    final unreadIds = <String, List<String>>{};
    for (final row in _rows) {
      final event = row.orderEvent;
      final representativeId = event == null ? null : byEvent[event];
      if (representativeId == null) {
        if (event != null) byEvent[event] = row.id;
        entries.add(row);
      }
      if (!row.isRead) {
        (unreadIds[representativeId ?? row.id] ??= []).add(row.id);
      }
    }
    _unreadIdsByEntry = unreadIds;
    _notifications = List.unmodifiable(
      entries.map((entry) {
        final read = !unreadIds.containsKey(entry.id);
        return entry.isRead == read ? entry : entry.withReadState(read);
      }),
    );
  }

  Future<void> markRead(String id, {bool all = false}) {
    if (_disposed || isGuest) return Future.value();
    final ids = all ? [id] : _unreadIdsByEntry[id];
    if (ids == null) return Future.value();
    final key = all ? '*' : id;
    if (_readRequests.containsKey('*')) return _readRequests['*']!;
    if (_readRequests.containsKey(key)) return _readRequests[key]!;
    final request = _markRead(ids, all: all, epoch: _epoch, key: key);
    _readRequests[key] = request;
    notifyListeners();
    return request;
  }

  Future<void> _markRead(
    List<String> ids, {
    required bool all,
    required int epoch,
    required String key,
  }) async {
    final confirmed = <String>{};
    try {
      for (final id in ids) {
        if (!_current(epoch)) return;
        await Future.sync(() => _saveRead(id, all: all));
        confirmed.add(id);
      }
    } catch (_) {
      if (_current(epoch)) {
        throw Exception('تعذر تسجيل قراءة الإشعار. حاول مرة أخرى.');
      }
    } finally {
      if (_current(epoch)) {
        if (confirmed.isNotEmpty) {
          _readRevision++;
          final count = _rows
              .where((row) => confirmed.contains(row.id) && !row.isRead)
              .length;
          _rows = List.unmodifiable(
            _rows.map(
              (row) => all || confirmed.contains(row.id)
                  ? row.withReadState(true)
                  : row,
            ),
          );
          _unreadCount = all ? 0 : math.max(0, _unreadCount - count);
          _groupEntries();
          invalidate();
        }
        _readRequests.remove(key);
        notifyListeners();
      }
    }
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    _foreground = state == AppLifecycleState.resumed;
    if (_foreground) invalidate();
  }

  @override
  void dispose() {
    _disposed = true;
    _changes?.cancel();
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }
}
