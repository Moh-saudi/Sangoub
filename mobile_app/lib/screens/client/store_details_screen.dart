import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart' show ScrollCacheExtent;
import 'package:google_fonts/google_fonts.dart';
import 'package:provider/provider.dart';

import '../../core/constants/colors.dart';
import '../../core/theme/app_theme.dart';
import '../../models/product_model.dart';
import '../../models/store_model.dart';
import '../../providers/cart_provider.dart';
import '../../providers/catalog_provider.dart';
import '../../widgets/app_image.dart';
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
  String? _selectedCategory;
  String _search = '';

  @override
  void dispose() {
    _searchController.dispose();
    super.dispose();
  }

  @override
  void didUpdateWidget(covariant StoreDetailsScreen oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.storeId != widget.storeId) {
      _selectedCategory = null;
      _search = '';
      _searchController.clear();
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

  @override
  Widget build(BuildContext context) {
    final catalog = context.watch<CatalogProvider>();
    final store = catalog.getStoreById(widget.storeId);
    final products = catalog.getProductsForStore(widget.storeId);
    final offers = catalog.availableOffers(storeId: widget.storeId);
    final categories = products
        .map((product) => product.category.trim())
        .where((category) => category.isNotEmpty)
        .toSet();
    final query = _search.toLowerCase();
    final visibleProducts = products.where((product) {
      if (_selectedCategory != null &&
          product.category.trim() != _selectedCategory) {
        return false;
      }
      return query.isEmpty ||
          product.name.toLowerCase().contains(query) ||
          product.description.toLowerCase().contains(query);
    }).toList();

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
      body: CustomScrollView(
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
                  SizedBox(
                    height:
                        (MediaQuery.textScalerOf(
                                      context,
                                    ).scale(AppTheme.filterLabelSize) *
                                    1.4 +
                                29)
                            .clamp(44.0, double.infinity),
                    child: ListView(
                      scrollDirection: Axis.horizontal,
                      children: [
                        _CategoryChip(
                          label: 'الكل (${products.length})',
                          selected: _selectedCategory == null,
                          onTap: () => setState(() => _selectedCategory = null),
                        ),
                        for (final category in categories)
                          _CategoryChip(
                            label: category,
                            selected: _selectedCategory == category,
                            onTap: () =>
                                setState(() => _selectedCategory = category),
                          ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 6),
                  CompactSearchField(
                    controller: _searchController,
                    hintText: 'ابحث داخل قائمة المتجر…',
                    onChanged: (value) =>
                        setState(() => _search = value.trim()),
                  ),
                ],
              ),
            ),
          ),
          if (visibleProducts.isEmpty)
            SliverToBoxAdapter(
              child: Padding(
                padding: catalog.isLoading && products.isEmpty
                    ? const EdgeInsets.symmetric(horizontal: 12)
                    : const EdgeInsets.all(24),
                child: catalog.isLoading && products.isEmpty
                    ? const CustomerSkeleton(
                        layout: CustomerSkeletonLayout.products,
                        label: 'جارٍ تحميل منتجات المتجر…',
                        inline: true,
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
                            onPressed: () => setState(() {
                              _selectedCategory = null;
                              _search = '';
                              _searchController.clear();
                            }),
                            child: const Text('عرض كل منتجات المتجر'),
                          ),
                        ],
                      ),
              ),
            )
          else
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
        ],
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

  /// Visible cover height below the status bar.
  static const double _bannerHeight = 190;

  /// How far the store card overlaps the bottom of the cover.
  static const double _cardOverlap = 34;

  @override
  Widget build(BuildContext context) {
    final deliveryLabel = watchStoreDeliveryLabel(context, store);
    final statusColor = store.isOpen
        ? const Color(0xFF047857)
        : store.isBusy
        ? const Color(0xFF92400E)
        : AppColors.navy;
    final topInset = embedded ? 0.0 : MediaQuery.paddingOf(context).top;
    final subtitle = [
      if (store.type.isNotEmpty) store.type,
      if (store.locationInDistrict.isNotEmpty) store.locationInDistrict,
    ].join(' · ');
    return ColoredBox(
      color: AppColors.navyDark,
      child: Stack(
        children: [
          // The cover keeps most of its height visible; the store card only
          // overlaps its bottom edge.
          PositionedDirectional(
            top: 0,
            start: 0,
            end: 0,
            height: _bannerHeight + topInset,
            child: Stack(
              fit: StackFit.expand,
              children: [
                AppImage(
                  urlOrPath: store.effectiveBanner,
                  fit: BoxFit.cover,
                  fallbackIcon: Icons.storefront_rounded,
                ),
                const DecoratedBox(
                  decoration: BoxDecoration(
                    gradient: LinearGradient(
                      begin: Alignment.topCenter,
                      end: Alignment.bottomCenter,
                      stops: [0, 0.6, 1],
                      colors: [
                        Colors.transparent,
                        Colors.transparent,
                        AppColors.navyDark,
                      ],
                    ),
                  ),
                ),
              ],
            ),
          ),
          Padding(
            padding: EdgeInsets.fromLTRB(16, topInset + 10, 16, 12),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                SizedBox(
                  height: _bannerHeight - 10 - _cardOverlap,
                  child: Align(
                    alignment: AlignmentDirectional.topStart,
                    child: TextButton.icon(
                      onPressed: onBack,
                      style: TextButton.styleFrom(
                        foregroundColor: Colors.white,
                        backgroundColor: Colors.black54,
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
                ),
                // The phone's text-size setting may grow the card's text a
                // little, never enough to cover the cover image again.
                MediaQuery.withClampedTextScaling(
                  maxScaleFactor: 1.1,
                  child: DecoratedBox(
                    decoration: BoxDecoration(
                      color: Colors.white,
                      borderRadius: BorderRadius.circular(16),
                      border: Border.all(color: AppColors.border),
                    ),
                    child: Padding(
                      padding: const EdgeInsets.fromLTRB(10, 10, 10, 10),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            children: [
                              ClipRRect(
                                borderRadius: BorderRadius.circular(11),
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
                                    Row(
                                      children: [
                                        Flexible(
                                          child: Text(
                                            store.name,
                                            maxLines: 1,
                                            overflow: TextOverflow.ellipsis,
                                            style: GoogleFonts.cairo(
                                              color: AppColors.navy,
                                              fontSize: 14,
                                              height: 1.25,
                                              fontWeight: FontWeight.w900,
                                            ),
                                          ),
                                        ),
                                        const SizedBox(width: 6),
                                        _InfoChip(
                                          icon: Icons.circle,
                                          iconSize: 7,
                                          label: store.statusLabel,
                                          color: statusColor,
                                        ),
                                      ],
                                    ),
                                    if (subtitle.isNotEmpty)
                                      Text(
                                        subtitle,
                                        maxLines: 1,
                                        overflow: TextOverflow.ellipsis,
                                        style: GoogleFonts.cairo(
                                          color: AppColors.textSecondary,
                                          fontSize:
                                              AppTheme.catalogMetadataSize,
                                          height: 1.3,
                                        ),
                                      ),
                                  ],
                                ),
                              ),
                            ],
                          ),
                          const SizedBox(height: 8),
                          SingleChildScrollView(
                            scrollDirection: Axis.horizontal,
                            child: Row(
                              children: [
                                if (store.rating > 0) ...[
                                  _InfoChip(
                                    icon: Icons.star_rounded,
                                    label: store.ratingCount > 0
                                        ? '${store.rating.toStringAsFixed(1)} (${store.ratingCount})'
                                        : store.rating.toStringAsFixed(1),
                                    color: const Color(0xFF92400E),
                                  ),
                                  const SizedBox(width: 6),
                                ],
                                if (store.deliveryTime.isNotEmpty) ...[
                                  _InfoChip(
                                    icon: Icons.schedule_rounded,
                                    label: store.deliveryTime,
                                    color: AppColors.navy,
                                  ),
                                  const SizedBox(width: 6),
                                ],
                                if (deliveryLabel != null) ...[
                                  _InfoChip(
                                    icon: Icons.delivery_dining_rounded,
                                    label: deliveryLabel,
                                    color: const Color(0xFF047857),
                                  ),
                                  const SizedBox(width: 6),
                                ],
                                _InfoChip(
                                  label:
                                      'الحد الأدنى: ${formatCheckoutMoney(store.minOrder == 0 ? 20 : store.minOrder)}',
                                  color: AppColors.navy,
                                ),
                              ],
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
                if (!store.isOpen) ...[
                  const SizedBox(height: 8),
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
        ],
      ),
    );
  }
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
              fontSize: AppTheme.catalogMetadataSize,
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

class _CategoryChip extends StatelessWidget {
  const _CategoryChip({
    required this.label,
    required this.selected,
    required this.onTap,
  });

  final String label;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsetsDirectional.only(end: 8),
    child: ChoiceChip(
      label: Text(
        label,
        maxLines: 1,
        style: GoogleFonts.cairo(
          fontSize: AppTheme.filterLabelSize,
          height: 1.2,
        ),
      ),
      selected: selected,
      showCheckmark: false,
      onSelected: (_) => onTap(),
      selectedColor: AppColors.primary,
      labelStyle: TextStyle(
        color: selected ? Colors.white : AppColors.navy,
        fontWeight: FontWeight.w800,
      ),
      side: BorderSide(
        color: selected ? AppColors.primary : const Color(0xFFE5E7EB),
      ),
      backgroundColor: Colors.white,
    ),
  );
}
