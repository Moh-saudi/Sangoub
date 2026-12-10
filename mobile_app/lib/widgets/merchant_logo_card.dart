import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';

import '../core/constants/colors.dart';
import '../core/theme/app_theme.dart';
import '../models/store_model.dart';
import 'app_image.dart';

class MerchantLogoCard extends StatelessWidget {
  const MerchantLogoCard({super.key, required this.store, required this.onTap});

  final StoreModel store;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => StorefrontLogoTile(
    name: store.name,
    semanticsLabel: '${store.name}، ${store.statusLabel}',
    image: store.effectiveLogo,
    size: AppTheme.storeLogoSize,
    fallbackIcon: Icons.storefront_outlined,
    onTap: onTap,
  );
}

class StorefrontLogoTile extends StatelessWidget {
  const StorefrontLogoTile({
    super.key,
    required this.name,
    required this.image,
    required this.size,
    required this.fallbackIcon,
    required this.onTap,
    this.semanticsLabel,
    this.selected,
  });

  final String name;
  final String image;
  final double size;
  final IconData fallbackIcon;
  final VoidCallback onTap;
  final String? semanticsLabel;
  final bool? selected;

  @override
  Widget build(BuildContext context) {
    final radius = BorderRadius.circular(AppTheme.storeLogoRadius);
    return Semantics(
      label: semanticsLabel ?? name,
      button: true,
      selected: selected,
      child: Material(
        color: selected == true
            ? AppColors.primaryContainer
            : Colors.transparent,
        borderRadius: radius,
        child: InkWell(
          onTap: onTap,
          borderRadius: radius,
          child: ExcludeSemantics(
            child: Column(
              children: [
                ClipRRect(
                  borderRadius: radius,
                  child: ColoredBox(
                    color: AppColors.surface,
                    child: AppImage(
                      urlOrPath: image,
                      width: size,
                      height: size,
                      fit: BoxFit.contain,
                      fallbackIcon: fallbackIcon,
                    ),
                  ),
                ),
                const SizedBox(height: AppTheme.storeLogoLabelGap),
                Text(
                  name,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  textAlign: TextAlign.center,
                  style: GoogleFonts.cairo(
                    color: AppColors.navy,
                    height: 1.3,
                    fontSize: AppTheme.catalogTitleSize,
                    fontWeight: FontWeight.w700,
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
