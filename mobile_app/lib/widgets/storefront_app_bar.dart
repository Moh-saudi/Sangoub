import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
import '../core/constants/colors.dart';
import 'compact_search_field.dart';

class StorefrontAppBar extends StatelessWidget implements PreferredSizeWidget {
  const StorefrontAppBar({
    super.key,
    required this.brand,
    required this.deliveryLabel,
    required this.onDeliveryTap,
    this.onBrandTap,
    this.showSearch = false,
    this.searchOpen = false,
    this.onSearchToggle,
    this.searchController,
    this.searchFocus,
    this.onSearchChanged,
    this.searchFieldHeight = 44,
    this.section,
  }) : assert(!showSearch || onSearchToggle != null),
       assert(
         !showSearch ||
             !searchOpen ||
             (searchController != null && onSearchChanged != null),
       );

  final Widget brand;
  final String deliveryLabel;
  final VoidCallback? onBrandTap;
  final VoidCallback onDeliveryTap;
  final bool showSearch;
  final bool searchOpen;
  final VoidCallback? onSearchToggle;
  final TextEditingController? searchController;
  final FocusNode? searchFocus;
  final ValueChanged<String>? onSearchChanged;
  final double searchFieldHeight;
  final PreferredSizeWidget? section;

  bool get _expanded => showSearch && searchOpen;

  @override
  Size get preferredSize => Size.fromHeight(
    kToolbarHeight +
        (_expanded
            ? searchFieldHeight + 8
            : section?.preferredSize.height ?? 0),
  );

  @override
  Widget build(BuildContext context) => AppBar(
    backgroundColor: Colors.white,
    elevation: 0,
    scrolledUnderElevation: 0,
    centerTitle: true,
    titleSpacing: 4,
    leadingWidth: 88,
    leading: Padding(
      padding: const EdgeInsetsDirectional.only(start: 12),
      child: InkWell(
        onTap: onBrandTap,
        borderRadius: BorderRadius.circular(12),
        child: brand,
      ),
    ),
    title: InkWell(
      onTap: onDeliveryTap,
      borderRadius: BorderRadius.circular(20),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
        constraints: const BoxConstraints(maxWidth: 215),
        decoration: BoxDecoration(
          color: const Color(0xFFF1F5F9),
          borderRadius: BorderRadius.circular(20),
          border: Border.all(color: const Color(0xFFE2E8F0), width: .8),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            const CircleAvatar(
              radius: 10,
              backgroundColor: AppColors.primaryContainer,
              child: Icon(
                Icons.near_me_rounded,
                color: AppColors.primary,
                size: 12,
              ),
            ),
            const SizedBox(width: 6),
            Flexible(
              child: Text(
                deliveryLabel,
                overflow: TextOverflow.ellipsis,
                maxLines: 1,
                style: GoogleFonts.cairo(
                  fontSize: 11.5,
                  fontWeight: FontWeight.bold,
                  color: AppColors.navy,
                ),
              ),
            ),
            const SizedBox(width: 3),
            const Icon(
              Icons.keyboard_arrow_down_rounded,
              color: AppColors.primary,
              size: 16,
            ),
          ],
        ),
      ),
    ),
    actions: [
      if (showSearch)
        IconButton(
          tooltip: _expanded ? 'إغلاق البحث' : 'بحث في المنتجات',
          onPressed: onSearchToggle,
          icon: Icon(
            _expanded ? Icons.close_rounded : Icons.search_rounded,
            size: 21,
            color: AppColors.navy,
          ),
        ),
    ],
    bottom: _expanded
        ? PreferredSize(
            preferredSize: Size.fromHeight(searchFieldHeight + 8),
            child: Padding(
              padding: const EdgeInsets.fromLTRB(12, 0, 12, 8),
              child: CompactSearchField(
                controller: searchController!,
                focusNode: searchFocus,
                hintText: 'ابحث عن منتج، قسم أو متجر…',
                onChanged: onSearchChanged!,
                backgroundColor: const Color(0xFFF8FAFC),
              ),
            ),
          )
        : section,
  );
}
