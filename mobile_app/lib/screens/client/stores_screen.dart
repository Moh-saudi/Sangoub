import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:provider/provider.dart';

import '../../core/constants/colors.dart';
import '../../core/theme/app_theme.dart';
import '../../models/store_model.dart';
import '../../providers/catalog_provider.dart';
import '../../providers/app_config_provider.dart';
import '../../providers/customer_shell_controller.dart';
import '../../widgets/app_image.dart';
import '../../widgets/checkout_totals.dart';
import '../../widgets/compact_search_field.dart';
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
    final stores = allStores.where((store) {
      final value = _search.toLowerCase();
      final matchesSearch =
          value.isEmpty ||
          store.name.toLowerCase().contains(value) ||
          store.type.toLowerCase().contains(value) ||
          store.category.toLowerCase().contains(value);
      return matchesSearch && _matchesCategory(store);
    }).toList();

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
            padding: const EdgeInsets.fromLTRB(16, 16, 16, 10),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                InkWell(
                  onTap: () => context.read<CustomerShellController>().select(
                    context,
                    0,
                  ),
                  child: Padding(
                    padding: const EdgeInsets.only(bottom: 6),
                    child: Text(
                      'الرئيسية / جميع المتاجر والشركاء',
                      style: GoogleFonts.cairo(
                        fontSize: 12,
                        color: AppColors.accountMuted,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ),
                ),
                Text(
                  'المتاجر والشركاء في العاصمة الإدارية',
                  style: GoogleFonts.cairo(
                    fontSize: 17,
                    fontWeight: FontWeight.w900,
                    color: AppColors.navy,
                  ),
                ),
                const SizedBox(height: 3),
                Text(
                  'تصفح أشهر المطاعم، السوبرماركت، والصيدليات المعتمدة للتوصيل السريع حتى بابك',
                  maxLines: 2,
                  style: GoogleFonts.cairo(
                    fontSize: 11,
                    color: AppColors.textSecondary,
                  ),
                ),
              ],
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
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 8, 16, 4),
            child: CompactSearchField(
              controller: _searchController,
              hintText: 'ابحث عن متجر أو نوعه',
              onChanged: (value) => setState(() => _search = value.trim()),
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
                    padding: const EdgeInsets.fromLTRB(16, 10, 16, 24),
                    itemCount: stores.length,
                    separatorBuilder: (_, _) => const SizedBox(height: 14),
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

  @override
  Widget build(BuildContext context) {
    final deliveryFee = store.deliveryFee;
    final statusColor = store.isOpen
        ? const Color(0xFF047857)
        : store.isBusy
        ? const Color(0xFF92400E)
        : AppColors.navyDark;
    return Material(
      color: Colors.white,
      borderRadius: BorderRadius.circular(18),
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
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(18),
            border: Border.all(color: const Color(0xFFE5E7EB)),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              AspectRatio(
                aspectRatio: 2.35,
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
                          colors: [
                            Color(0x45000000),
                            Colors.transparent,
                            Color(0x65000000),
                          ],
                        ),
                      ),
                    ),
                    PositionedDirectional(
                      top: 10,
                      start: 10,
                      end: 10,
                      child: Wrap(
                        alignment: WrapAlignment.spaceBetween,
                        spacing: 6,
                        runSpacing: 4,
                        children: [
                          if (store.deliveryTime.isNotEmpty)
                            _ImageBadge(
                              icon: Icons.access_time_rounded,
                              text: store.deliveryTime,
                            ),
                          if (deliveryFee != null)
                            _ImageBadge(
                              icon: Icons.delivery_dining_rounded,
                              text: deliveryFee == 0
                                  ? 'توصيل مجاني'
                                  : '${formatCheckoutMoney(deliveryFee)} توصيل',
                            ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
              Padding(
                padding: const EdgeInsets.all(13),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        ClipRRect(
                          borderRadius: BorderRadius.circular(12),
                          child: Container(
                            width: 48,
                            height: 48,
                            color: const Color(0xFFF8F9FC),
                            padding: const EdgeInsets.all(3),
                            child: AppImage(
                              urlOrPath: store.effectiveLogo,
                              fit: BoxFit.contain,
                              fallbackIcon: Icons.store_rounded,
                            ),
                          ),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                store.name,
                                maxLines: 2,
                                overflow: TextOverflow.ellipsis,
                                style: GoogleFonts.cairo(
                                  fontSize: 14,
                                  height: 1.25,
                                  fontWeight: FontWeight.w900,
                                  color: AppColors.navy,
                                ),
                              ),
                              Padding(
                                padding: const EdgeInsets.only(top: 4),
                                child: DecoratedBox(
                                  decoration: BoxDecoration(
                                    color: statusColor.withValues(alpha: .08),
                                    borderRadius: BorderRadius.circular(6),
                                  ),
                                  child: Padding(
                                    padding: const EdgeInsets.symmetric(
                                      horizontal: 6,
                                      vertical: 2,
                                    ),
                                    child: Text(
                                      store.statusLabel,
                                      style: GoogleFonts.cairo(
                                        color: statusColor,
                                        fontSize: AppTheme.catalogMetadataSize,
                                        height: 1.25,
                                        fontWeight: FontWeight.w800,
                                      ),
                                    ),
                                  ),
                                ),
                              ),
                              if (store.type.isNotEmpty)
                                Text(
                                  store.type,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: GoogleFonts.cairo(
                                    fontSize: AppTheme.filterLabelSize,
                                    color: AppColors.textSecondary,
                                  ),
                                ),
                              if (store.locationInDistrict.isNotEmpty) ...[
                                const SizedBox(height: 3),
                                Row(
                                  children: [
                                    const Icon(
                                      Icons.location_on_outlined,
                                      size: 12,
                                      color: AppColors.textMuted,
                                    ),
                                    const SizedBox(width: 2),
                                    Expanded(
                                      child: Text(
                                        store.locationInDistrict,
                                        maxLines: 1,
                                        overflow: TextOverflow.ellipsis,
                                        style: GoogleFonts.cairo(
                                          fontSize: 10,
                                          color: AppColors.textMuted,
                                        ),
                                      ),
                                    ),
                                  ],
                                ),
                              ],
                            ],
                          ),
                        ),
                        if (store.rating > 0)
                          Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 7,
                              vertical: 3,
                            ),
                            decoration: BoxDecoration(
                              color: const Color(0xFFFFFBEB),
                              borderRadius: BorderRadius.circular(8),
                              border: Border.all(
                                color: const Color(0xFFFFE6A0),
                              ),
                            ),
                            child: Row(
                              children: [
                                const Icon(
                                  Icons.star_rounded,
                                  size: 13,
                                  color: Color(0xFFF59E0B),
                                ),
                                const SizedBox(width: 2),
                                Text(
                                  store.rating.toStringAsFixed(1),
                                  style: GoogleFonts.cairo(
                                    fontSize: 10,
                                    fontWeight: FontWeight.w900,
                                    color: AppColors.navy,
                                  ),
                                ),
                              ],
                            ),
                          ),
                      ],
                    ),
                    const SizedBox(height: 11),
                    const Divider(height: 1, color: AppColors.borderLight),
                    const SizedBox(height: 9),
                    Wrap(
                      alignment: WrapAlignment.spaceBetween,
                      spacing: 8,
                      runSpacing: 2,
                      children: [
                        Text(
                          'الحد الأدنى: ${formatCheckoutMoney(store.minOrder == 0 ? 20 : store.minOrder)}',
                          style: GoogleFonts.cairo(
                            fontSize: 10,
                            fontWeight: FontWeight.w700,
                            color: AppColors.textSecondary,
                          ),
                        ),
                        Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Text(
                              'عرض المنيو',
                              style: GoogleFonts.cairo(
                                fontSize: 11,
                                fontWeight: FontWeight.w900,
                                color: AppColors.primary,
                              ),
                            ),
                            const Icon(
                              Icons.chevron_left_rounded,
                              size: 17,
                              color: AppColors.primary,
                            ),
                          ],
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _ImageBadge extends StatelessWidget {
  const _ImageBadge({required this.icon, required this.text});
  final IconData icon;
  final String text;

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
    decoration: BoxDecoration(
      color: Colors.black.withValues(alpha: .65),
      borderRadius: BorderRadius.circular(10),
    ),
    child: Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Icon(icon, size: 12, color: AppColors.primaryLight),
        const SizedBox(width: 4),
        Flexible(
          child: Text(
            text,
            maxLines: 2,
            overflow: TextOverflow.ellipsis,
            style: GoogleFonts.cairo(
              color: Colors.white,
              fontSize: AppTheme.catalogMetadataSize,
              height: 1.25,
              fontWeight: FontWeight.w800,
            ),
          ),
        ),
      ],
    ),
  );
}
