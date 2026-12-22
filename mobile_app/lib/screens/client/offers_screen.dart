import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:provider/provider.dart';
import '../../core/constants/colors.dart';
import '../../core/theme/app_theme.dart';
import '../../models/customer_product_filter.dart';
import '../../providers/cart_provider.dart';
import '../../providers/catalog_provider.dart';
import '../../providers/customer_shell_controller.dart';
import '../../widgets/catalog_product_card.dart';
import '../../widgets/compact_search_field.dart';
import '../../widgets/customer_page_frame.dart';
import '../../widgets/customer_skeleton.dart';
import '../../widgets/storefront_bottom_dock.dart';
import '../../widgets/storefront_cart_bar.dart';
import 'checkout_invoice_screen.dart';
import 'product_details_screen.dart';

class OffersScreen extends StatefulWidget {
  final String? initialStoreId;

  const OffersScreen({super.key, this.initialStoreId});

  @override
  State<OffersScreen> createState() => _OffersScreenState();
}

class _OffersScreenState extends State<OffersScreen> {
  final TextEditingController _searchController = TextEditingController();
  String _searchQuery = '';
  String? _selectedStoreId;
  String _sortBy = 'discount'; // 'discount' | 'price' | 'name'

  @override
  void initState() {
    super.initState();
    _selectedStoreId = widget.initialStoreId;
  }

  @override
  void dispose() {
    _searchController.dispose();
    super.dispose();
  }

  Widget _emptyState({
    required IconData icon,
    required String message,
    required String actionLabel,
    VoidCallback? onAction,
  }) => Center(
    child: Padding(
      padding: const EdgeInsets.all(16),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icon, size: 28, color: AppColors.textSecondary),
          const SizedBox(height: 8),
          Text(
            message,
            textAlign: TextAlign.center,
            style: GoogleFonts.cairo(
              fontSize: 14,
              fontWeight: FontWeight.w700,
              color: AppColors.navy,
            ),
          ),
          if (onAction != null)
            TextButton(onPressed: onAction, child: Text(actionLabel)),
        ],
      ),
    ),
  );

  @override
  Widget build(BuildContext context) {
    final catalog = Provider.of<CatalogProvider>(context);
    final cart = Provider.of<CartProvider>(context);

    final allOffers = catalog.availableOffers(includeClosed: true);

    final offerCountByStore = <String, int>{};
    for (final offer in allOffers) {
      offerCountByStore.update(
        offer.storeId,
        (count) => count + 1,
        ifAbsent: () => 1,
      );
    }
    final selectableStores = catalog.stores
        .where(
          (store) =>
              offerCountByStore.containsKey(store.id) ||
              store.id == _selectedStoreId,
        )
        .toList();
    final selectedStoreId =
        selectableStores.any((store) => store.id == _selectedStoreId)
        ? _selectedStoreId
        : null;

    // التصفية والفرز
    final query = _searchQuery.trim().toLowerCase();
    final filteredOffers = allOffers.where((p) {
      if (selectedStoreId != null && p.storeId != selectedStoreId) {
        return false;
      }
      if (query.isNotEmpty) {
        final matchName = p.name.toLowerCase().contains(query);
        final matchDesc = p.description.toLowerCase().contains(query);
        final matchStore = p.storeName.toLowerCase().contains(query);
        if (!matchName && !matchDesc && !matchStore) return false;
      }
      return true;
    }).toList();

    // الترتيب
    filteredOffers.sort((a, b) {
      final forStore = selectedStoreId != null;
      final placement = CustomerProductFilter.compareOfferPlacement(
        a,
        b,
        forStore: forStore,
      );
      if (placement != 0) return placement;
      if (_sortBy == 'price') {
        return a.price.compareTo(b.price);
      } else if (_sortBy == 'name') {
        return a.name.compareTo(b.name);
      } else {
        return CustomerProductFilter.compareOffers(a, b, forStore: forStore);
      }
    });

    final shell = context.read<CustomerShellController>();
    final keyboardOpen = MediaQuery.viewInsetsOf(context).bottom > 0;
    final storeFilter = _OfferDropdown<String?>(
      label: 'تصفية حسب المتجر',
      value: selectedStoreId,
      icon: Icons.keyboard_arrow_down_rounded,
      items: [
        const DropdownMenuItem(value: null, child: Text('كل المتاجر')),
        for (final store in selectableStores)
          DropdownMenuItem(
            value: store.id,
            child: Text(
              '${store.name} (${offerCountByStore[store.id] ?? 0})',
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
            ),
          ),
      ],
      onChanged: (value) => setState(() => _selectedStoreId = value),
    );
    final sortFilter = _OfferDropdown<String>(
      label: 'ترتيب العروض',
      value: _sortBy,
      icon: Icons.sort_rounded,
      items: const [
        DropdownMenuItem(value: 'discount', child: Text('أكبر خصم')),
        DropdownMenuItem(value: 'price', child: Text('الأقل سعرًا')),
        DropdownMenuItem(value: 'name', child: Text('اسم الصنف')),
      ],
      onChanged: (value) {
        if (value != null) setState(() => _sortBy = value);
      },
    );

    return CustomerPageFrame(
      title: selectedStoreId == null ? 'عروض التوفير' : 'عروض المتجر',
      bottomNavigationBar: keyboardOpen
          ? null
          : Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                if (cart.itemCount > 0)
                  StorefrontCartBar(
                    itemCount: cart.itemCount,
                    subtotal: cart.subtotal,
                    onOpen: () => showCheckoutModal(context),
                  ),
                StorefrontBottomDock(
                  currentIndex: StorefrontBottomDock.noSelection,
                  onSelect: (index) => shell.select(context, index),
                ),
              ],
            ),
      child: CustomScrollView(
        keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
        slivers: [
          SliverPadding(
            padding: const EdgeInsets.fromLTRB(12, 12, 12, 12),
            sliver: SliverToBoxAdapter(
              child: Column(
                spacing: 8,
                children: [
                  CompactSearchField(
                    controller: _searchController,
                    hintText: 'ابحث في العروض',
                    onChanged: (value) => setState(() => _searchQuery = value),
                  ),
                  LayoutBuilder(
                    builder: (context, bounds) {
                      final labelSize = MediaQuery.textScalerOf(
                        context,
                      ).scale(AppTheme.filterLabelSize);
                      if (bounds.maxWidth < labelSize * 16) {
                        return Column(
                          spacing: 8,
                          children: [storeFilter, sortFilter],
                        );
                      }
                      return Row(
                        spacing: 8,
                        children: [
                          Expanded(flex: 3, child: storeFilter),
                          Expanded(flex: 2, child: sortFilter),
                        ],
                      );
                    },
                  ),
                ],
              ),
            ),
          ),
          if (catalog.isLoading && allOffers.isEmpty)
            const SliverToBoxAdapter(
              child: CustomerSkeleton(
                inline: true,
                layout: CustomerSkeletonLayout.products,
                label: 'جارٍ تحميل العروض…',
              ),
            )
          else if (catalog.errorMessage != null && allOffers.isEmpty)
            SliverFillRemaining(
              hasScrollBody: false,
              child: _emptyState(
                icon: Icons.cloud_off_outlined,
                message: 'تعذر تحميل العروض',
                actionLabel: 'إعادة المحاولة',
                onAction: catalog.refresh,
              ),
            )
          else if (filteredOffers.isEmpty)
            SliverFillRemaining(
              hasScrollBody: false,
              child: _emptyState(
                icon: Icons.local_offer_outlined,
                message: allOffers.isEmpty && selectedStoreId == null
                    ? 'لا توجد عروض متاحة حاليًا'
                    : 'لا توجد عروض مطابقة',
                actionLabel: 'مسح التصفية',
                onAction: query.isEmpty && selectedStoreId == null
                    ? null
                    : () => setState(() {
                        _searchController.clear();
                        _searchQuery = '';
                        _selectedStoreId = null;
                      }),
              ),
            )
          else
            SliverPadding(
              padding: const EdgeInsets.fromLTRB(12, 0, 12, 12),
              sliver: SliverGrid.builder(
                gridDelegate: CatalogProductCard.gridDelegate(context),
                itemCount: filteredOffers.length,
                itemBuilder: (context, index) {
                  final product = filteredOffers[index];
                  return CatalogProductCard(
                    key: ValueKey(product.id),
                    product: product,
                    showOfferBadge: true,
                    imageFit: BoxFit.contain,
                    onOpen: () => Navigator.of(context).push<void>(
                      MaterialPageRoute(
                        builder: (_) => ProductDetailsScreen(product: product),
                      ),
                    ),
                  );
                },
              ),
            ),
        ],
      ),
    );
  }
}

class _OfferDropdown<T> extends StatelessWidget {
  const _OfferDropdown({
    required this.label,
    required this.value,
    required this.icon,
    required this.items,
    required this.onChanged,
  });

  final String label;
  final T value;
  final IconData icon;
  final List<DropdownMenuItem<T>> items;
  final ValueChanged<T?> onChanged;

  @override
  Widget build(BuildContext context) => Semantics(
    label: label,
    child: DecoratedBox(
      decoration: BoxDecoration(
        color: AppColors.surface,
        border: Border.all(color: AppColors.border),
        borderRadius: BorderRadius.circular(12),
      ),
      child: DropdownButtonHideUnderline(
        child: DropdownButton<T>(
          value: value,
          isExpanded: true,
          padding: const EdgeInsets.symmetric(horizontal: 10),
          borderRadius: BorderRadius.circular(12),
          icon: Icon(icon, size: 18, color: AppColors.navy),
          style: GoogleFonts.cairo(
            fontSize: AppTheme.filterLabelSize,
            height: 1.3,
            color: AppColors.navy,
            fontWeight: FontWeight.w700,
          ),
          items: items,
          onChanged: onChanged,
        ),
      ),
    ),
  );
}
