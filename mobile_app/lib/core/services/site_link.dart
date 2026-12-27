import '../../models/notification_tap.dart';

/// What a site address opens when the app runs as the website: a bottom tab,
/// a store, product or offers page, or the order a card payment returned to.
class SiteLink {
  const SiteLink({this.tab, this.tap, this.paidOrderId});

  /// Bottom tab: 1 stores, 2 orders, 3 account.
  final int? tab;
  final NotificationTap? tap;
  final String? paidOrderId;
}

final _uuid = RegExp(r'^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$');

String? _id(String value) {
  final id = Uri.decodeComponent(value).trim().toLowerCase();
  return _uuid.hasMatch(id) ? id : null;
}

SiteLink? siteLinkFor(Uri uri) {
  if (uri.scheme != 'https' && uri.scheme != 'http') return null;
  final parts = uri.pathSegments.where((part) => part.isNotEmpty).toList();
  if (parts.isEmpty) return null;
  final page = parts.first;
  final rest = parts.length == 2 ? _id(parts[1]) : null;

  if (page == 'checkout' && parts.length == 2 && parts[1] == 'success') {
    // Geidea adds its own orderId after the site's, so the first one is ours.
    final ids = uri.queryParametersAll['orderId'] ?? const [];
    final id = ids.isEmpty ? null : _id(ids.first);
    return id == null ? const SiteLink(tab: 2) : SiteLink(paidOrderId: id);
  }
  if (parts.length == 1) {
    switch (page) {
      case 'stores':
        return const SiteLink(tab: 1);
      case 'orders':
      case 'my-orders':
      case 'track':
        return const SiteLink(tab: 2);
      case 'account':
      case 'profile':
      case 'settings':
      case 'addresses':
        return const SiteLink(tab: 3);
      case 'offers':
        return const SiteLink(tap: NotificationTap(screen: 'offers'));
    }
    return null;
  }
  if (rest == null) return null;
  switch (page) {
    case 'stores':
      return SiteLink(
        tap: NotificationTap(screen: 'store', targetId: rest),
      );
    case 'products':
    case 'product':
      return SiteLink(
        tap: NotificationTap(screen: 'product', targetId: rest),
      );
  }
  return null;
}
