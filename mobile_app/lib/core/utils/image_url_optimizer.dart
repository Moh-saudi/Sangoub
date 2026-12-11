/// Rewrites image URLs from hosts that resize on the fly so the app downloads
/// a file sized for the slot it fills, in WebP, instead of the original.
class ImageUrlOptimizer {
  const ImageUrlOptimizer._();

  static const unsplashHost = 'images.unsplash.com';
  static const minWidth = 96;
  static const maxWidth = 1600;
  static const fallbackWidth = 800;
  static const quality = 70;

  /// Returns [uri] unchanged unless its host can resize; otherwise asks for
  /// [pixelWidth] physical pixels (clamped) as WebP at a lean quality.
  static Uri forWidth(Uri uri, int? pixelWidth) {
    if (uri.host != unsplashHost || !uri.path.startsWith('/photo-')) {
      return uri;
    }
    final width = (pixelWidth ?? fallbackWidth).clamp(minWidth, maxWidth);
    final params = Map<String, String>.of(uri.queryParameters)
      ..remove('auto')
      ..['w'] = '$width'
      ..['q'] = '$quality'
      ..['fm'] = 'webp';
    params.putIfAbsent('fit', () => 'crop');
    return uri.replace(queryParameters: params);
  }
}
