import 'dart:async';

import 'package:flutter/foundation.dart' show listEquals;
import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart' show ScrollCacheExtent;
import 'package:google_fonts/google_fonts.dart';
import 'package:provider/provider.dart';

import '../../core/constants/colors.dart';
import '../../core/theme/app_theme.dart';
import '../../models/catalog_category_tree.dart';
import '../../models/product_model.dart';
import '../../models/store_model.dart';
import '../../providers/cart_provider.dart';
import '../../providers/catalog_provider.dart';
import '../../widgets/app_image.dart';
import '../../widgets/catalog_category_rows.dart';
import '../../widgets/catalog_product_card.dart';
import '../../widgets/checkout_totals.dart';
import '../../widgets/store_delivery_label.dart';
import '../../widgets/compact_search_field.dart';
import '../../widgets/customer_offers_entry.dart';
import 'offers_screen.dart';
import 'product_details_screen.dart';
import 'checkout_invoice_screen.dart';
import '../../widgets/customer_skeleton.dart';

class StoreDetailsScreen extends StatefulWidget {
  const StoreDetailsScreen({
    super.key,
    required this.storeId,
    this.embedded = false,
    this.onBack,
  });

  final String storeId;
  final bool embedded;
  final VoidCallback? onBack;

  @override
  State<StoreDetailsScreen> createState() => _StoreDetailsScreenState();
}

class _StoreDetailsScreenState extends State<StoreDetailsScreen> {
  final TextEditingController _searchController = TextEditingController();

  /// The selected category, from the main category down; empty for all.
  List<String> _path = const [];
  String _search = '';

  // Stores with thousands of products are read from the server a page at a
  // time, inside the selected category and search.
  bool _remoteStarted = false;
  CatalogCategoryTree? _remoteTree;
  List<ProductModel> _remote = const [];
  bool _remoteLoading = false;
  bool _remoteDone = false;
  bool _remoteFailed = false;
  int _remoteRequest = 0;
  String _remoteSearch = '';
  Timer? _searchDebounce;

  @override
  void dispose() {
    _searchDebounce?.cancel();
    _searchController.dispose();
    super.dispose();
  }

  @override
  void didUpdateWidget(covariant StoreDetailsScreen oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.storeId != widget.storeId) {
      _searchDebounce?.cancel();
      _path = const [];
      _search = '';
      _searchController.clear();
      _remoteStarted = false;
      _remoteTree = null;
      _remote = const [];
      _remoteSearch = '';
      _remoteDone = false;
      _remoteFailed = false;
      _remoteRequest++;
    }
  }

  void _goBack() {
    if (widget.onBack != null) {
      widget.onBack!();
    } else {
      Navigator.of(context).maybePop();
    }
  }

  void _openProduct(ProductModel product) {
    showProductDetailsModal(context, product);
  }

  void _startRemote() {
    if (_remoteStarted) return;
    _remoteStarted = true;
    _loadRemoteTree();
    unawaited(_loadRemote(reset: true));
  }

  void _loadRemoteTree() {
    final storeId = widget.storeId;
    context
        .read<CatalogProvider>()
        .storeCategoryTree(storeId)
        .then((tree) {
          if (mounted && storeId == widget.storeId) {
            setState(() => _remoteTree = tree);
          }
        })
        .catchError((Object _) {});
  }

  Future<void> _loadRemote({bool reset = false}) async {
    if (!reset && (_remoteLoading || _remoteDone || _remoteFailed)) return;
    final request = ++_remoteRequest;
    final catalog = context.read<CatalogProvider>();
    final offset = reset ? 0 : _remote.length;
    setState(() {
      _remoteLoading = true;
      _remoteFailed = false;
      if (reset) {
        _remote = const [];
        _remoteDone = false;
      }
    });
    try {
      final page = await catalog.storeProductsPage(
        widget.storeId,
        path: _path,
        search: _remoteSearch,
        offset: offset,
      );
      if (!mounted || request != _remoteRequest) return;
      setState(() {
        _remote = [..._remote, ...page];
        _remoteDone = page.length < CatalogProvider.storePageSize;
        _remoteLoading = false;
      });
    } catch (error) {
      debugPrint('Store page request failed: $error');
      if (!mounted || request != _remoteRequest) return;
      setState(() {
        _remoteLoading = false;
        _remoteFailed = true;
      });
    }
  }

  void _retryRemote() {
    if (_remoteTree == null) _loadRemoteTree();
    unawaited(_loadRemote(reset: true));
  }

  void _selectPath(List<String> path, {required bool remote}) {
    if (listEquals(path, _path)) return;
    setState(() => _path = List.unmodifiable(path));
    if (remote) unawaited(_loadRemote(reset: true));
  }

  void _onSearchChanged(String value, {required bool remote}) {
    setState(() => _search = value.trim());
    if (!remote) return;
    _searchDebounce?.cancel();
    _searchDebounce = Timer(const Duration(milliseconds: 350), () {
      if (!mounted || _search == _remoteSearch) return;
      _remoteSearch = _search;
      unawaited(_loadRemote(reset: true));
    });
  }

  void _showAll({required bool remote}) {
    _searchDebounce?.cancel();
    setState(() {
      _path = const [];
      _search = '';
      _remoteSearch = '';
      _searchController.clear();
    });
    if (remote) unawaited(_loadRemote(reset: true));
  }

  @override
  Widget build(BuildContext context) {
    final catalog = context.watch<CatalogProvider>();
    final store = catalog.getStoreById(widget.storeId);
    final remote = store?.catalogOnDemand == true;
    if (remote && !_remoteStarted) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) _startRemote();
      });
    }
    final products = remote
        ? const <ProductModel>[]
        : catalog.getProductsForStore(widget.storeId);
    final offers = catalog.availableOffers(storeId: widget.storeId);
    final tree = remote
        ? _remoteTree
        : CatalogCategoryTree.fromProducts(products);
    final path = tree == null ? _path : tree.validPrefix(_path);
    final query = _search.toLowerCase();
    final visibleProducts = remote
        ? _remote
        : products.where((product) {
            if (!CatalogCategoryTree.contains(product, path)) return false;
            return query.isEmpty ||
                product.name.toLowerCase().contains(query) ||
                product.nameEn.toLowerCase().contains(query) ||
                product.description.toLowerCase().contains(query);
          }).toList();
    final waiting = remote
        ? _remote.isEmpty && (_remoteLoading || !_remoteStarted)
        : catalog.isLoading && products.isEmpty;

    if (store == null) {
      return Scaffold(
        appBar: AppBar(
          leading: IconButton(
            onPressed: _goBack,
            icon: const Icon(Icons.arrow_back_rounded),
          ),
        ),
        body: catalog.isLoading
            ? const CustomerSkeleton(
                layout: CustomerSkeletonLayout.storeDetails,
                label: 'جارٍ تحميل المتجر…',
              )
            : Center(
                child: Text(
                  'المتجر غير متاح حاليًا.',
                  style: GoogleFonts.cairo(),
                ),
              ),
      );
    }

    return Scaffold(
      backgroundColor: AppColors.background,
      bottomNavigationBar: widget.embedded
          ? null
          : Consumer<CartProvider>(
              builder: (context, cart, _) {
                if (cart.itemCount == 0) return const SizedBox.shrink();
                return SafeArea(
                  top: false,
                  child: Container(
                    margin: const EdgeInsets.fromLTRB(12, 0, 12, 8),
                    padding: const EdgeInsets.symmetric(
                      horizontal: 14,
                      vertical: 10,
                    ),
                    decoration: BoxDecoration(
                      color: AppColors.primary,
                      borderRadius: BorderRadius.circular(18),
                      boxShadow: [
                        BoxShadow(
                          color: Colors.black.withValues(alpha: .16),
                          blurRadius: 16,
                          offset: const Offset(0, 4),
                        ),
                      ],
                    ),
                    child: Row(
                      children: [
                        Container(
                          width: 28,
                          height: 28,
                          alignment: Alignment.center,
                          decoration: const BoxDecoration(
                            color: Color(0x33FFFFFF),
                            shape: BoxShape.circle,
                          ),
                          child: Text(
                            '${cart.itemCount}',
                            style: GoogleFonts.cairo(
                              color: Colors.white,
                              fontWeight: FontWeight.w900,
                            ),
                          ),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: Text(
                            'عناصر في السلة · ${formatCheckoutMoney(cart.subtotal)}',
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: GoogleFonts.cairo(
                              color: Colors.white,
                              fontSize: 12,
                              fontWeight: FontWeight.w800,
                            ),
                          ),
                        ),
                        TextButton(
                          onPressed: () => showCheckoutModal(context),
                          style: TextButton.styleFrom(
                            backgroundColor: Colors.white.withValues(alpha: .2),
                            foregroundColor: Colors.white,
                            padding: const EdgeInsets.symmetric(horizontal: 12),
                          ),
                          child: Text(
                            'إتمام الطلب',
                            style: GoogleFonts.cairo(
                              fontSize: 11,
                              fontWeight: FontWeight.w900,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                );
              },
            ),
      body: NotificationListener<ScrollNotification>(
        onNotification: (notification) {
          if (remote &&
              notification.metrics.axis == Axis.vertical &&
              notification.metrics.extentAfter < 900) {
            unawaited(_loadRemote());
          }
          return false;
        },
        child: CustomScrollView(
          scrollCacheExtent: const ScrollCacheExtent.pixels(400),
          slivers: [
            SliverToBoxAdapter(
              child: _StoreHeader(
                store: store,
                onBack: _goBack,
                embedded: widget.embedded,
              ),
            ),
            if (offers.isNotEmpty)
              SliverToBoxAdapter(
                child: CustomerOffersEntry(
                  title: 'عروض المتجر',
                  offers: offers,
                  onOpenProduct: _openProduct,
                  onOpen: () => Navigator.of(context).push<void>(
                    MaterialPageRoute(
                      builder: (_) =>
                          OffersScreen(initialStoreId: widget.storeId),
                    ),
                  ),
                ),
              ),
            SliverToBoxAdapter(
              child: Padding(
                padding: const EdgeInsets.fromLTRB(16, 8, 16, 12),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    if (tree != null)
                      CatalogCategoryRows(
                        tree: tree,
                        path: path,
                        onSelect: (selected) =>
                            _selectPath(selected, remote: remote),
                      ),
                    const SizedBox(height: 6),
                    CompactSearchField(
                      controller: _searchController,
                      hintText: 'ابحث داخل قائمة المتجر…',
                      onChanged: (value) =>
                          _onSearchChanged(value, remote: remote),
                    ),
                  ],
                ),
              ),
            ),
            if (visibleProducts.isEmpty)
              SliverToBoxAdapter(
                child: Padding(
                  padding: waiting
                      ? const EdgeInsets.symmetric(horizontal: 12)
                      : const EdgeInsets.all(24),
                  child: waiting
                      ? const CustomerSkeleton(
                          layout: CustomerSkeletonLayout.products,
                          label: 'جارٍ تحميل منتجات المتجر…',
                          inline: true,
                        )
                      : remote && _remoteFailed
                      ? Column(
                          children: [
                            Text(
                              'تعذر تحميل منتجات المتجر. تحقق من الاتصال.',
                              textAlign: TextAlign.center,
                              style: GoogleFonts.cairo(
                                fontSize: AppTheme.catalogTitleSize,
                                fontWeight: FontWeight.w800,
                              ),
                            ),
                            TextButton(
                              onPressed: _retryRemote,
                              child: const Text('إعادة المحاولة'),
                            ),
                          ],
                        )
                      : Column(
                          children: [
                            const Icon(
                              Icons.shopping_bag_outlined,
                              size: 28,
                              color: AppColors.textMuted,
                            ),
                            Text(
                              'لا توجد منتجات مطابقة في هذا القسم',
                              textAlign: TextAlign.center,
                              style: GoogleFonts.cairo(
                                fontSize: AppTheme.catalogTitleSize,
                                fontWeight: FontWeight.w800,
                              ),
                            ),
                            TextButton(
                              onPressed: () => _showAll(remote: remote),
                              child: const Text('عرض كل منتجات المتجر'),
                            ),
                          ],
                        ),
                ),
              )
            else ...[
              SliverPadding(
                padding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
                sliver: SliverGrid.builder(
                  gridDelegate: CatalogProductCard.gridDelegate(context),
                  itemCount: visibleProducts.length,
                  itemBuilder: (context, index) => CatalogProductCard(
                    showMerchantLogo: false,
                    product: visibleProducts[index],
                    onOpen: () => _openProduct(visibleProducts[index]),
                  ),
                ),
              ),
              if (remote && !_remoteDone)
                SliverToBoxAdapter(
                  child: Padding(
                    padding: const EdgeInsets.only(bottom: 24),
                    child: Center(
                      child: _remoteFailed
                          ? TextButton(
                              onPressed: () {
                                setState(() => _remoteFailed = false);
                                unawaited(_loadRemote());
                              },
                              child: const Text('تعذر التحميل، أعد المحاولة'),
                            )
                          : const SizedBox.square(
                              dimension: 24,
                              child: CircularProgressIndicator(
                                strokeWidth: 2.5,
                              ),
                            ),
                    ),
                  ),
                ),
            ],
          ],
        ),
      ),
    );
  }
}

class _StoreHeader extends StatelessWidget {
  const _StoreHeader({
    required this.store,
    required this.onBack,
    required this.embedded,
  });

  final StoreModel store;
  final VoidCallback onBack;
  final bool embedded;

  /// Visible cover height below the status bar. Nothing is drawn over the
  /// cover except the back button.
  static const double _bannerHeight = 168;

  @override
  Widget build(BuildContext context) {
    final deliveryLabel = watchStoreDeliveryLabel(context, store);
    final topInset = embedded ? 0.0 : MediaQuery.paddingOf(context).top;
    final statusColor = store.isOpen
        ? const Color(0xFF047857)
        : store.isBusy
        ? const Color(0xFF92400E)
        : AppColors.navy;
    final subtitle = [
      if (store.type.isNotEmpty) store.type,
      if (store.locationInDistrict.isNotEmpty) store.locationInDistrict,
    ].join('، ');
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SizedBox(
          height: _bannerHeight + topInset,
          child: Stack(
            fit: StackFit.expand,
            children: [
              AppImage(
                urlOrPath: store.effectiveBanner,
                fit: BoxFit.cover,
                fallbackIcon: Icons.storefront_rounded,
              ),
              PositionedDirectional(
                top: topInset + 10,
                start: 16,
                child: TextButton.icon(
                  onPressed: onBack,
                  style: TextButton.styleFrom(
                    foregroundColor: Colors.white,
                    backgroundColor: Colors.black54,
                    minimumSize: const Size(48, 40),
                    padding: const EdgeInsets.symmetric(horizontal: 12),
                    textStyle: GoogleFonts.cairo(
                      fontSize: AppTheme.filterLabelSize,
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                  icon: const Icon(Icons.arrow_back_rounded, size: 14),
                  label: const Text('جميع المتاجر'),
                ),
              ),
            ],
          ),
        ),
        DecoratedBox(
          decoration: const BoxDecoration(
            color: Colors.white,
            border: Border(bottom: BorderSide(color: AppColors.border)),
          ),
          child: Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    ClipRRect(
                      borderRadius: BorderRadius.circular(12),
                      child: AppImage(
                        urlOrPath: store.effectiveLogo,
                        width: 44,
                        height: 44,
                        fit: BoxFit.cover,
                        fallbackIcon: Icons.storefront_rounded,
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            store.name,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: GoogleFonts.cairo(
                              color: AppColors.navy,
                              fontSize: 16,
                              height: 1.3,
                              fontWeight: FontWeight.w900,
                            ),
                          ),
                          if (subtitle.isNotEmpty)
                            Text(
                              subtitle,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: GoogleFonts.cairo(
                                color: AppColors.textSecondary,
                                fontSize: 12,
                                height: 1.3,
                              ),
                            ),
                        ],
                      ),
                    ),
                    const SizedBox(width: 8),
                    _InfoChip(
                      icon: Icons.circle,
                      iconSize: 7,
                      label: store.statusLabel,
                      color: statusColor,
                    ),
                  ],
                ),
                const SizedBox(height: 10),
                SingleChildScrollView(
                  scrollDirection: Axis.horizontal,
                  child: Row(
                    children: [
                      if (store.rating > 0)
                        _MetaItem(
                          icon: Icons.star_rounded,
                          iconColor: const Color(0xFFD97706),
                          label: store.ratingCount > 0
                              ? '${store.rating.toStringAsFixed(1)} (${store.ratingCount})'
                              : store.rating.toStringAsFixed(1),
                        ),
                      if (store.deliveryTime.isNotEmpty)
                        _MetaItem(
                          icon: Icons.schedule_rounded,
                          label: store.deliveryTime,
                        ),
                      if (deliveryLabel != null)
                        _MetaItem(
                          icon: Icons.delivery_dining_rounded,
                          iconColor: const Color(0xFF047857),
                          label: deliveryLabel,
                        ),
                      _MetaItem(
                        icon: Icons.shopping_bag_outlined,
                        label:
                            'الحد الأدنى: ${formatCheckoutMoney(store.minOrder == 0 ? 20 : store.minOrder)}',
                      ),
                    ],
                  ),
                ),
                if (!store.isOpen) ...[
                  const SizedBox(height: 10),
                  _InfoChip(
                    icon: store.isBusy
                        ? Icons.schedule_rounded
                        : Icons.info_outline_rounded,
                    label: store.isBusy
                        ? 'تنبيه: هذا المتجر متوقف مؤقتاً أو مشغول حالياً في تحضير الطلبات، قد يستغرق التوصيل وقتاً أطول.'
                        : 'تنبيه: هذا المتجر مغلق حالياً ولا يستقبل طلبات جديدة. يمكنك تصفح قائمة الأصناف والأسعار.',
                    color: store.isBusy
                        ? const Color(0xFF92400E)
                        : const Color(0xFF991B1B),
                    background: store.isBusy
                        ? const Color(0xFFFFFBEB)
                        : const Color(0xFFFEF2F2),
                  ),
                ],
              ],
            ),
          ),
        ),
      ],
    );
  }
}

/// One store fact (rating, time, fee, minimum) as an icon and text, without
/// a tinted box, so four facts read as one quiet line.
class _MetaItem extends StatelessWidget {
  const _MetaItem({
    required this.icon,
    required this.label,
    this.iconColor = AppColors.textSecondary,
  });

  final IconData icon;
  final String label;
  final Color iconColor;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsetsDirectional.only(end: 14),
    child: Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Icon(icon, size: 15, color: iconColor),
        const SizedBox(width: 4),
        Text(
          label,
          style: GoogleFonts.cairo(
            fontSize: 12,
            height: 1.3,
            color: AppColors.navy,
            fontWeight: FontWeight.w700,
          ),
        ),
      ],
    ),
  );
}

class _InfoChip extends StatelessWidget {
  const _InfoChip({
    required this.label,
    required this.color,
    this.icon,
    this.iconSize = 13,
    this.background,
  });

  final IconData? icon;
  final double iconSize;
  final String label;
  final Color color;
  final Color? background;

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 3),
    decoration: BoxDecoration(
      color: background ?? color.withValues(alpha: 0.08),
      borderRadius: BorderRadius.circular(10),
    ),
    child: Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        if (icon != null) ...[
          Icon(icon, size: iconSize, color: color),
          const SizedBox(width: 4),
        ],
        Flexible(
          child: Text(
            label,
            style: GoogleFonts.cairo(
              fontSize: 11,
              height: 1.3,
              color: color,
              fontWeight: FontWeight.w800,
            ),
          ),
        ),
      ],
    ),
  );
}
