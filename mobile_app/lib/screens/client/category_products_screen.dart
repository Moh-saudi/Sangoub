import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:provider/provider.dart';
import '../../core/constants/colors.dart';
import '../../core/theme/app_theme.dart';
import '../../models/customer_product_filter.dart';
import '../../models/product_model.dart';
import '../../providers/cart_provider.dart';
import '../../providers/catalog_provider.dart';
import '../../providers/customer_shell_controller.dart';
import '../../widgets/catalog_product_card.dart';
import '../../widgets/customer_page_frame.dart';
import '../../widgets/storefront_bottom_dock.dart';
import '../../widgets/storefront_cart_bar.dart';
import 'checkout_invoice_screen.dart';
import 'product_details_screen.dart';

/// One home category on its own page, so choosing a category feels like
/// going somewhere instead of the home list changing in place.
class CategoryProductsScreen extends StatefulWidget {
  const CategoryProductsScreen({super.key, required this.category});

  final String category;

  @override
  State<CategoryProductsScreen> createState() => _CategoryProductsScreenState();
}

class _CategoryProductsScreenState extends State<CategoryProductsScreen> {
  String _filter = 'all';

  static bool _popular(ProductModel product) =>
      product.isPopular ||
      (product.badge?.contains('طلب') ?? false) ||
      (product.badge?.contains('الأكثر') ?? false);

  Widget _chip(String label, String value) {
    final selected = _filter == value;
    return Padding(
      padding: const EdgeInsetsDirectional.only(end: 6),
      child: ChoiceChip(
        label: Text(label),
        selected: selected,
        showCheckmark: false,
        onSelected: (_) => setState(() => _filter = value),
        labelStyle: GoogleFonts.cairo(
          fontSize: AppTheme.filterLabelSize,
          fontWeight: FontWeight.bold,
          color: selected ? Colors.white : const Color(0xFF374151),
        ),
        selectedColor: const Color(0xFF111827),
        backgroundColor: Colors.white,
        side: BorderSide(
          color: selected ? const Color(0xFF111827) : const Color(0xFFE5E7EB),
        ),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final catalog = context.watch<CatalogProvider>();
    final cart = context.watch<CartProvider>();
    final shell = context.read<CustomerShellController>();
    final all = catalog.productsInCategory(widget.category);
    final products = all.where((product) {
      switch (_filter) {
        case 'popular':
          return _popular(product);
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
    if (_filter == 'offers') products.sort(CustomerProductFilter.compareOffers);

    return CustomerPageFrame(
      title: widget.category,
      bottomNavigationBar: Column(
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
        slivers: [
          SliverToBoxAdapter(
            child: SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              padding: const EdgeInsets.fromLTRB(14, 12, 14, 8),
              child: Row(
                children: [
                  _chip('الكل', 'all'),
                  _chip('الأكثر طلباً', 'popular'),
                  _chip('عروض التوفير', 'offers'),
                  _chip('أسرع توصيل', 'fast'),
                ],
              ),
            ),
          ),
          if (products.isEmpty)
            SliverFillRemaining(
              hasScrollBody: false,
              child: Center(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const Icon(
                      Icons.inventory_2_outlined,
                      size: 36,
                      color: AppColors.textMuted,
                    ),
                    const SizedBox(height: 8),
                    Text(
                      all.isEmpty
                          ? 'لا توجد أصناف في هذا القسم حاليًا'
                          : 'لا توجد أصناف مطابقة للتصفية',
                      style: GoogleFonts.cairo(
                        fontSize: 13,
                        fontWeight: FontWeight.w700,
                        color: AppColors.navy,
                      ),
                    ),
                    if (all.isNotEmpty)
                      TextButton(
                        onPressed: () => setState(() => _filter = 'all'),
                        child: const Text('عرض كل أصناف القسم'),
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
                itemCount: products.length,
                itemBuilder: (context, index) => CatalogProductCard(
                  product: products[index],
                  onOpen: () =>
                      showProductDetailsModal(context, products[index]),
                ),
              ),
            ),
        ],
      ),
    );
  }
}
