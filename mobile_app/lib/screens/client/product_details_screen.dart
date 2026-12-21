import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:provider/provider.dart';

import '../../core/constants/colors.dart';
import '../../core/theme/app_theme.dart';
import '../../models/customer_product_filter.dart';
import '../../models/product_model.dart';
import '../../models/store_model.dart';
import '../../providers/catalog_provider.dart';
import '../../providers/favorites_provider.dart';
import '../../providers/orders_provider.dart';
import '../../widgets/app_image.dart';
import '../../widgets/cart_store_switch.dart';
import '../../widgets/checkout_totals.dart';
import '../../widgets/favorite_button.dart';
import '../../widgets/product_social_proof_bar.dart';
import 'store_details_screen.dart';

class ProductDetailsScreen extends StatefulWidget {
  const ProductDetailsScreen({
    super.key,
    required this.product,
    this.isModal = false,
  });

  final ProductModel product;
  final bool isModal;

  @override
  State<ProductDetailsScreen> createState() => _ProductDetailsScreenState();
}

class _ProductDetailsScreenState extends State<ProductDetailsScreen> {
  static const _mutedSurface = Color(0xFFF8F9FA);
  static const _saleRed = Color(0xFFE11D48);
  static const _busyAmber = Color(0xFFB45309);
  static final _measurement = RegExp(
    r'(\d+(?:\.\d+)?)\s*(جرام|جم|كجم|كيلو|لتر|مل|قرص|كبسولة|قطعة|أكياس|كيس|زجاجة|مفرش|منديل|علبة)',
  );
  static const _attributeLabels = {
    'serving_size': 'حجم الوجبة',
    'origin': 'بلد المنشأ',
    'storage': 'إرشادات الحفظ',
    'flavor': 'النكهة',
    'ingredients': 'المكونات',
  };

  final _scroll = ScrollController();
  final _notes = TextEditingController();
  late ProductModel _product;
  late Map<String, String> _selected;
  int _quantity = 1;
  bool _adding = false;
  bool _showNotes = false;

  @override
  void initState() {
    super.initState();
    _setProduct(widget.product);
  }

  @override
  void didUpdateWidget(covariant ProductDetailsScreen oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.product.id != widget.product.id) _setProduct(widget.product);
  }

  @override
  void dispose() {
    _scroll.dispose();
    _notes.dispose();
    super.dispose();
  }

  void _setProduct(ProductModel product) {
    _product = product;
    _selected = initialVariantSelection(product.optionGroups);
    _quantity = 1;
    _showNotes = false;
    _notes.clear();
  }

  void _selectRelated(ProductModel product) {
    FocusManager.instance.primaryFocus?.unfocus();
    setState(() => _setProduct(product));
    if (_scroll.hasClients) _scroll.jumpTo(0);
  }

  double get _total =>
      calculateVariantPrice(
        _product.price,
        _product.optionGroups,
        _selected,
      ).unitPrice *
      _quantity;

  Future<void> _copyProductLink() async {
    final link = Uri.https('sangoub.el7lm.com', '/products/${_product.id}');
    await Clipboard.setData(ClipboardData(text: link.toString()));
    if (mounted) _message('تم نسخ رابط المنتج للمشاركة.');
  }

  void _openStore(StoreModel store) =>
      Navigator.of(context).pushReplacement<void, void>(
        MaterialPageRoute<void>(
          builder: (_) => StoreDetailsScreen(storeId: store.id),
        ),
      );

  void _message(String text) {
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(
          text,
          style: _text(color: Theme.of(context).colorScheme.onInverseSurface),
        ),
        behavior: SnackBarBehavior.floating,
      ),
    );
  }

  Future<void> _add(ProductModel product, {required bool fromDetails}) async {
    if (_adding || !product.isAvailable) return;
    final catalog = context.read<CatalogProvider>();
    if (!catalog.canOrderFromStore(product.storeId)) {
      _message('هذا المتجر لا يستقبل طلبات جديدة حاليًا.');
      return;
    }
    if (!fromDetails && product.optionGroups.isNotEmpty) {
      _selectRelated(product);
      return;
    }
    if (fromDetails) {
      final problem = validateVariantSelection(product.optionGroups, _selected);
      if (problem != null) {
        _message(problem);
        return;
      }
    }
    setState(() => _adding = true);
    try {
      final added = await addProductWithStoreSwitch(
        context,
        product,
        quantity: fromDetails ? _quantity : 1,
        options: fromDetails ? Map.of(_selected) : null,
        notes: fromDetails ? _notes.text.trim() : null,
      );
      if (!mounted || !added) return;
      if (fromDetails) Navigator.of(context).pop();
    } finally {
      if (mounted) setState(() => _adding = false);
    }
  }

  TextStyle _text({
    double size = 12,
    Color color = AppColors.navyDark,
    FontWeight weight = FontWeight.w700,
  }) => GoogleFonts.cairo(
    fontSize: size,
    color: color,
    fontWeight: weight,
    height: 1.4,
  );

  BoxDecoration _panel({
    Color color = _mutedSurface,
    Color border = AppColors.borderLight,
  }) => BoxDecoration(
    color: color,
    borderRadius: BorderRadius.circular(12),
    border: Border.all(color: border),
  );

  Widget _heading(Widget icon, String title) => Row(
    children: [
      icon,
      const SizedBox(width: 5),
      Flexible(
        child: Text(title, style: _text(weight: FontWeight.w900)),
      ),
    ],
  );

  Widget _chip(
    String label,
    Color background,
    Color foreground, {
    TextDirection? direction,
    String? semanticsLabel,
  }) => DecoratedBox(
    decoration: BoxDecoration(
      color: background,
      borderRadius: BorderRadius.circular(6),
    ),
    child: Padding(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      child: Text(
        label,
        textDirection: direction,
        semanticsLabel: semanticsLabel,
        style: _text(size: 11, color: foreground),
      ),
    ),
  );

  Widget _hero(bool orderedBefore) {
    final product = _product;
    return Padding(
      padding: const EdgeInsets.fromLTRB(13, 2, 13, 0),
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxHeight: 240),
        child: AspectRatio(
          aspectRatio: 1.45,
          child: Stack(
            children: [
              Positioned.fill(
                child: DecoratedBox(
                  decoration: BoxDecoration(
                    color: _mutedSurface,
                    borderRadius: BorderRadius.circular(20),
                  ),
                  child: Padding(
                    padding: const EdgeInsets.all(12),
                    child: AppImage(
                      urlOrPath: product.effectiveImageUrl,
                      fit: BoxFit.contain,
                      borderRadius: BorderRadius.circular(16),
                      fallbackIcon: Icons.shopping_bag_outlined,
                    ),
                  ),
                ),
              ),
              if (product.hasDiscount && product.discountPercentage > 0)
                PositionedDirectional(
                  end: 10,
                  top: 10,
                  child: _chip(
                    '-${product.discountPercentage}%',
                    _saleRed,
                    Colors.white,
                    direction: TextDirection.ltr,
                    semanticsLabel: 'خصم ${product.discountPercentage} بالمئة',
                  ),
                ),
              if (orderedBefore || product.visibleBadge?.isNotEmpty == true)
                Positioned(
                  right: 12,
                  left: 12,
                  top: 8,
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      if (orderedBefore)
                        _chip(
                          'طلبته سابقاً',
                          const Color(0xFF059669),
                          Colors.white,
                        ),
                      if (product.visibleBadge?.isNotEmpty == true)
                        Padding(
                          padding: const EdgeInsets.only(top: 4),
                          child: _chip(
                            product.visibleBadge!,
                            AppColors.primary,
                            Colors.white,
                          ),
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

  PreferredSizeWidget _actionBar() => AppBar(
    primary: !widget.isModal,
    automaticallyImplyLeading: false,
    toolbarHeight: 48,
    leadingWidth: 56,
    backgroundColor: AppColors.surface,
    scrolledUnderElevation: 0,
    leading: IconButton(
      tooltip: widget.isModal ? 'إغلاق تفاصيل الصنف' : 'رجوع',
      onPressed: () => Navigator.of(context).pop(),
      color: AppColors.navy,
      icon: widget.isModal
          ? const Icon(Icons.close_rounded, size: 20)
          : const BackButtonIcon(),
    ),
    actions: [
      FavoriteButton(productId: _product.id, diameter: 34),
      IconButton(
        tooltip: 'مشاركة رابط المنتج',
        onPressed: _copyProductLink,
        color: AppColors.navy,
        icon: const Icon(Icons.ios_share_rounded, size: 20),
      ),
      const SizedBox(width: 4),
    ],
  );

  List<({String label, String value})> _specifications(
    ProductModel product,
    String measurement,
  ) {
    final brand = product.brand.trim();
    return [
      if (brand.isNotEmpty) (label: 'العلامة التجارية', value: brand),
      if (measurement.isNotEmpty)
        (label: 'الوزن / الحجم الصافي', value: measurement),
      for (final spec in product.specifications.entries)
        (label: _attributeLabels[spec.key] ?? spec.key, value: spec.value),
    ];
  }

  Widget _details(
    String description,
    List<({String label, String value})> specs,
  ) => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    spacing: 8,
    children: [
      Semantics(
        header: true,
        child: Text('تفاصيل المنتج', style: _text(weight: FontWeight.w900)),
      ),
      if (description.isNotEmpty)
        Text(
          description,
          style: _text(color: AppColors.textSecondary, weight: FontWeight.w500),
        ),
      for (final spec in specs)
        Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          spacing: 12,
          children: [
            Expanded(
              child: Text(
                spec.label,
                style: _text(
                  color: AppColors.textSecondary,
                  weight: FontWeight.w600,
                ),
              ),
            ),
            Expanded(
              child: Text(spec.value, textAlign: TextAlign.end, style: _text()),
            ),
          ],
        ),
    ],
  );

  Widget _price(ProductModel product) => Wrap(
    alignment: WrapAlignment.spaceBetween,
    crossAxisAlignment: WrapCrossAlignment.center,
    spacing: 8,
    runSpacing: 4,
    children: [
      Wrap(
        spacing: 8,
        crossAxisAlignment: WrapCrossAlignment.center,
        children: [
          Text(
            formatCheckoutMoney(product.price),
            style: _text(
              size: 20,
              color: product.hasDiscount ? _saleRed : AppColors.primaryDark,
              weight: FontWeight.w900,
            ),
          ),
          if (product.hasDiscount)
            Text(
              formatCheckoutMoney(product.originalPrice!),
              style: _text(
                color: AppColors.accountMuted,
              ).copyWith(decoration: TextDecoration.lineThrough),
            ),
        ],
      ),
      if (product.hasDiscount)
        _chip(
          'وفّر ${formatCheckoutMoney(product.originalPrice! - product.price)}',
          const Color(0xFFFFE4E6),
          _saleRed,
        ),
    ],
  );

  Widget _options(ProductOptionGroup group) => Container(
    padding: const EdgeInsets.all(10),
    decoration: _panel(border: AppColors.border),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Wrap(
          spacing: 8,
          crossAxisAlignment: WrapCrossAlignment.center,
          children: [
            Text(group.title, style: _text(weight: FontWeight.w900)),
            _groupBadge(group),
          ],
        ),
        const SizedBox(height: 5),
        Wrap(
          spacing: 6,
          children: [
            for (final option in group.availableOptions)
              _optionChip(group, option.name, switch (optionPriceLabel(
                option,
                group,
                formatCheckoutMoney,
              )) {
                final String price => '${option.name} $price',
                _ => option.name,
              }),
            if (!group.required && !group.multiple && !group.isPrimary)
              _optionChip(group, null, 'بدون إضافة'),
          ],
        ),
      ],
    ),
  );

  /// "إجباري · اختر واحداً" for the main variant, "اختياري · ..." otherwise.
  Widget _groupBadge(ProductOptionGroup group) {
    final chosen = group.parseSelected(_selected[group.title]);
    final mandatory = group.required || group.isPrimary;
    final String label;
    if (mandatory) {
      label = chosen.isEmpty
          ? 'إجباري · اختر واحداً'
          : 'إجباري · تم اختيار: ${chosen.first}';
    } else if (group.multiple) {
      label = chosen.isEmpty
          ? 'اختياري · يمكنك اختيار أكثر من إضافة'
          : 'اختياري · تم اختيار ${chosen.length}';
    } else {
      label = chosen.isEmpty
          ? 'اختياري'
          : 'اختياري · تم اختيار: ${chosen.first}';
    }
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
      decoration: BoxDecoration(
        color: mandatory ? const Color(0xFFFFEDD5) : Colors.white,
        borderRadius: BorderRadius.circular(6),
        border: mandatory ? null : Border.all(color: AppColors.border),
      ),
      child: Text(
        label,
        key: ValueKey('option-badge-${group.title}'),
        style: _text(
          size: 10,
          weight: FontWeight.w800,
          color: mandatory ? const Color(0xFF9A3412) : AppColors.accountMuted,
        ),
      ),
    );
  }

  Widget _optionChip(ProductOptionGroup group, String? value, String label) {
    final selected = value == null
        ? _selected[group.title] == null
        : group.isSelected(_selected[group.title], value);
    void onTap() => setState(() {
      final next = group.toggleValue(_selected[group.title], value);
      if (next == null) {
        _selected.remove(group.title);
      } else {
        _selected[group.title] = next;
      }
    });
    if (group.multiple && value != null) {
      return FilterChip(
        label: Text(
          label,
          style: _text(
            size: AppTheme.filterLabelSize,
            color: selected ? Colors.white : AppColors.navy,
          ),
        ),
        selected: selected,
        selectedColor: AppColors.primary,
        backgroundColor: Colors.white,
        checkmarkColor: Colors.white,
        showCheckmark: true,
        side: BorderSide(
          color: selected ? AppColors.primary : AppColors.border,
        ),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
        onSelected: _adding ? null : (_) => onTap(),
      );
    }
    return ChoiceChip(
      label: Text(
        label,
        style: _text(
          size: AppTheme.filterLabelSize,
          color: selected ? Colors.white : AppColors.navy,
        ),
      ),
      selected: selected,
      selectedColor: AppColors.primary,
      backgroundColor: Colors.white,
      showCheckmark: false,
      side: BorderSide(color: selected ? AppColors.primary : AppColors.border),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
      onSelected: _adding ? null : (_) => onTap(),
    );
  }

  Widget _related(CatalogProvider catalog, ProductModel product) {
    final related = CustomerProductFilter.related(product, catalog.products);
    if (related.isEmpty) return const SizedBox.shrink();
    return _rail('منتجات مشابهة', related, catalog);
  }

  Widget _relatedCard(ProductModel item, StoreModel? store) {
    final canOrder = item.isAvailable && store?.isOpen == true;
    return SizedBox(
      width: 125,
      child: Material(
        color: Colors.white,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(12),
          side: const BorderSide(color: AppColors.border),
        ),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: _adding ? null : () => _selectRelated(item),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              AspectRatio(
                aspectRatio: 1.2,
                child: AppImage(
                  urlOrPath: item.effectiveImageUrl,
                  fit: BoxFit.cover,
                  borderRadius: BorderRadius.circular(12),
                ),
              ),
              const SizedBox(height: 4),
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: 7),
                child: Text(
                  item.name,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: _text(size: 11),
                ),
              ),
              const Spacer(),
              Padding(
                padding: const EdgeInsets.fromLTRB(7, 0, 7, 3),
                child: Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Text(
                            formatCheckoutMoney(item.price),
                            style: _text(
                              size: 11,
                              color: item.hasDiscount
                                  ? _saleRed
                                  : AppColors.primary,
                              weight: FontWeight.w800,
                            ),
                          ),
                          if (item.hasDiscount)
                            Text(
                              formatCheckoutMoney(item.originalPrice!),
                              style:
                                  _text(
                                    size: 10,
                                    color: AppColors.accountMuted,
                                    weight: FontWeight.w600,
                                  ).copyWith(
                                    decoration: TextDecoration.lineThrough,
                                  ),
                            ),
                        ],
                      ),
                    ),
                    if (canOrder)
                      IconButton(
                        tooltip: 'إضافة ${item.name} للسلة',
                        onPressed: _adding
                            ? null
                            : () => _add(item, fromDetails: false),
                        icon: const Icon(Icons.add_rounded, size: 17),
                        style: IconButton.styleFrom(
                          foregroundColor: AppColors.primary,
                          minimumSize: const Size.square(48),
                        ),
                      )
                    else
                      Tooltip(
                        message: item.isAvailable
                            ? store?.statusLabel ?? 'الطلب غير متاح'
                            : 'الصنف غير متاح',
                        child: const Padding(
                          padding: EdgeInsets.symmetric(
                            horizontal: 8,
                            vertical: 9,
                          ),
                          child: Icon(
                            Icons.lock_outline_rounded,
                            size: 15,
                            color: AppColors.accountMuted,
                          ),
                        ),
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

  /// One line under the store name, in the store's own state colour: the
  /// delivery time when it takes orders, otherwise why it does not.
  ({String text, Color color, IconData icon}) _storeState(StoreModel? store) {
    if (store == null || store.isClosed) {
      return (
        text: 'مغلق الآن',
        color: AppColors.accountMuted,
        icon: Icons.nightlight_round,
      );
    }
    if (!store.isOpen) {
      return (
        text: 'مشغول الآن، لا يستقبل طلبات مؤقتًا',
        color: _busyAmber,
        icon: Icons.hourglass_top_rounded,
      );
    }
    final time = store.deliveryTime
        .replaceAll('دقيقة', 'د')
        .replaceAll('دقائق', 'د')
        .trim();
    return (
      text: time.isEmpty ? 'مفتوح الآن' : 'مفتوح · التوصيل خلال $time',
      color: const Color(0xFF047857),
      icon: Icons.schedule_rounded,
    );
  }

  Widget _storeCard(StoreModel? store, String storeName) {
    final state = _storeState(store);
    return Material(
      color: _mutedSurface,
      borderRadius: BorderRadius.circular(14),
      child: InkWell(
        borderRadius: BorderRadius.circular(14),
        onTap: store == null ? null : () => _openStore(store),
        child: Padding(
          padding: const EdgeInsets.fromLTRB(10, 8, 6, 8),
          child: Row(
            children: [
              ClipOval(
                child: AppImage(
                  urlOrPath: store?.effectiveLogo,
                  width: 38,
                  height: 38,
                  fit: BoxFit.cover,
                  fallbackIcon: Icons.storefront_outlined,
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      storeName,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: _text(weight: FontWeight.w800),
                    ),
                    Row(
                      children: [
                        Icon(state.icon, size: 13, color: state.color),
                        const SizedBox(width: 4),
                        Flexible(
                          child: Text(
                            state.text,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: _text(size: 11, color: state.color),
                          ),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
              if (store != null)
                const Icon(
                  Icons.chevron_left_rounded,
                  color: AppColors.accountMuted,
                ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _rail(
    String title,
    List<ProductModel> items,
    CatalogProvider catalog,
  ) => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      const SizedBox(height: 14),
      Semantics(
        header: true,
        child: Text(title, style: _text(size: 14, weight: FontWeight.w900)),
      ),
      const SizedBox(height: 8),
      SingleChildScrollView(
        scrollDirection: Axis.horizontal,
        child: IntrinsicHeight(
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            spacing: 8,
            children: [
              for (final item in items)
                _relatedCard(item, catalog.getStoreById(item.storeId)),
            ],
          ),
        ),
      ),
    ],
  );

  Widget _moreFromStore(
    CatalogProvider catalog,
    ProductModel product,
    String storeName,
  ) {
    final shown = {
      product.id,
      for (final item in CustomerProductFilter.related(
        product,
        catalog.products,
      ))
        item.id,
    };
    final items = [
      for (final item in catalog.products)
        if (item.storeId == product.storeId &&
            item.isAvailable &&
            !shown.contains(item.id))
          item,
    ].take(10).toList();
    if (items.isEmpty) return const SizedBox.shrink();
    return _rail('المزيد من $storeName', items, catalog);
  }

  /// Shown in place of the add button when the product cannot be ordered:
  /// says why in the customer's terms and offers to save it for later.
  Widget _unavailableNotice(ProductModel product, StoreModel? store) {
    final (title, body, color, icon) = !product.isAvailable
        ? (
            'هذا الصنف غير متاح حاليًا',
            'احفظه في المفضلة لتجده بسهولة عند توفره.',
            AppColors.accountMuted,
            Icons.remove_shopping_cart_outlined,
          )
        : store != null && !store.isOpen && !store.isClosed
        ? (
            'المتجر مشغول الآن',
            'لا يستقبل طلبات جديدة مؤقتًا. احفظ الصنف واطلبه بعد قليل.',
            _busyAmber,
            Icons.hourglass_top_rounded,
          )
        : (
            'المتجر مغلق الآن',
            'احفظ الصنف في المفضلة واطلبه عند فتح المتجر.',
            AppColors.accountMuted,
            Icons.nightlight_round,
          );
    final favorites = context.watch<FavoritesProvider?>();
    final saved = favorites?.isFavorite(product.id) ?? false;
    return Row(
      children: [
        Icon(icon, color: color, size: 24),
        const SizedBox(width: 10),
        Expanded(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                title,
                style: _text(color: color, weight: FontWeight.w900),
              ),
              Text(
                body,
                style: _text(
                  size: 11,
                  color: AppColors.textSecondary,
                  weight: FontWeight.w600,
                ),
              ),
            ],
          ),
        ),
        if (favorites != null) ...[
          const SizedBox(width: 8),
          OutlinedButton.icon(
            onPressed: () => favorites.toggle(product.id),
            icon: Icon(
              saved ? Icons.favorite_rounded : Icons.favorite_border_rounded,
              size: 18,
            ),
            label: Text(saved ? 'محفوظ' : 'احفظه'),
            style: OutlinedButton.styleFrom(
              foregroundColor: AppColors.primary,
              side: const BorderSide(color: AppColors.primary),
              minimumSize: const Size(48, 44),
              padding: const EdgeInsets.symmetric(horizontal: 12),
              textStyle: _text(weight: FontWeight.w800),
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(12),
              ),
            ),
          ),
        ],
      ],
    );
  }

  Widget _footer(ProductModel product, StoreModel? store, bool canOrder) =>
      ColoredBox(
        color: Colors.white,
        child: SafeArea(
          top: false,
          child: Container(
            decoration: const BoxDecoration(
              border: Border(top: BorderSide(color: AppColors.border)),
            ),
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
            child: !canOrder
                ? _unavailableNotice(product, store)
                : Row(
                    children: [
                      Container(
                        decoration: _panel(
                          color: AppColors.surfaceMuted,
                          border: AppColors.border,
                        ),
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            _quantityButton(
                              'تقليل الكمية',
                              Icons.remove,
                              _quantity > 1 && !_adding,
                              -1,
                            ),
                            Text(
                              '$_quantity',
                              style: _text(weight: FontWeight.w900),
                            ),
                            _quantityButton(
                              'زيادة الكمية',
                              Icons.add,
                              _quantity < 50 && !_adding,
                              1,
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: FilledButton(
                          onPressed: _adding
                              ? null
                              : () => _add(product, fromDetails: true),
                          style: FilledButton.styleFrom(
                            backgroundColor: AppColors.primary,
                            padding: const EdgeInsets.symmetric(
                              horizontal: 9,
                              vertical: 8,
                            ),
                            minimumSize: const Size(0, 48),
                            shape: RoundedRectangleBorder(
                              borderRadius: BorderRadius.circular(12),
                            ),
                          ),
                          child: SizedBox(
                            width: double.infinity,
                            child: OverflowBar(
                              spacing: 8,
                              overflowSpacing: 4,
                              alignment: MainAxisAlignment.spaceBetween,
                              overflowAlignment: OverflowBarAlignment.end,
                              children: [
                                Text(
                                  'أضف للسلة',
                                  textAlign: TextAlign.center,
                                  style: _text(
                                    color: Colors.white,
                                    weight: FontWeight.w900,
                                  ),
                                ),
                                Text(
                                  formatCheckoutMoney(_total),
                                  textAlign: TextAlign.end,
                                  style: _text(
                                    color: Colors.white,
                                    weight: FontWeight.w900,
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ),
                      ),
                    ],
                  ),
          ),
        ),
      );

  Widget _quantityButton(
    String tooltip,
    IconData icon,
    bool enabled,
    int change,
  ) => IconButton(
    tooltip: tooltip,
    icon: Icon(icon, size: 16),
    onPressed: enabled ? () => setState(() => _quantity += change) : null,
    style: IconButton.styleFrom(
      minimumSize: const Size.square(48),
      padding: EdgeInsets.zero,
      visualDensity: VisualDensity.standard,
    ),
  );

  @override
  Widget build(BuildContext context) {
    final product = _product;
    final catalog = context.watch<CatalogProvider>();
    final store = catalog.getStoreById(product.storeId);
    final canOrder =
        product.isAvailable && catalog.canOrderFromStore(product.storeId);
    final orderedBefore = context.select<OrdersProvider?, bool>(
      (orders) =>
          orders?.orders.any(
            (order) => order.items.any((item) => item.productId == product.id),
          ) ??
          false,
    );
    final storeName =
        store?.name ??
        (product.storeName.isNotEmpty ? product.storeName : 'سنجوب');
    final match =
        _measurement.firstMatch(product.name) ??
        _measurement.firstMatch(product.description);
    final measurement = match == null ? '' : '${match[1]} ${match[2]}';
    final specs = _specifications(product, measurement);

    return Scaffold(
      backgroundColor: Colors.white,
      appBar: _actionBar(),
      body: SafeArea(
        top: false,
        bottom: false,
        child: SingleChildScrollView(
          controller: _scroll,
          keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              _hero(orderedBefore),
              Padding(
                padding: const EdgeInsets.fromLTRB(13, 8, 13, 16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    if (product.category.isNotEmpty &&
                        product.category != 'عام')
                      Padding(
                        padding: const EdgeInsets.only(bottom: 2),
                        child: Text(
                          product.category,
                          style: _text(size: 11, color: AppColors.primary),
                        ),
                      ),
                    Semantics(
                      header: true,
                      child: Text(
                        product.name,
                        style: _text(
                          size: 17,
                          weight: FontWeight.w800,
                        ).copyWith(height: 1.25),
                      ),
                    ),
                    if (product.nameEn.isNotEmpty)
                      Text(
                        product.nameEn,
                        style: _text(size: 11, color: AppColors.accountMuted),
                        textDirection: TextDirection.ltr,
                        textAlign: TextAlign.right,
                      ),
                    const SizedBox(height: 4),
                    _price(product),
                    ProductSocialProofBar(
                      product: product,
                      quantity: _quantity,
                    ),
                    const SizedBox(height: 12),
                    _storeCard(store, storeName),
                    if (product.optionGroups.isNotEmpty) ...[
                      const SizedBox(height: 12),
                      _heading(
                        const Icon(
                          Icons.tune_rounded,
                          size: 16,
                          color: AppColors.primary,
                        ),
                        'خيارات الطلب',
                      ),
                      for (final group in product.optionGroups) ...[
                        const SizedBox(height: 6),
                        _options(group),
                      ],
                    ],
                    if (product.description.isNotEmpty || specs.isNotEmpty) ...[
                      const Divider(height: 24, color: AppColors.border),
                      _details(product.description, specs),
                    ],
                    if (canOrder) ...[
                      const SizedBox(height: 8),
                      if (_showNotes)
                        TextField(
                          controller: _notes,
                          autofocus: true,
                          maxLength: 500,
                          style: _text(weight: FontWeight.w500),
                          textInputAction: TextInputAction.done,
                          decoration: InputDecoration(
                            labelText: 'ملاحظة للطلب',
                            filled: true,
                            fillColor: _mutedSurface,
                            counterText: '',
                            border: OutlineInputBorder(
                              borderRadius: BorderRadius.circular(12),
                            ),
                            enabledBorder: OutlineInputBorder(
                              borderRadius: BorderRadius.circular(12),
                              borderSide: const BorderSide(
                                color: AppColors.border,
                              ),
                            ),
                          ),
                        )
                      else
                        Align(
                          alignment: AlignmentDirectional.centerStart,
                          child: TextButton.icon(
                            onPressed: () => setState(() => _showNotes = true),
                            icon: const Icon(Icons.add_rounded, size: 18),
                            label: const Text('إضافة ملاحظة'),
                            style: TextButton.styleFrom(
                              foregroundColor: AppColors.navy,
                              minimumSize: const Size(48, 48),
                              padding: const EdgeInsets.symmetric(
                                horizontal: 4,
                              ),
                              textStyle: _text(),
                            ),
                          ),
                        ),
                    ],
                    const SizedBox(height: 8),
                    _related(catalog, product),
                    _moreFromStore(catalog, product, storeName),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
      bottomNavigationBar: _footer(product, store, canOrder),
    );
  }
}

Future<void> showProductDetailsModal(
  BuildContext context,
  ProductModel product,
) => showModalBottomSheet<void>(
  context: context,
  isScrollControlled: true,
  useSafeArea: true,
  backgroundColor: Colors.transparent,
  barrierColor: const Color(0x99000000),
  constraints: const BoxConstraints(maxWidth: 512),
  builder: (context) => FractionallySizedBox(
    heightFactor: .92,
    child: ClipRRect(
      borderRadius: const BorderRadius.vertical(top: Radius.circular(24)),
      child: ProductDetailsScreen(product: product, isModal: true),
    ),
  ),
);
