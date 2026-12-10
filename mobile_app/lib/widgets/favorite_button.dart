import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../core/constants/colors.dart';
import '../providers/favorites_provider.dart';

class FavoriteButton extends StatelessWidget {
  const FavoriteButton({
    super.key,
    required this.productId,
    this.diameter = 26,
  });

  final String productId;
  final double diameter;

  @override
  Widget build(BuildContext context) => Consumer<FavoritesProvider>(
    builder: (context, favorites, _) {
      final saved = favorites.isFavorite(productId);
      return SizedBox.square(
        dimension: 48,
        child: Material(
          type: MaterialType.transparency,
          child: IconButton(
            tooltip: saved ? 'إزالة من المفضلة' : 'إضافة للمفضلة',
            isSelected: saved,
            padding: EdgeInsets.zero,
            onPressed: () => favorites.toggle(productId),
            icon: Container(
              width: diameter,
              height: diameter,
              decoration: BoxDecoration(
                color: Colors.white.withValues(alpha: .94),
                shape: BoxShape.circle,
              ),
              child: Icon(
                saved ? Icons.favorite_rounded : Icons.favorite_border_rounded,
                size: diameter * .53,
                color: saved ? AppColors.primary : AppColors.navy,
              ),
            ),
          ),
        ),
      );
    },
  );
}
