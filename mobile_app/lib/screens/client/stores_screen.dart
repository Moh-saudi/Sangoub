import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:provider/provider.dart';

import '../../core/constants/colors.dart';
import '../../core/theme/app_theme.dart';
import '../../models/store_model.dart';
import '../../providers/catalog_provider.dart';
import '../../providers/app_config_provider.dart';
import '../../widgets/app_image.dart';
import '../../widgets/checkout_totals.dart';
import '../../widgets/store_delivery_label.dart';
import '../../widgets/compact_search_field.dart';
import '../../widgets/merchant_logo_card.dart';
import 'store_details_screen.dart';
import '../../widgets/customer_skeleton.dart';

class StoresScreen extends StatefulWidget {
  const StoresScreen({
    super.key,
    this.selectedStoreId,
    this.onSelectStore,
    this.onBackToStores,
  });

  final String? selectedStoreId;
  final ValueChanged<String>? onSelectStore;
  final VoidCallback? onBackToStores;

  @override
  State<StoresScreen> createState() => _StoresScreenState();
}

class _StoresScreenState extends State<StoresScreen> {
  final TextEditingController _searchController = TextEditingController();
  String _search = '';
  String _category = 'all';

  static const _categories = <(String, String, IconData)>[
    ('all', 'الكل', Icons.apps_rounded),
    ('restaurant', 'مطاعم وكشري', Icons.restaurant_rounded),
    ('supermarket', 'سوبرماركت وهايبر', Icons.shopping_cart_outlined),
    ('seafood', 'أسماك ومأكولات بحرية', Icons.set_meal_outlined),
    ('breakfast', 'فطور ومخبوزات', Icons.bakery_dining_outlined),
    ('cafe', 'كافيهات ومشروبات', Icons.local_cafe_outlined),
    ('pharmacy', 'صيدليات ورعاية', Icons.local_pharmacy_outlined),
  ];

  @override
  void dispose() {
    _searchController.dispose();
    super.dispose();
  }

  bool _matchesCategory(StoreModel store) {
    if (_category == 'all') return true;
    final category = store.category.toLowerCase();
    final name = store.name.toLowerCase();
    final type = store.type.toLowerCase();
    switch (_category) {
      case 'seafood':
        return category == 'seafood' ||
            name.contains('بركات') ||
            name.contains('أسماك') ||
            type.contains('بحرية');
      case 'restaurant':
        return category == 'restaurant' ||
            category == 'sandwiches' ||
            name.contains('هند') ||
            name.contains('كشري') ||
            type.contains('كشري');
      case 'supermarket':
        return category == 'supermarket' ||
            name.contains('خير زمان') ||
            name.contains('هايبر') ||
            type.contains('سوبر') ||
            type.contains('هايبر');
      case 'breakfast':
        return category == 'breakfast' ||
            name.contains('فول') ||
            name.contains('فلافل') ||
            type.contains('فطور');
      case 'cafe':
        return category == 'cafe' ||
            name.contains('كافيه') ||
            type.contains('كافيه') ||
            type.contains('مشروبات');
      case 'pharmacy':
        return category == 'pharmacy' ||
            name.contains('صيدلية') ||
            type.contains('طبية');
      default:
        return category == _category;
    }
  }

  @override
  Widget build(BuildContext context) {
    final catalog = context.watch<CatalogProvider>();
    final allStores = catalog.allStores;
    final stores = MerchantLogoCard.byAvailability(
      allStores.where((store) {
        final value = _search.toLowerCase();
        final matchesSearch =
            value.isEmpty ||
            store.name.toLowerCase().contains(value) ||
            store.type.toLowerCase().contains(value) ||
            store.category.toLowerCase().contains(value);
        return matchesSearch && _matchesCategory(store);
      }).toList(),
    );

    if (widget.selectedStoreId != null) {
      return StoreDetailsScreen(
        key: ValueKey(widget.selectedStoreId),
        storeId: widget.selectedStoreId!,
        embedded: true,
        onBack: widget.onBackToStores,
      );
    }

    final disabledTypes = context.watch<AppConfigProvider>().disabledStoreTypes;
    final visibleCategories = _categories
        .where(
          (tab) =>
              !(tab.$1 == 'pharmacy' && disabledTypes.contains('PHARM')) &&
              !(tab.$1 == 'restaurant' && disabledTypes.contains('REST')) &&
              !(tab.$1 == 'cafe' && disabledTypes.contains('CAFE')),
        )
        .toList();

    return SafeArea(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 14, 16, 8),
            child: Semantics(
              header: true,
              child: Text(
                'المتاجر',
                style: GoogleFonts.cairo(
                  fontSize: 20,
                  fontWeight: FontWeight.w900,
                  color: AppColors.navy,
                ),
              ),
            ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 0, 16, 10),
            child: CompactSearchField(
              controller: _searchController,
              hintText: 'ابحث عن متجر أو نوعه',
              onChanged: (value) => setState(() => _search = value.trim()),
            ),
          ),
          SizedBox(
            height:
                (MediaQuery.textScalerOf(
                              context,
                            ).scale(AppTheme.filterLabelSize) *
                            1.3 +
                        30)
                    .clamp(46.0, double.infinity),
            child: ListView.separated(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 2),
              scrollDirection: Axis.horizontal,
              itemCount: visibleCategories.length,
              separatorBuilder: (_, _) => const SizedBox(width: 8),
              itemBuilder: (context, index) {
                final tab = visibleCategories[index];
                final selected = _category == tab.$1;
                return ChoiceChip(
                  selected: selected,
                  onSelected: (_) => setState(() => _category = tab.$1),
                  showCheckmark: false,
                  label: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Icon(
                        tab.$3,
                        size: 15,
                        color: selected ? Colors.white : AppColors.textPrimary,
                      ),
                      const SizedBox(width: 5),
                      Text(
                        tab.$2,
                        maxLines: 1,
                        style: GoogleFonts.cairo(
                          fontSize: AppTheme.filterLabelSize,
                          height: 1.2,
                          fontWeight: FontWeight.w800,
                        ),
                      ),
                    ],
                  ),
                  selectedColor: AppColors.primary,
                  backgroundColor: Colors.white,
                  side: BorderSide(
                    color: selected ? AppColors.primary : AppColors.border,
                  ),
                  labelStyle: TextStyle(
                    color: selected ? Colors.white : AppColors.textPrimary,
                  ),
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(13),
                  ),
                  padding: const EdgeInsets.symmetric(horizontal: 7),
                );
              },
            ),
          ),
          Expanded(
            child: catalog.isLoading && allStores.isEmpty
                ? const CustomerSkeleton(
                    layout: CustomerSkeletonLayout.stores,
                    label: 'جارٍ تحميل المتاجر…',
                  )
                : stores.isEmpty
                ? Center(
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        const Icon(
                          Icons.storefront_outlined,
                          size: 38,
                          color: AppColors.textMuted,
                        ),
                        const SizedBox(height: 8),
                        Text(
                          catalog.errorMessage != null
                              ? 'تعذّر تحديث المتاجر'
                              : allStores.isEmpty
                              ? 'لا توجد متاجر متاحة حاليًا'
                              : 'لا توجد متاجر مطابقة',
                          textAlign: TextAlign.center,
                          style: GoogleFonts.cairo(
                            color: AppColors.textSecondary,
                          ),
                        ),
                        if (catalog.errorMessage != null)
                          TextButton(
                            onPressed: catalog.refresh,
                            child: const Text('إعادة المحاولة'),
                          )
                        else if (_category != 'all' || _search.isNotEmpty)
                          TextButton(
                            onPressed: () => setState(() {
                              _category = 'all';
                              _search = '';
                              _searchController.clear();
                            }),
                            child: Text(
                              'عرض جميع المتاجر',
                              style: GoogleFonts.cairo(
                                color: AppColors.primary,
                              ),
                            ),
                          ),
                      ],
                    ),
                  )
                : ListView.separated(
                    padding: const EdgeInsets.fromLTRB(16, 10, 16, 96),
                    itemCount: stores.length,
                    separatorBuilder: (_, _) => const SizedBox(height: 10),
                    itemBuilder: (context, index) => _StoreCard(
                      store: stores[index],
                      onTap: widget.onSelectStore == null
                          ? null
                          : () => widget.onSelectStore!(stores[index].id),
                    ),
                  ),
          ),
        ],
      ),
    );
  }
}

class _StoreCard extends StatelessWidget {
  const _StoreCard({required this.store, this.onTap});

  final StoreModel store;
  final VoidCallback? onTap;

  static const _busy = Color(0xFFB45309);

  TextStyle _meta([Color color = AppColors.textSecondary]) => GoogleFonts.cairo(
    fontSize: 11,
    height: 1.3,
    fontWeight: FontWeight.w700,
    color: color,
  );

  Widget _metaItem(IconData icon, String text, {Color? iconColor}) => Row(
    mainAxisSize: MainAxisSize.min,
    spacing: 3,
    children: [
      Icon(icon, size: 14, color: iconColor ?? AppColors.textMuted),
      Text(text, style: _meta()),
    ],
  );

  @override
  Widget build(BuildContext context) {
    final deliveryLabel = watchStoreDeliveryLabel(context, store);
    final time = store.deliveryTime
        .replaceAll('دقيقة', 'د')
        .replaceAll('دقائق', 'د')
        .trim();
    final status = store.isOpen
        ? null
        : store.isBusy
        ? ('مشغول الآن', _busy)
        : ('مغلق الآن', AppColors.navyLight);
    final rated = store.rating > 0 && store.ratingCount > 0;
    return Opacity(
      opacity: store.isClosed ? .6 : 1,
      child: Material(
        color: Colors.white,
        borderRadius: BorderRadius.circular(16),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap:
              onTap ??
              () => Navigator.of(context).push(
                MaterialPageRoute(
                  builder: (_) => StoreDetailsScreen(storeId: store.id),
                ),
              ),
          child: Container(
            padding: const EdgeInsets.all(10),
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(16),
              border: Border.all(color: const Color(0xFFE5E7EB)),
            ),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                ClipRRect(
                  borderRadius: BorderRadius.circular(14),
                  child: Container(
                    width: 76,
                    height: 76,
                    color: const Color(0xFFF8F9FC),
                    child: AppImage(
                      urlOrPath: store.effectiveLogo,
                      width: 76,
                      height: 76,
                      fit: BoxFit.cover,
                      fallbackIcon: Icons.storefront_rounded,
                    ),
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    spacing: 3,
                    children: [
                      Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Expanded(
                            child: Text(
                              store.name,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: GoogleFonts.cairo(
                                fontSize: 15,
                                height: 1.3,
                                fontWeight: FontWeight.w900,
                                color: AppColors.navy,
                              ),
                            ),
                          ),
                          if (status != null)
                            Container(
                              margin: const EdgeInsetsDirectional.only(
                                start: 6,
                              ),
                              padding: const EdgeInsets.symmetric(
                                horizontal: 7,
                                vertical: 1,
                              ),
                              decoration: BoxDecoration(
                                color: status.$2.withValues(alpha: .1),
                                borderRadius: BorderRadius.circular(999),
                              ),
                              child: Text(
                                status.$1,
                                style: _meta(
                                  status.$2,
                                ).copyWith(fontWeight: FontWeight.w900),
                              ),
                            ),
                        ],
                      ),
                      if (store.type.isNotEmpty)
                        Text(
                          store.type,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: _meta(AppColors.textMuted),
                        ),
                      Wrap(
                        spacing: 10,
                        runSpacing: 2,
                        crossAxisAlignment: WrapCrossAlignment.center,
                        children: [
                          if (rated)
                            _metaItem(
                              Icons.star_rounded,
                              '${store.rating.toStringAsFixed(1)} (${store.ratingCount})',
                              iconColor: const Color(0xFFF59E0B),
                            )
                          else
                            Text(
                              'جديد',
                              key: const Key('store-new-badge'),
                              style: _meta(
                                AppColors.primary,
                              ).copyWith(fontWeight: FontWeight.w900),
                            ),
                          if (time.isNotEmpty)
                            _metaItem(Icons.schedule_rounded, time),
                          if (deliveryLabel != null)
                            _metaItem(
                              Icons.delivery_dining_rounded,
                              deliveryLabel,
                            ),
                        ],
                      ),
                      if (store.minOrder > 0)
                        Text(
                          'الحد الأدنى للطلب ${formatCheckoutMoney(store.minOrder)}',
                          style: _meta(AppColors.textMuted),
                        ),
                    ],
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
