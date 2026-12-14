import '../../widgets/customer_campaign_tile.dart';
import '../../widgets/merchant_logo_card.dart';
import '../../widgets/storefront_rail.dart';
import 'dart:async';

import 'package:cached_network_image/cached_network_image.dart';
import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart' show ScrollCacheExtent;
import 'package:google_fonts/google_fonts.dart';
import 'package:provider/provider.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:smooth_page_indicator/smooth_page_indicator.dart';

import '../../core/constants/colors.dart';
import '../../core/services/accurate_location.dart';
import '../../core/theme/app_theme.dart';
import '../../models/product_model.dart';
import '../../models/customer_product_filter.dart';
import '../../providers/app_config_provider.dart';
import '../../providers/auth_provider.dart';
import '../../providers/cart_provider.dart';
import '../../providers/catalog_provider.dart';
import '../../widgets/app_image.dart';
import '../../widgets/cart_store_switch.dart';
import '../../widgets/catalog_product_card.dart';
import '../../widgets/checkout_totals.dart';
import '../../widgets/customer_offers_entry.dart';
import '../../widgets/customer_reorder_rail.dart';
import '../../widgets/favorite_button.dart';
import '../../widgets/launch_popup.dart';
import '../../providers/customer_shell_controller.dart';
import '../profile/customer_legal_screen.dart';
import 'offers_screen.dart';
import 'product_details_screen.dart';
import '../../widgets/customer_skeleton.dart';

/// Where the phone is now, for choosing launch popups; tests replace it.
@visibleForTesting
Future<LocationFix?> Function() launchPopupLocation = currentLocationIfAllowed;

/// Loads the popup image before the popup opens; tests replace it.
@visibleForTesting
Future<bool> Function(BuildContext context, String image) launchPopupPrecache =
    AppImage.precache;

class StorefrontHomeTab extends StatefulWidget {
  const StorefrontHomeTab({
    super.key,
    required this.onOpenStore,
    required this.onSeeStores,
    required this.isVisible,
    this.reorderProducts = const [],
  });

  /// Products for the "order again" rail, from the customer's past orders.
  final List<ProductModel> reorderProducts;
  final ValueChanged<String> onOpenStore;
  final VoidCallback onSeeStores;
  final bool isVisible;

  @override
  State<StorefrontHomeTab> createState() => _StorefrontHomeTabState();
}

class _StorefrontHomeTabState extends State<StorefrontHomeTab> {
  String _selectedCategory = 'الكل';
  String _activeProductFilter = 'all';

  /// Products shown in the home grid; grows by [_catalogStep] as the
  /// customer nears the end, so the page renders quickly at any catalog size.
  static const _catalogStep = 24;
  int _catalogShown = _catalogStep;
  bool _growScheduled = false;

  void _growCatalog(int total) {
    if (_growScheduled || _catalogShown >= total) return;
    _growScheduled = true;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _growScheduled = false;
      if (mounted) setState(() => _catalogShown += _catalogStep);
    });
  }

  final PageController _offersPageController = PageController(
    viewportFraction: .92,
  );

  /// Width / height of each banner image. The slider is sized to the tallest
  /// banner so every design, text and all, is shown whole instead of cropped.
  final Map<String, double> _bannerAspects = {};

  void _measureBanner(String url) {
    if (_bannerAspects.containsKey(url) || !url.startsWith('http')) return;
    if (url.toLowerCase().endsWith('.avif')) return;
    _bannerAspects[url] = double.nan;
    final stream = CachedNetworkImageProvider(
      url,
    ).resolve(ImageConfiguration.empty);
    late final ImageStreamListener listener;
    listener = ImageStreamListener((info, _) {
      stream.removeListener(listener);
      final ratio = info.image.width / info.image.height;
      if (mounted && ratio.isFinite && ratio > 0) {
        setState(() => _bannerAspects[url] = ratio);
      }
    }, onError: (_, _) => stream.removeListener(listener));
    stream.addListener(listener);
  }

  /// The narrowest (tallest) measured banner shape, kept to usual shapes.
  double? _sliderAspect(List<Map<String, dynamic>> banners) {
    double? tallest;
    for (final banner in banners) {
      final url = '${banner['imageUrl'] ?? banner['image'] ?? ''}';
      _measureBanner(url);
      final ratio = _bannerAspects[url];
      if (ratio == null || ratio.isNaN) continue;
      if (tallest == null || ratio < tallest) tallest = ratio;
    }
    return tallest?.clamp(1.5, 3.2);
  }

  int _currentOfferIndex = 0;
  final _catalogAnchor = GlobalKey();
  Timer? _offersTimer;

  @override
  void initState() {
    super.initState();
    // Auto slide only when live campaigns are available.
    _offersTimer = Timer.periodic(const Duration(seconds: 4), (timer) {
      if (!widget.isVisible) return;
      final count = context.read<AppConfigProvider>().offersBanners.length;
      if (count > 1 &&
          context.read<AppConfigProvider>().sliderIsAutomatic &&
          _offersPageController.hasClients) {
        int nextPage = (_currentOfferIndex + 1) % count;
        _offersPageController.animateToPage(
          nextPage,
          duration: const Duration(milliseconds: 400),
          curve: Curves.easeInOut,
        );
      }
    });
  }

  @override
  void dispose() {
    _offersTimer?.cancel();
    _popupRetry?.cancel();
    _offersPageController.dispose();
    super.dispose();
  }

  /// What the launch popups were last asked for: content revision,
  /// customer and delivery location.
  String? _popupKey;
  Timer? _popupRetry;

  /// Asks the server which dashboard popups fit this customer and shows the
  /// first one not already seen, once the home screen is on screen. Asks
  /// again when the dashboard content, the customer or the delivery
  /// address changes; at most one popup shows per app opening.
  void _maybeShowLaunchPopup(
    AppConfigProvider config,
    CartProvider cart,
    String? userId,
  ) {
    if (!widget.isVisible || config.isLoading) return;
    if (LaunchPopupMemory.shownThisRun) return;
    final ministry = cart.selectedMinistry.trim();
    final location = ministry.isNotEmpty
        ? ministry
        : cart.selectedAddressLine.trim();
    final latitude = cart.selectedLatitude;
    final longitude = cart.selectedLongitude;
    final key =
        '${config.contentRevision}|${userId ?? ''}|$latitude|$longitude|$location';
    if (_popupKey == key) return;
    _popupKey = key;
    WidgetsBinding.instance.addPostFrameCallback((_) async {
      // Where the customer is right now comes first, so a popup for the
      // government district shows to someone standing there; then the
      // delivery address chosen in the cart.
      final here = await launchPopupLocation().timeout(
        const Duration(seconds: 6),
        onTimeout: () => null,
      );
      if (!mounted || _popupKey != key) return;
      final popups = await config.launchPopupsForMe(
        latitude: here?.latitude ?? latitude,
        longitude: here?.longitude ?? longitude,
        location: location,
      );
      if (!mounted || _popupKey != key || popups.isEmpty) return;
      SharedPreferences? preferences;
      try {
        preferences = await SharedPreferences.getInstance();
      } catch (_) {
        // Without device storage the popup is still shown, once per launch.
      }
      final memory = LaunchPopupMemory(preferences);
      Map<String, dynamic>? popup;
      for (final candidate in popups) {
        if (memory.shouldShow(candidate)) {
          popup = candidate;
          break;
        }
      }
      if (popup == null || !mounted) return;
      // Load the image first so the popup opens at its final size with the
      // picture in place, not as an empty frame that then shrinks.
      final loaded = await launchPopupPrecache(context, '${popup['imageUrl']}');
      if (!loaded) {
        debugPrint('Launch popup image did not load; popup skipped.');
        return;
      }
      await Future<void>.delayed(const Duration(milliseconds: 500));
      if (!mounted || _popupKey != key || LaunchPopupMemory.shownThisRun) {
        return;
      }
      final route = ModalRoute.of(context);
      if (!widget.isVisible || (route != null && !route.isCurrent)) {
        // Another screen or sheet is on top (a permission prompt at start,
        // for one); look again shortly instead of waiting for a rebuild.
        _popupKey = null;
        _popupRetry?.cancel();
        _popupRetry = Timer(const Duration(seconds: 2), () {
          if (mounted) {
            _maybeShowLaunchPopup(
              context.read<AppConfigProvider>(),
              context.read<CartProvider>(),
              userId,
            );
          }
        });
        return;
      }
      await memory.markShown(popup);
      if (!mounted) return;
      final id = '${popup['id']}';
      unawaited(config.recordLaunchPopupEvent(id, 'view'));
      if (await showLaunchPopup(context, popup)) {
        unawaited(config.recordLaunchPopupEvent(id, 'tap'));
        if (mounted) _openCampaign(popup);
      }
    });
  }

  void _openProductDetails(ProductModel product) {
    unawaited(showProductDetailsModal(context, product));
  }

  void _openOffers() {
    Navigator.of(
      context,
    ).push<void>(MaterialPageRoute(builder: (_) => const OffersScreen()));
  }

  void _scrollToCatalog() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted || _catalogAnchor.currentContext == null) return;
      Scrollable.ensureVisible(
        _catalogAnchor.currentContext!,
        duration: const Duration(milliseconds: 300),
        alignment: 0,
      );
    });
  }

  void _openCampaign(Map<String, dynamic> campaign) {
    final type = (campaign['targetType'] ?? '').toString();
    final target = (campaign['targetId'] ?? '').toString();
    final catalog = context.read<CatalogProvider>();
    if (type == 'none') return;
    if (type == 'offers') {
      _openOffers();
      return;
    }
    if (type == 'category' && target.isNotEmpty) {
      final categories = context.read<AppConfigProvider>().marketCategories;
      final match = categories.where(
        (entry) => entry['code'] == target || entry['name'] == target,
      );
      final category = match.isEmpty ? target : match.first['name']!;
      setState(() {
        _selectedCategory = category;
        _activeProductFilter = 'all';
      });
      catalog.setCategory(category);
      _scrollToCatalog();
      return;
    }
    if (type == 'store') {
      if (target.isEmpty) {
        widget.onSeeStores();
        return;
      }
      if (catalog.getStoreById(target) != null) {
        widget.onOpenStore(target);
        return;
      }
    }
    if (type == 'product') {
      final product = catalog.getProductById(target);
      if (product != null) {
        _openProductDetails(product);
        return;
      }
    }
    final uri = Uri.tryParse((campaign['targetPath'] ?? '').toString());
    if (uri != null && !uri.hasScheme && !uri.hasAuthority) {
      final path = uri.path;
      if (path == '/stores') {
        widget.onSeeStores();
        return;
      }
      if (path.startsWith('/stores/')) {
        final id = Uri.decodeComponent(path.substring('/stores/'.length));
        if (catalog.getStoreById(id) != null) {
          widget.onOpenStore(id);
          return;
        }
      }
      final root = {
        '/': 0,
        '/account': 3,
        '/profile': 3,
        '/my-orders': 2,
        '/orders': 2,
      };
      if (root.containsKey(path)) {
        context.read<CustomerShellController>().select(context, root[path]!);
        return;
      }
      if (['/terms', '/privacy', '/careers'].contains(path)) {
        Navigator.push(
          context,
          MaterialPageRoute(
            builder: (_) => CustomerLegalScreen(initialTab: path.substring(1)),
          ),
        );
        return;
      }
      if (path == '/offers') {
        _openOffers();
        return;
      }
    }
    ScaffoldMessenger.of(context).showSnackBar(
      const SnackBar(content: Text('هذا المحتوى غير متاح حالياً.')),
    );
  }

  Widget _quantityButton({
    required IconData icon,
    required VoidCallback onPressed,
    required bool filled,
  }) {
    return SizedBox(
      width: 26,
      height: 26,
      child: Material(
        color: filled ? AppColors.primary : const Color(0xFFFFF2EC),
        borderRadius: BorderRadius.circular(8),
        child: InkWell(
          onTap: onPressed,
          borderRadius: BorderRadius.circular(8),
          child: Icon(
            icon,
            size: 15,
            color: filled ? Colors.white : AppColors.primary,
          ),
        ),
      ),
    );
  }

  Widget _popularProductControl(ProductModel product, CartProvider cart) {
    final store = context.read<CatalogProvider>().getStoreById(product.storeId);
    if (store?.isOpen != true) {
      return Tooltip(
        message: store?.isBusy == true
            ? 'المتجر متوقف مؤقتاً'
            : 'المتجر مغلق حالياً',
        child: const Icon(
          Icons.lock_outline_rounded,
          color: AppColors.textMuted,
          size: 19,
        ),
      );
    }
    final matchingItems = cart.items.values
        .where((item) => item.productId == product.id)
        .toList();
    final quantity = matchingItems.fold<int>(
      0,
      (sum, item) => sum + item.quantity,
    );
    if (quantity == 0) {
      return _quantityButton(
        icon: Icons.add,
        filled: false,
        onPressed: () {
          if (product.optionGroups.isNotEmpty) {
            _openProductDetails(product);
          } else if (product.storeId.isNotEmpty) {
            addProductWithStoreSwitch(context, product);
          }
        },
      );
    }
    final item = matchingItems.first;
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        _quantityButton(
          icon: Icons.remove,
          filled: false,
          onPressed: () => cart.removeSingleItem(item.id),
        ),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 4),
          child: Text(
            '$quantity',
            style: GoogleFonts.cairo(
              fontSize: 10,
              fontWeight: FontWeight.bold,
              color: AppColors.primary,
            ),
          ),
        ),
        _quantityButton(
          icon: Icons.add,
          filled: true,
          onPressed: () {
            if (product.optionGroups.isNotEmpty) {
              _openProductDetails(product);
            } else {
              addProductWithStoreSwitch(context, product);
            }
          },
        ),
      ],
    );
  }

  Widget _buildCatalogFilterChip(String label, String value) {
    final selected = _activeProductFilter == value;
    return Padding(
      padding: const EdgeInsetsDirectional.only(end: 6),
      child: InkWell(
        onTap: () => setState(() {
          _activeProductFilter = value;
          _catalogShown = _catalogStep;
        }),
        borderRadius: BorderRadius.circular(12),
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
          decoration: BoxDecoration(
            color: selected ? const Color(0xFF111827) : Colors.white,
            border: Border.all(
              color: selected
                  ? const Color(0xFF111827)
                  : const Color(0xFFE5E7EB),
            ),
            borderRadius: BorderRadius.circular(12),
          ),
          child: Text(
            label,
            maxLines: 1,
            style: GoogleFonts.cairo(
              fontSize: AppTheme.filterLabelSize,
              height: 1.2,
              fontWeight: FontWeight.bold,
              color: selected ? Colors.white : const Color(0xFF374151),
            ),
          ),
        ),
      ),
    );
  }

  void _showAllPopularMealsSheet(
    BuildContext context,
    List<ProductModel> meals,
    String sectionTitle,
  ) {
    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      enableDrag: true,
      isDismissible: true,
      useSafeArea: true,
      builder: (ctx) {
        return DraggableScrollableSheet(
          initialChildSize: 0.75,
          minChildSize: 0.25,
          maxChildSize: 0.95,
          expand: false,
          snap: true,
          snapSizes: const [0.5, 0.75, 0.95],
          shouldCloseOnMinExtent: true,
          builder: (context, scrollController) {
            return Container(
              decoration: const BoxDecoration(
                color: Colors.white,
                borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
              ),
              child: Column(
                children: [
                  // مقبض السحب لأسفل مع التعرف على سحب الإصبع للإغلاق
                  GestureDetector(
                    behavior: HitTestBehavior.opaque,
                    onVerticalDragUpdate: (details) {
                      if (details.primaryDelta != null &&
                          details.primaryDelta! > 10) {
                        Navigator.of(ctx).pop();
                      }
                    },
                    child: Container(
                      width: double.infinity,
                      padding: const EdgeInsets.symmetric(vertical: 12),
                      color: Colors.transparent,
                      child: Center(
                        child: Container(
                          width: 48,
                          height: 5,
                          decoration: BoxDecoration(
                            color: const Color(0xFFCBD5E1),
                            borderRadius: BorderRadius.circular(3),
                          ),
                        ),
                      ),
                    ),
                  ),
                  Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 16),
                    child: Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Row(
                          children: [
                            IconButton(
                              icon: const Icon(
                                Icons.keyboard_arrow_down_rounded,
                                size: 30,
                                color: AppColors.navy,
                              ),
                              padding: EdgeInsets.zero,
                              constraints: const BoxConstraints(),
                              tooltip: 'إغلاق القائمة',
                              onPressed: () => Navigator.of(ctx).pop(),
                            ),
                            const SizedBox(width: 8),
                            const Icon(
                              Icons.local_fire_department_rounded,
                              size: 18,
                              color: AppColors.primary,
                            ),
                            const SizedBox(width: 4),
                            Text(
                              sectionTitle,
                              style: GoogleFonts.cairo(
                                fontSize: 16,
                                fontWeight: FontWeight.bold,
                                color: AppColors.navy,
                              ),
                            ),
                          ],
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 8),
                  const Divider(height: 1),
                  Expanded(
                    child: ListView.separated(
                      controller: scrollController,
                      padding: const EdgeInsets.all(16),
                      itemCount: meals.length,
                      separatorBuilder: (_, _) => const SizedBox(height: 12),
                      itemBuilder: (context, index) {
                        final meal = meals[index];
                        return InkWell(
                          onTap: () {
                            Navigator.of(ctx).pop();
                            _openProductDetails(meal);
                          },
                          borderRadius: BorderRadius.circular(16),
                          child: Container(
                            padding: const EdgeInsets.all(12),
                            decoration: BoxDecoration(
                              color: const Color(0xFFF8FAFC),
                              borderRadius: BorderRadius.circular(16),
                              border: Border.all(
                                color: const Color(0xFFE2E8F0),
                              ),
                            ),
                            child: Row(
                              children: [
                                ClipRRect(
                                  borderRadius: BorderRadius.circular(12),
                                  child: meal.effectiveImageUrl.isNotEmpty
                                      ? AppImage(
                                          urlOrPath: meal.effectiveImageUrl,
                                          width: 72,
                                          height: 72,
                                          fit: BoxFit.cover,
                                          borderRadius: BorderRadius.circular(
                                            12,
                                          ),
                                        )
                                      : Container(
                                          width: 72,
                                          height: 72,
                                          color: const Color(0xFFE2E8F0),
                                          child: const Icon(
                                            Icons.fastfood_rounded,
                                            color: AppColors.textMuted,
                                          ),
                                        ),
                                ),
                                const SizedBox(width: 14),
                                Expanded(
                                  child: Column(
                                    crossAxisAlignment:
                                        CrossAxisAlignment.start,
                                    children: [
                                      Text(
                                        meal.name,
                                        maxLines: 2,
                                        overflow: TextOverflow.ellipsis,
                                        style: GoogleFonts.cairo(
                                          fontSize: AppTheme.catalogTitleSize,
                                          height: 1.25,
                                          fontWeight: FontWeight.bold,
                                          color: AppColors.navy,
                                        ),
                                      ),
                                      Text(
                                        meal.storeName,
                                        maxLines: 1,
                                        overflow: TextOverflow.ellipsis,
                                        style: GoogleFonts.cairo(
                                          fontSize:
                                              AppTheme.catalogMetadataSize,
                                          color: AppColors.textSecondary,
                                        ),
                                      ),
                                      const SizedBox(height: 6),
                                      Wrap(
                                        spacing: 8,
                                        runSpacing: 4,
                                        crossAxisAlignment:
                                            WrapCrossAlignment.center,
                                        children: [
                                          Text(
                                            formatCheckoutMoney(meal.price),
                                            style: GoogleFonts.cairo(
                                              fontSize:
                                                  AppTheme.catalogPriceSize,
                                              fontWeight: FontWeight.w900,
                                              color: AppColors.primary,
                                            ),
                                          ),
                                          Container(
                                            padding: const EdgeInsets.symmetric(
                                              horizontal: 10,
                                              vertical: 4,
                                            ),
                                            decoration: BoxDecoration(
                                              color: AppColors.primary,
                                              borderRadius:
                                                  BorderRadius.circular(8),
                                            ),
                                            child: Text(
                                              'عرض التفاصيل',
                                              style: GoogleFonts.cairo(
                                                fontSize:
                                                    AppTheme.filterLabelSize,
                                                fontWeight: FontWeight.bold,
                                                color: Colors.white,
                                              ),
                                            ),
                                          ),
                                        ],
                                      ),
                                    ],
                                  ),
                                ),
                              ],
                            ),
                          ),
                        );
                      },
                    ),
                  ),
                ],
              ),
            );
          },
        );
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    final cart = context.watch<CartProvider>();
    final catalog = context.watch<CatalogProvider>();
    final appConfig = context.watch<AppConfigProvider>();
    _maybeShowLaunchPopup(
      appConfig,
      cart,
      context.watch<AuthProvider?>()?.currentUser?.id,
    );
    final stores = MerchantLogoCard.byAvailability(catalog.stores);
    final products = catalog.products;
    final searching = catalog.searchQuery.isNotEmpty;
    if (stores.isEmpty && products.isEmpty && catalog.isLoading) {
      return const CustomerSkeleton(
        layout: CustomerSkeletonLayout.home,
        label: 'جارٍ تحميل المتجر…',
      );
    }
    if (stores.isEmpty && products.isEmpty && catalog.errorMessage != null) {
      return CustomScrollView(
        keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
        slivers: [
          SliverFillRemaining(
            hasScrollBody: false,
            child: Center(
              child: _CatalogStatus(
                message: 'تعذّر تحميل المتجر',
                icon: Icons.cloud_off_outlined,
                actionLabel: 'إعادة المحاولة',
                onAction: catalog.refresh,
              ),
            ),
          ),
        ],
      );
    }
    if (searching) {
      final results = catalog.filteredProducts;
      final query = catalog.searchQuery.toLowerCase();
      final matchingStores = catalog.stores
          .where(
            (store) =>
                store.name.toLowerCase().contains(query) ||
                store.type.toLowerCase().contains(query),
          )
          .toList();
      return CustomScrollView(
        scrollCacheExtent: const ScrollCacheExtent.pixels(400),
        key: ValueKey('catalog-search-${catalog.searchQuery}'),
        keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
        slivers: [
          SliverToBoxAdapter(
            child: Padding(
              padding: const EdgeInsets.all(12),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text(
                    'نتائج البحث (${results.length + matchingStores.length})',
                    style: GoogleFonts.cairo(
                      fontSize: 13,
                      fontWeight: FontWeight.w900,
                      color: AppColors.navy,
                    ),
                  ),
                  if (matchingStores.isNotEmpty)
                    Wrap(
                      spacing: 6,
                      children: [
                        for (final store in matchingStores)
                          TextButton.icon(
                            onPressed: () => widget.onOpenStore(store.id),
                            icon: const Icon(
                              Icons.storefront_outlined,
                              size: 16,
                            ),
                            label: Text(
                              '${store.name} • ${store.statusLabel}',
                              style: GoogleFonts.cairo(fontSize: 11),
                            ),
                          ),
                      ],
                    ),
                  if (results.isEmpty && matchingStores.isEmpty)
                    _CatalogStatus(
                      message: catalog.errorMessage != null
                          ? 'تعذّر تحديث النتائج'
                          : 'لا توجد نتائج مطابقة',
                      icon: catalog.errorMessage != null
                          ? Icons.cloud_off_outlined
                          : Icons.search_off_rounded,
                      actionLabel: 'إعادة المحاولة',
                      onAction: catalog.errorMessage != null
                          ? catalog.refresh
                          : null,
                    ),
                ],
              ),
            ),
          ),
          if (results.isNotEmpty)
            SliverPadding(
              padding: const EdgeInsets.symmetric(horizontal: 12),
              sliver: SliverGrid.builder(
                gridDelegate: CatalogProductCard.gridDelegate(context),
                itemCount: results.length,
                itemBuilder: (_, index) => CatalogProductCard(
                  product: results[index],
                  onOpen: () => _openProductDetails(results[index]),
                ),
              ),
            ),
          const SliverToBoxAdapter(child: SizedBox(height: 16)),
        ],
      );
    }
    final filteredProducts = catalog.filteredProducts.where((product) {
      switch (_activeProductFilter) {
        case 'popular':
          return product.isPopular ||
              (product.badge?.contains('طلب') ?? false) ||
              (product.badge?.contains('الأكثر') ?? false);
        case 'offers':
          return CustomerProductFilter.offer(
            product,
            storeClosed: !catalog.canOrderFromStore(product.storeId),
          );
        case 'fast':
          return CustomerProductFilter.fast(product);
        default:
          return true;
      }
    }).toList();
    if (_activeProductFilter == 'offers') {
      filteredProducts.sort(CustomerProductFilter.compareOffers);
    }
    final banners = appConfig.offersBanners;
    final homeSections = appConfig.orderedHomeSectionTypes;
    final offers = catalog.availableOffers();
    final showOffersAfterBanner =
        homeSections.firstOrNull == 'slider' &&
        banners.isNotEmpty &&
        appConfig.isSectionEnabled('slider');
    final offersEntry = SliverToBoxAdapter(
      child: CustomerOffersEntry(
        title: 'عروض التوفير',
        offers: offers,
        onOpen: _openOffers,
        onOpenProduct: _openProductDetails,
      ),
    );
    bool isPopular(ProductModel product) =>
        product.isPopular ||
        (product.badge?.contains('طلب') ?? false) ||
        (product.badge?.contains('الأكثر') ?? false);
    final categoryItems = appConfig.marketCategories;
    final categories = categoryItems.map((item) => item['name']!).toList();
    final scaler = MediaQuery.textScalerOf(context);
    final categoryHeight = AppTheme.logoTileHeight(
      scaler,
      size: AppTheme.categoryLogoSize,
    );
    final labelGrowth =
        scaler.scale(AppTheme.catalogTitleSize) - AppTheme.catalogTitleSize;
    final categoryWidth = 76.0 + labelGrowth.clamp(0, 15).toDouble() * 4;
    final dynamicPopularTitle = appConfig.getDynamicPopularTitle(
      userAddressTitle: cart.selectedMinistry,
    );

    final sectionBuilders = <String, Widget Function()>{
      'slider': () => Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          // ─── 1. سلايدر العروض الترويجية (Offers Slider) ─────────────
          if (banners.isNotEmpty && appConfig.isSectionEnabled('slider')) ...[
            const SizedBox(height: 10),
            Builder(
              builder: (context) {
                final width = MediaQuery.sizeOf(context).width;
                final aspect = _sliderAspect(banners);
                final height = aspect == null
                    ? CustomerCampaignTile.heightFor(
                        MediaQuery.textScalerOf(context),
                      )
                    : (width * .92 - 8) / aspect;
                return SizedBox(
                  height: height.clamp(110.0, 300.0),
                  child: PageView.builder(
                    controller: _offersPageController,
                    itemCount: banners.length,
                    padEnds: banners.length == 1,
                    onPageChanged: (index) =>
                        setState(() => _currentOfferIndex = index),
                    itemBuilder: (context, index) => Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 4),
                      child: InkWell(
                        onTap: () => _openCampaign(banners[index]),
                        borderRadius: BorderRadius.circular(16),
                        child: CustomerCampaignTile(campaign: banners[index]),
                      ),
                    ),
                  ),
                );
              },
            ),
            if (banners.length > 1) ...[
              const SizedBox(height: 8),
              Center(
                child: SmoothPageIndicator(
                  controller: _offersPageController,
                  count: banners.length,
                  effect: const ExpandingDotsEffect(
                    activeDotColor: AppColors.primary,
                    dotColor: Color(0xFFD1D5DB),
                    dotHeight: 6,
                    dotWidth: 6,
                    expansionFactor: 3,
                    spacing: 5,
                  ),
                ),
              ),
            ],
            const SizedBox(height: 12),
          ],
        ],
      ),
      'stores': () => appConfig.isSectionEnabled('stores')
          ? Padding(
              padding: const EdgeInsets.only(bottom: 14),
              child: StorefrontRail(
                key: ValueKey(stores.isEmpty),
                title: appConfig.storesSectionTitle,
                height: AppTheme.logoTileHeight(scaler),
                onViewAll: widget.onSeeStores,
                buildItems: (_, controller) => stores.isEmpty
                    ? Center(
                        child: Text(
                          'لا توجد متاجر متاحة حاليًا',
                          style: GoogleFonts.cairo(
                            fontSize: 12,
                            color: AppColors.textMuted,
                          ),
                        ),
                      )
                    : ListView.separated(
                        controller: controller,
                        scrollDirection: Axis.horizontal,
                        scrollCacheExtent: const ScrollCacheExtent.pixels(64),
                        padding: const EdgeInsets.symmetric(horizontal: 16),
                        itemCount: stores.length,
                        separatorBuilder: (_, _) =>
                            const SizedBox(width: AppTheme.storeTileSpacing),
                        itemBuilder: (context, index) => SizedBox(
                          width: AppTheme.storeTileWidth,
                          child: MerchantLogoCard(
                            store: stores[index],
                            onTap: () => widget.onOpenStore(stores[index].id),
                          ),
                        ),
                      ),
              ),
            )
          : const SizedBox.shrink(),
      'offers': () => Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          // ─── 3. سلايدر الوجبات الأكثر طلباً (Popular Meals Slider) ──
          if (appConfig.isSectionEnabled('offers') && products.any(isPopular))
            Builder(
              builder: (context) {
                final displayPopular = products.where(isPopular).toList();
                final scaler = MediaQuery.textScalerOf(context);
                final titleHeight =
                    (scaler.scale(AppTheme.catalogTitleSize) * 2.5)
                        .ceilToDouble();
                final discountPriceHeight =
                    scaler.scale(AppTheme.catalogMetadataSize) * 1.25;
                final priceHeight =
                    scaler.scale(AppTheme.catalogPriceSize) * 1.25;
                final previousPriceHeight =
                    displayPopular.any((product) => product.hasDiscount)
                    ? discountPriceHeight
                    : 0.0;
                final controlHeight =
                    (scaler.scale(AppTheme.catalogMetadataSize) * 1.4).clamp(
                      26.0,
                      double.infinity,
                    );

                return Column(
                  children: [
                    StorefrontSectionHeader(
                      title: dynamicPopularTitle,
                      leading: const Icon(
                        Icons.local_fire_department_rounded,
                        size: 18,
                        color: AppColors.primary,
                      ),
                      onViewAll: displayPopular.isEmpty
                          ? null
                          : () => _showAllPopularMealsSheet(
                              context,
                              displayPopular,
                              dynamicPopularTitle,
                            ),
                    ),
                    const SizedBox(height: 4),
                    SizedBox(
                      height: displayPopular.isEmpty
                          ? 184
                          : 135 +
                                titleHeight +
                                previousPriceHeight +
                                priceHeight +
                                controlHeight,
                      child: displayPopular.isEmpty
                          ? Center(
                              child: Text(
                                'لا توجد أصناف شائعة حاليًا',
                                style: GoogleFonts.cairo(
                                  fontSize: 12,
                                  color: AppColors.textMuted,
                                ),
                              ),
                            )
                          : ListView.builder(
                              scrollDirection: Axis.horizontal,
                              padding: const EdgeInsets.symmetric(
                                horizontal: 16,
                              ),
                              itemCount: displayPopular.length,
                              itemBuilder: (context, index) {
                                final meal = displayPopular[index];
                                return InkWell(
                                  onTap: () => _openProductDetails(meal),
                                  borderRadius: BorderRadius.circular(18),
                                  child: Container(
                                    width: 135,
                                    margin: const EdgeInsets.only(left: 12),
                                    decoration: BoxDecoration(
                                      color: Colors.white,
                                      borderRadius: BorderRadius.circular(18),
                                      boxShadow: [
                                        BoxShadow(
                                          color: Colors.black.withValues(
                                            alpha: 0.04,
                                          ),
                                          blurRadius: 10,
                                          offset: const Offset(0, 4),
                                        ),
                                      ],
                                    ),
                                    child: Column(
                                      crossAxisAlignment:
                                          CrossAxisAlignment.start,
                                      children: [
                                        ClipRRect(
                                          borderRadius:
                                              const BorderRadius.vertical(
                                                top: Radius.circular(18),
                                              ),
                                          child: Stack(
                                            children: [
                                              AppImage(
                                                urlOrPath: meal.image,
                                                height: 105,
                                                width: 135,
                                                fit: BoxFit.cover,
                                                fallbackIcon:
                                                    Icons.lunch_dining_rounded,
                                              ),
                                              if (meal.hasDiscount)
                                                PositionedDirectional(
                                                  top: 6,
                                                  end: 6,
                                                  child: Container(
                                                    padding:
                                                        const EdgeInsets.symmetric(
                                                          horizontal: 6,
                                                          vertical: 2,
                                                        ),
                                                    decoration: BoxDecoration(
                                                      color: const Color(
                                                        0xFFEF4444,
                                                      ),
                                                      borderRadius:
                                                          BorderRadius.circular(
                                                            6,
                                                          ),
                                                    ),
                                                    child: Text(
                                                      'خصم',
                                                      style: GoogleFonts.cairo(
                                                        color: Colors.white,
                                                        fontSize: 8,
                                                        fontWeight:
                                                            FontWeight.bold,
                                                      ),
                                                    ),
                                                  ),
                                                ),
                                              PositionedDirectional(
                                                bottom: 8,
                                                end: 8,
                                                child: ProductMerchantLogo(
                                                  store: catalog.getStoreById(
                                                    meal.storeId,
                                                  ),
                                                ),
                                              ),
                                              PositionedDirectional(
                                                bottom: 0,
                                                start: 0,
                                                child: FavoriteButton(
                                                  productId: meal.id,
                                                  diameter: 24,
                                                ),
                                              ),
                                            ],
                                          ),
                                        ),
                                        Padding(
                                          padding: const EdgeInsets.all(10),
                                          child: Column(
                                            crossAxisAlignment:
                                                CrossAxisAlignment.start,
                                            children: [
                                              ConstrainedBox(
                                                constraints: BoxConstraints(
                                                  minHeight: titleHeight,
                                                ),
                                                child: Text(
                                                  meal.name,
                                                  maxLines: 2,
                                                  overflow:
                                                      TextOverflow.ellipsis,
                                                  style: GoogleFonts.cairo(
                                                    fontSize: AppTheme
                                                        .catalogTitleSize,
                                                    height: 1.25,
                                                    fontWeight: FontWeight.w700,
                                                    color: AppColors.navy,
                                                  ),
                                                ),
                                              ),
                                              const SizedBox(height: 4),
                                              if (meal.hasDiscount)
                                                Text(
                                                  formatCheckoutMoney(
                                                    meal.originalPrice!,
                                                  ),
                                                  maxLines: 1,
                                                  overflow:
                                                      TextOverflow.ellipsis,
                                                  style: GoogleFonts.cairo(
                                                    fontSize: AppTheme
                                                        .catalogMetadataSize,
                                                    height: 1.25,
                                                    color: AppColors.textMuted,
                                                    decoration: TextDecoration
                                                        .lineThrough,
                                                  ),
                                                )
                                              else
                                                SizedBox(
                                                  height: previousPriceHeight,
                                                ),
                                              Text(
                                                formatCheckoutMoney(meal.price),
                                                maxLines: 1,
                                                overflow: TextOverflow.ellipsis,
                                                style: GoogleFonts.cairo(
                                                  fontSize:
                                                      AppTheme.catalogPriceSize,
                                                  height: 1.25,
                                                  fontWeight: FontWeight.w900,
                                                  color: AppColors.primary,
                                                ),
                                              ),
                                              const SizedBox(height: 4),
                                              Align(
                                                alignment: AlignmentDirectional
                                                    .centerEnd,
                                                child: _popularProductControl(
                                                  meal,
                                                  cart,
                                                ),
                                              ),
                                            ],
                                          ),
                                        ),
                                      ],
                                    ),
                                  ),
                                );
                              },
                            ),
                    ),
                  ],
                );
              },
            ),
        ],
      ),
      'products': () => !appConfig.isSectionEnabled('products')
          ? const SizedBox.shrink()
          : Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                StorefrontRail(
                  title: 'الأقسام',
                  height: categoryHeight * 2 + 4,
                  onViewAll: _selectedCategory == 'الكل'
                      ? null
                      : () {
                          setState(() => _selectedCategory = 'الكل');
                          catalog.setCategory(null);
                        },
                  buildItems: (_, controller) => GridView.builder(
                    controller: controller,
                    scrollDirection: Axis.horizontal,
                    physics: const BouncingScrollPhysics(),
                    padding: const EdgeInsets.symmetric(horizontal: 16),
                    gridDelegate: SliverGridDelegateWithFixedCrossAxisCount(
                      crossAxisCount: 2,
                      mainAxisExtent: categoryWidth,
                      mainAxisSpacing: 8,
                      crossAxisSpacing: 4,
                    ),
                    itemCount: categories.length,
                    itemBuilder: (context, index) {
                      final category = categories[index];
                      final selected = _selectedCategory == category;
                      return StorefrontLogoTile(
                        name: category,
                        image: categoryItems[index]['image']!,
                        size: AppTheme.categoryLogoSize,
                        fallbackIcon: Icons.category_rounded,
                        selected: selected,
                        onTap: () {
                          final next = selected ? 'الكل' : category;
                          setState(() => _selectedCategory = next);
                          catalog.setCategory(next == 'الكل' ? null : next);
                        },
                      );
                    },
                  ),
                ),

                if (appConfig.martBanner['enabled'] != false)
                  Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 12),
                    child: InkWell(
                      onTap: () {
                        final target =
                            (appConfig.martBanner['targetCategory'] ??
                                    'سوبرماركت')
                                .toString();
                        setState(() => _selectedCategory = target);
                        catalog.setCategory(target);
                      },
                      borderRadius: BorderRadius.circular(14),
                      child: Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 10,
                          vertical: 8,
                        ),
                        decoration: BoxDecoration(
                          gradient: const LinearGradient(
                            colors: [Color(0xFFFF5900), Color(0xFFFF6A1A)],
                          ),
                          borderRadius: BorderRadius.circular(14),
                        ),
                        child: Row(
                          children: [
                            Container(
                              width: 30,
                              height: 30,
                              decoration: const BoxDecoration(
                                color: Colors.white,
                                shape: BoxShape.circle,
                              ),
                              child: const Icon(
                                Icons.bolt_rounded,
                                color: AppColors.primary,
                                size: 19,
                              ),
                            ),
                            const SizedBox(width: 8),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Row(
                                    children: [
                                      if ((appConfig.martBanner['badge'] ?? '')
                                          .toString()
                                          .isNotEmpty)
                                        Text(
                                          appConfig.martBanner['badge']
                                              .toString(),
                                          style: GoogleFonts.cairo(
                                            color: Colors.white,
                                            fontSize: 8,
                                            fontWeight: FontWeight.bold,
                                          ),
                                        ),
                                      if ((appConfig.martBanner['areaText'] ??
                                              '')
                                          .toString()
                                          .isNotEmpty) ...[
                                        const SizedBox(width: 5),
                                        Text(
                                          appConfig.martBanner['areaText']
                                              .toString(),
                                          style: GoogleFonts.cairo(
                                            color: Colors.white,
                                            fontSize: 8,
                                          ),
                                        ),
                                      ],
                                    ],
                                  ),
                                  Text(
                                    (appConfig.martBanner['title'] ?? '')
                                        .toString(),
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                    style: GoogleFonts.cairo(
                                      color: Colors.white,
                                      fontSize: 10,
                                      fontWeight: FontWeight.w900,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                            const SizedBox(width: 8),
                            Container(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 9,
                                vertical: 5,
                              ),
                              decoration: BoxDecoration(
                                color: Colors.white,
                                borderRadius: BorderRadius.circular(10),
                              ),
                              child: Text(
                                (appConfig.martBanner['btnText'] ?? 'تسوق الآن')
                                    .toString(),
                                style: GoogleFonts.cairo(
                                  color: AppColors.primary,
                                  fontSize: 9,
                                  fontWeight: FontWeight.bold,
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),

                const SizedBox(height: 10),

                if (appConfig.isSectionEnabled('products')) ...[
                  const SizedBox(height: 12),
                  Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 16),
                    child: Row(
                      children: [
                        Expanded(
                          child: Text(
                            _selectedCategory == 'الكل'
                                ? 'قائمة الأصناف المتاحة'
                                : 'قسم: $_selectedCategory',
                            style: GoogleFonts.cairo(
                              fontSize: 12,
                              fontWeight: FontWeight.w900,
                              color: AppColors.navy,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 6),
                  SingleChildScrollView(
                    scrollDirection: Axis.horizontal,
                    padding: const EdgeInsets.symmetric(horizontal: 14),
                    child: Row(
                      children: [
                        _buildCatalogFilterChip('الكل', 'all'),
                        _buildCatalogFilterChip('الأكثر طلباً', 'popular'),
                        _buildCatalogFilterChip('عروض التوفير', 'offers'),
                        _buildCatalogFilterChip('أسرع توصيل', 'fast'),
                      ],
                    ),
                  ),
                  const SizedBox(height: 4),

                  if (filteredProducts.isEmpty)
                    _CatalogStatus(
                      message: products.isEmpty
                          ? 'لا توجد أصناف متاحة حاليًا'
                          : 'لا توجد أصناف مطابقة للتصفية',
                      icon: Icons.inventory_2_outlined,
                      actionLabel: 'مسح التصفية',
                      onAction: products.isNotEmpty
                          ? () {
                              setState(() {
                                _selectedCategory = 'الكل';
                                _activeProductFilter = 'all';
                              });
                              catalog.setCategory(null);
                            }
                          : null,
                    ),
                ],
              ],
            ),
    };
    final reorderAfterSlider =
        homeSections.contains('slider') &&
        banners.isNotEmpty &&
        appConfig.isSectionEnabled('slider');
    final reorderEntry = SliverToBoxAdapter(
      key: const ValueKey('reorder'),
      child: CustomerReorderRail(
        products: widget.reorderProducts,
        onOpenProduct: _openProductDetails,
      ),
    );
    return CustomScrollView(
      scrollCacheExtent: const ScrollCacheExtent.pixels(400),
      slivers: [
        if (!reorderAfterSlider) reorderEntry,
        if (offers.isNotEmpty && !showOffersAfterBanner) offersEntry,
        for (final type in homeSections)
          if (sectionBuilders.containsKey(type)) ...[
            SliverToBoxAdapter(
              key: type == 'products' ? _catalogAnchor : ValueKey(type),
              child: sectionBuilders[type]!(),
            ),
            if (type == 'slider' && reorderAfterSlider) reorderEntry,
            if (type == 'slider' && offers.isNotEmpty && showOffersAfterBanner)
              offersEntry,
            if (type == 'products' &&
                appConfig.isSectionEnabled('products') &&
                filteredProducts.isNotEmpty)
              SliverPadding(
                padding: const EdgeInsets.symmetric(horizontal: 16),
                sliver: SliverGrid.builder(
                  gridDelegate: CatalogProductCard.gridDelegate(context),
                  itemCount: filteredProducts.length.clamp(0, _catalogShown),
                  itemBuilder: (context, index) {
                    if (index >= _catalogShown - 6) {
                      _growCatalog(filteredProducts.length);
                    }
                    return CatalogProductCard(
                      product: filteredProducts[index],
                      onOpen: () =>
                          _openProductDetails(filteredProducts[index]),
                    );
                  },
                ),
              ),
            if (type == 'products' &&
                appConfig.isSectionEnabled('products') &&
                filteredProducts.length > _catalogShown)
              const SliverToBoxAdapter(
                child: Padding(
                  padding: EdgeInsets.symmetric(vertical: 16),
                  child: Center(
                    child: SizedBox.square(
                      dimension: 22,
                      child: CircularProgressIndicator(
                        strokeWidth: 2.4,
                        color: AppColors.primary,
                      ),
                    ),
                  ),
                ),
              ),
          ],
        const SliverToBoxAdapter(child: SizedBox(height: 16)),
      ],
    );
  }
}

class _CatalogStatus extends StatelessWidget {
  const _CatalogStatus({
    required this.message,
    required this.icon,
    required this.actionLabel,
    this.onAction,
  });

  final String message;
  final IconData icon;
  final String actionLabel;
  final VoidCallback? onAction;

  @override
  Widget build(BuildContext context) => Container(
    width: double.infinity,
    padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 24),
    child: Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.center,
      children: [
        Icon(icon, color: AppColors.textSecondary, size: 26),
        const SizedBox(height: 8),
        Semantics(
          liveRegion: true,
          child: Text(
            message,
            textAlign: TextAlign.center,
            style: GoogleFonts.cairo(
              fontSize: 13,
              fontWeight: FontWeight.w700,
              color: AppColors.navy,
            ),
          ),
        ),
        if (onAction != null)
          TextButton(onPressed: onAction, child: Text(actionLabel)),
      ],
    ),
  );
}
