import 'dart:convert';
import 'dart:io';

import 'package:cached_network_image/cached_network_image.dart';
import 'package:flutter/material.dart';
import 'package:flutter_avif/flutter_avif.dart';
import 'package:http/http.dart' show ClientException;
import '../core/constants/colors.dart';
import '../core/services/cloudflare_r2_service.dart';
import '../core/utils/image_url_optimizer.dart';
import 'customer_skeleton.dart';

class AppImage extends StatelessWidget {
  final String? urlOrPath;
  final double? width;
  final double? height;
  final BoxFit fit;
  final BorderRadius? borderRadius;
  final IconData fallbackIcon;
  final Widget? fallback;

  const AppImage({
    super.key,
    required this.urlOrPath,
    this.width,
    this.height,
    this.fit = BoxFit.cover,
    this.borderRadius,
    this.fallbackIcon = Icons.fastfood_rounded,
    this.fallback,
  });

  Widget _buildFallback(BuildContext context) {
    if (fallback != null) {
      return SizedBox(width: width, height: height, child: fallback);
    }
    return Container(
      width: width,
      height: height,
      decoration: BoxDecoration(
        color: const Color(0xFFF1F5F9),
        borderRadius: borderRadius,
      ),
      alignment: Alignment.center,
      child: Icon(
        fallbackIcon,
        color: AppColors.textMuted.withValues(alpha: 0.5),
        size: (width != null && width! < 40) ? 18 : 28,
      ),
    );
  }

  Widget _imageFrame(
    BuildContext context,
    Widget child,
    int? frame,
    bool wasSynchronouslyLoaded,
  ) => wasSynchronouslyLoaded || frame != null
      ? child
      : SkeletonShape(width: width, height: height, radius: 0);

  Widget _buildNetworkImage(BuildContext context, Uri uri) {
    // Decode at the size the image occupies, never at the file's full
    // resolution. Without an explicit width, the screen width is the bound.
    final explicit = width;
    final logicalWidth = explicit != null && explicit.isFinite && explicit > 0
        ? explicit
        : MediaQuery.maybeSizeOf(context)?.width;
    return _buildSizedNetworkImage(context, uri, logicalWidth);
  }

  Widget _buildSizedNetworkImage(
    BuildContext context,
    Uri uri,
    double? logicalWidth,
  ) {
    final avif = uri.path.toLowerCase().endsWith('.avif');
    final url = _sizedUrl(context, uri, logicalWidth);
    final cacheWidth = _cacheWidth(context, logicalWidth);
    final legacyProduct =
        uri.origin == Uri.parse(CloudflareR2Service.publicSiteOrigin).origin &&
        uri.path.startsWith('/products/');
    return _buildImage(
      _networkProvider(uri, url, cacheWidth),
      (context, error, stackTrace) {
        // Both providers share the original disk entry for older mislabeled
        // AVIF files, so the fallback does not re-download the image.
        if (!avif &&
            legacyProduct &&
            error is! NetworkImageLoadException &&
            error is! IOException &&
            error is! ClientException) {
          return _buildImage(
            CachedNetworkAvifImageProvider(url),
            (context, _, _) => _buildFallback(context),
          );
        }
        return _buildFallback(context);
      },
    );
  }

  /// Bucket nearby sizes so equivalent cards share one decoded cache entry.
  static int? _cacheWidth(BuildContext context, double? logicalWidth) {
    final pixelRatio = MediaQuery.maybeDevicePixelRatioOf(context) ?? 1;
    return logicalWidth != null && logicalWidth.isFinite && logicalWidth > 0
        ? (logicalWidth * pixelRatio / 64).ceil() * 64
        : null;
  }

  static String _sizedUrl(BuildContext context, Uri uri, double? logicalWidth) =>
      ImageUrlOptimizer.forWidth(
        uri,
        _cacheWidth(context, logicalWidth),
      ).toString();

  static ImageProvider _networkProvider(Uri uri, String url, int? cacheWidth) =>
      uri.path.toLowerCase().endsWith('.avif')
      ? CachedNetworkAvifImageProvider(url)
      : ResizeImage.resizeIfNeeded(
          cacheWidth,
          null,
          CachedNetworkImageProvider(url),
        );

  /// Loads a network image into memory at the size an [AppImage] without an
  /// explicit width draws it, so a widget shown afterwards paints it in its
  /// first frame instead of a placeholder. Returns false when the image
  /// cannot be loaded within [timeout].
  static Future<bool> precache(
    BuildContext context,
    String? urlOrPath, {
    Duration timeout = const Duration(seconds: 8),
  }) async {
    final image = urlOrPath?.trim() ?? '';
    if (image.isEmpty || image.startsWith('data:')) return image.isNotEmpty;
    final resolved = image.startsWith('http://') ||
            image.startsWith('https://') ||
            image.startsWith('assets/')
        ? image
        : CloudflareR2Service.getMediaUrl(image);
    final ImageProvider provider;
    if (resolved.startsWith('assets/')) {
      provider = AssetImage(resolved);
    } else {
      final uri = Uri.tryParse(resolved);
      if (uri == null || !uri.hasAuthority || uri.host.isEmpty) return false;
      final logicalWidth = MediaQuery.maybeSizeOf(context)?.width;
      provider = _networkProvider(
        uri,
        _sizedUrl(context, uri, logicalWidth),
        _cacheWidth(context, logicalWidth),
      );
    }
    var failed = false;
    try {
      await precacheImage(
        provider,
        context,
        onError: (_, _) => failed = true,
      ).timeout(timeout);
    } catch (_) {
      return false;
    }
    return !failed;
  }

  Widget _buildImage(ImageProvider image, ImageErrorWidgetBuilder onError) =>
      Image(
        image: image,
        width: width,
        height: height,
        fit: fit,
        frameBuilder: _imageFrame,
        errorBuilder: onError,
      );

  @override
  Widget build(BuildContext context) {
    final image = urlOrPath?.trim() ?? '';
    if (image.isEmpty) {
      return _buildFallback(context);
    }

    final dataImage = RegExp(
      r'^data:image/[^;]+;base64,(.*)$',
      dotAll: true,
    ).firstMatch(image);
    Widget imgWidget;
    if (dataImage != null) {
      try {
        imgWidget = Image.memory(
          base64Decode(dataImage.group(1)!),
          width: width,
          height: height,
          fit: fit,
          frameBuilder: _imageFrame,
          errorBuilder: (context, error, stackTrace) => _buildFallback(context),
        );
      } on FormatException {
        return _buildFallback(context);
      }
    } else {
      final isDirectImage =
          image.startsWith('http://') || image.startsWith('https://');
      final isFlutterAsset = image.startsWith('assets/');
      final resolvedImage = isDirectImage || isFlutterAsset
          ? image
          : CloudflareR2Service.getMediaUrl(image);

      if (resolvedImage.startsWith('http://') ||
          resolvedImage.startsWith('https://')) {
        final uri = Uri.tryParse(resolvedImage);
        if (uri == null || !uri.hasAuthority || uri.host.isEmpty) {
          return _buildFallback(context);
        }
        imgWidget = _buildNetworkImage(context, uri);
      } else {
        imgWidget = Image.asset(
          resolvedImage,
          width: width,
          height: height,
          fit: fit,
          frameBuilder: _imageFrame,
          errorBuilder: (context, error, stackTrace) => _buildFallback(context),
        );
      }
    }

    if (borderRadius != null) {
      return ClipRRect(borderRadius: borderRadius!, child: imgWidget);
    }
    return imgWidget;
  }
}
