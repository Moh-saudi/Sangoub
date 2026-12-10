import 'dart:convert';

import 'package:shared_preferences/shared_preferences.dart';

import '../../models/volt_request.dart';

/// Unsent Volt courier trip, kept so the customer can resume it later.
class VoltCourierDraft {
  const VoltCourierDraft({
    this.pickup,
    this.destination,
    this.description = '',
    this.requestId,
    this.dismissedRequestId,
  });

  final VoltPoint? pickup;
  final VoltPoint? destination;
  final String description;

  /// Client-generated id reused when a request send is retried, so the
  /// server never creates two trips for one tap.
  final String? requestId;

  /// A finished request the customer closed; it is not shown as active.
  final String? dismissedRequestId;

  static const empty = VoltCourierDraft();

  bool get hasContent =>
      pickup != null ||
      destination != null ||
      description.trim().isNotEmpty ||
      requestId != null;

  bool get readyToSend =>
      pickup?.hasCoordinates == true &&
      destination?.hasCoordinates == true &&
      !pickup!.samePlaceAs(destination) &&
      description.trim().length >= 3 &&
      description.trim().length <= 300;

  VoltCourierDraft copyWith({
    VoltPoint? Function()? pickup,
    VoltPoint? Function()? destination,
    String? description,
    String? Function()? requestId,
    String? Function()? dismissedRequestId,
  }) => VoltCourierDraft(
    pickup: pickup == null ? this.pickup : pickup(),
    destination: destination == null ? this.destination : destination(),
    description: description ?? this.description,
    requestId: requestId == null ? this.requestId : requestId(),
    dismissedRequestId: dismissedRequestId == null
        ? this.dismissedRequestId
        : dismissedRequestId(),
  );

  /// Clears the trip but remembers which finished request was dismissed.
  VoltCourierDraft cleared({String? dismiss}) =>
      VoltCourierDraft(dismissedRequestId: dismiss ?? dismissedRequestId);

  Map<String, dynamic> toJson() => {
    if (pickup != null) 'pickup': pickup!.toJson(),
    if (destination != null) 'destination': destination!.toJson(),
    'description': description,
    if (requestId != null) 'requestId': requestId,
    if (dismissedRequestId != null) 'dismissedRequestId': dismissedRequestId,
  };

  static VoltCourierDraft fromJson(Object? raw) {
    if (raw is! Map || raw['description'] is! String) return empty;
    String? text(Object? value) =>
        value is String && value.isNotEmpty ? value : null;
    return VoltCourierDraft(
      pickup: VoltPoint.tryParse(raw['pickup']),
      destination: VoltPoint.tryParse(raw['destination']),
      description: raw['description'] as String,
      requestId: text(raw['requestId']),
      dismissedRequestId: text(raw['dismissedRequestId']),
    );
  }
}

/// Persists the Volt draft per account (`guest` before sign-in). A guest
/// draft moves to the account that signs in, like the web `useVoltDraft`.
class VoltDraftStore {
  VoltDraftStore(this._preferences);

  final SharedPreferences? _preferences;
  static const _prefix = 'sangoub_volt_draft_v1:';

  static String keyFor(String? userId) =>
      '$_prefix${userId == null || userId.isEmpty ? 'guest' : userId}';

  VoltCourierDraft read(String? userId) {
    final stored = _preferences?.getString(keyFor(userId));
    if (stored == null) return VoltCourierDraft.empty;
    try {
      return VoltCourierDraft.fromJson(jsonDecode(stored));
    } on FormatException {
      return VoltCourierDraft.empty;
    }
  }

  Future<void> write(String? userId, VoltCourierDraft draft) async {
    final preferences = _preferences;
    if (preferences == null) return;
    final key = keyFor(userId);
    if (draft.hasContent || draft.dismissedRequestId != null) {
      await preferences.setString(key, jsonEncode(draft.toJson()));
    } else {
      await preferences.remove(key);
    }
  }

  /// Returns the draft for [userId], adopting the guest draft on sign-in.
  Future<VoltCourierDraft> adoptGuestDraft(String userId) async {
    final own = read(userId);
    if (own.hasContent) return own;
    final guest = read(null);
    if (!guest.hasContent) return own;
    await write(userId, guest);
    await _preferences?.remove(keyFor(null));
    return guest;
  }
}

/// Unsent grouped-order list ("طلب مجمّع"): the list text, whether it is in
/// review, and the product chosen for each line (by line index).
class VoltShoppingDraft {
  const VoltShoppingDraft({
    this.text = '',
    this.reviewing = false,
    this.choices = const {},
  });

  final String text;
  final bool reviewing;
  final Map<int, String> choices;

  static const empty = VoltShoppingDraft();

  bool get hasContent => text.trim().isNotEmpty;

  VoltShoppingDraft copyWith({
    String? text,
    bool? reviewing,
    Map<int, String>? choices,
  }) => VoltShoppingDraft(
    text: text ?? this.text,
    reviewing: reviewing ?? this.reviewing,
    choices: choices ?? this.choices,
  );

  Map<String, dynamic> toJson() => {
    'text': text,
    'reviewing': reviewing,
    'choices': {
      for (final MapEntry(:key, :value) in choices.entries)
        if (value.isNotEmpty) '$key': value,
    },
  };

  static VoltShoppingDraft fromJson(Object? raw) {
    if (raw is! Map || raw['text'] is! String) return empty;
    final rawChoices = raw['choices'];
    return VoltShoppingDraft(
      text: raw['text'] as String,
      reviewing: raw['reviewing'] == true,
      choices: {
        if (rawChoices is Map)
          for (final MapEntry(:key, :value) in rawChoices.entries)
            if (int.tryParse('$key') case final index?)
              if (value is String && value.isNotEmpty) index: value,
      },
    );
  }
}

/// Persists the grouped-order list per account; a guest list moves to the
/// account that signs in, like the courier draft.
class VoltShoppingDraftStore {
  VoltShoppingDraftStore(this._preferences);

  final SharedPreferences? _preferences;
  static const _prefix = 'sangoub_volt_shopping_v1:';

  static String keyFor(String? userId) =>
      '$_prefix${userId == null || userId.isEmpty ? 'guest' : userId}';

  VoltShoppingDraft read(String? userId) {
    final stored = _preferences?.getString(keyFor(userId));
    if (stored == null) return VoltShoppingDraft.empty;
    try {
      return VoltShoppingDraft.fromJson(jsonDecode(stored));
    } on FormatException {
      return VoltShoppingDraft.empty;
    }
  }

  Future<void> write(String? userId, VoltShoppingDraft draft) async {
    final preferences = _preferences;
    if (preferences == null) return;
    final key = keyFor(userId);
    if (draft.hasContent) {
      await preferences.setString(key, jsonEncode(draft.toJson()));
    } else {
      await preferences.remove(key);
    }
  }

  Future<VoltShoppingDraft> adoptGuestDraft(String userId) async {
    final own = read(userId);
    if (own.hasContent) return own;
    final guest = read(null);
    if (!guest.hasContent) return own;
    await write(userId, guest);
    await _preferences?.remove(keyFor(null));
    return guest;
  }
}
