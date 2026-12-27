import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';

import '../core/constants/colors.dart';
import '../core/theme/app_theme.dart';
import '../models/catalog_category_tree.dart';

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

/// Rows of category chips: main categories, then the subcategories of the
/// selected one, and so on down the selected path.
class CatalogCategoryRows extends StatelessWidget {
  const CatalogCategoryRows({
    super.key,
    required this.tree,
    required this.path,
    required this.onSelect,
  });

  final CatalogCategoryTree tree;
  final List<String> path;
  final ValueChanged<List<String>> onSelect;

  @override
  Widget build(BuildContext context) {
    final height =
        (MediaQuery.textScalerOf(context).scale(AppTheme.filterLabelSize) *
                    1.4 +
                29)
            .clamp(44.0, double.infinity);
    final rows = <Widget>[];
    for (var level = 0; level <= path.length; level++) {
      final prefix = path.take(level).toList();
      final children = tree.childrenOf(prefix);
      if (children.isEmpty) break;
      rows.add(
        SizedBox(
          height: height,
          child: ListView(
            scrollDirection: Axis.horizontal,
            children: [
              _CategoryChip(
                label: 'الكل (${tree.countOf(prefix)})',
                selected: path.length == level,
                onTap: () => onSelect(prefix),
              ),
              for (final category in children)
                _CategoryChip(
                  label: level == 0
                      ? category.name
                      : '${category.name} (${category.count})',
                  selected: path.length > level && path[level] == category.name,
                  onTap: () => onSelect([...prefix, category.name]),
                ),
            ],
          ),
        ),
      );
    }
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: rows);
  }
}
