String? paymentReturnOrderId(Uri uri) {
  if (uri.scheme != 'com.el7lm.sangoub' ||
      uri.host != 'payment' ||
      uri.path != '/return' ||
      uri.hasPort ||
      uri.userInfo.isNotEmpty) {
    return null;
  }
  final ids = uri.queryParametersAll['orderId'];
  if (ids == null || ids.length != 1) return null;
  final id = ids.single.toLowerCase();
  return RegExp(r'^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$').hasMatch(id)
      ? id
      : null;
}
