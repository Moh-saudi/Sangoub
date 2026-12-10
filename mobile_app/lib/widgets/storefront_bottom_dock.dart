import 'dart:ui';
import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
import '../core/constants/colors.dart';
import 'storefront_icon.dart';

class StorefrontBottomDock extends StatelessWidget {
  const StorefrontBottomDock({
    super.key,
    required this.currentIndex,
    required this.onSelect,
    this.enableBackdropBlur = true,
  });
  final int currentIndex;
  final ValueChanged<int> onSelect;
  final bool enableBackdropBlur;
  static const noSelection = -1;
  static const labels = ['الرئيسية', 'المتاجر', 'طلباتي', 'حسابي'];
  static const icons = ['house', 'store', 'clock', 'user'];

  @override
  Widget build(BuildContext context) => SafeArea(
    top: false,
    minimum: const EdgeInsets.fromLTRB(12, 0, 12, 12),
    child: Align(
      alignment: Alignment.bottomCenter,
      heightFactor: 1,
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 512),
        child: DecoratedBox(
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(24),
            boxShadow: [
              BoxShadow(
                color: Colors.black.withValues(alpha: .14),
                blurRadius: 32,
                offset: const Offset(0, 8),
              ),
            ],
          ),
          child: ClipRRect(
            borderRadius: BorderRadius.circular(24),
            child: BackdropFilter(
              enabled: enableBackdropBlur,
              filter: ImageFilter.blur(sigmaX: 20, sigmaY: 20),
              child: Material(
                key: const ValueKey('storefront-bottom-dock'),
                color: Colors.white.withValues(alpha: .95),
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(24),
                  side: BorderSide(
                    color: AppColors.border.withValues(alpha: .9),
                  ),
                ),
                child: Padding(
                  padding: const EdgeInsets.all(6),
                  child: Row(
                    children: List.generate(labels.length, (index) {
                      final selected = currentIndex == index;
                      final color = selected
                          ? const Color(0xFFFF5900)
                          : const Color(0xFF6B7280);
                      return Expanded(
                        child: Semantics(
                          button: true,
                          selected: selected,
                          label: labels[index],
                          onTap: () => onSelect(index),
                          child: ExcludeSemantics(
                            child: InkWell(
                              key: ValueKey('storefront-tab-$index'),
                              onTap: () => onSelect(index),
                              borderRadius: BorderRadius.circular(16),
                              child: ConstrainedBox(
                                constraints: const BoxConstraints(
                                  minHeight: 48,
                                ),
                                child: Padding(
                                  padding: const EdgeInsets.symmetric(
                                    vertical: 4,
                                  ),
                                  child: Column(
                                    mainAxisSize: MainAxisSize.min,
                                    children: [
                                      StorefrontIcon(
                                        icons[index],
                                        size: 19,
                                        color: color,
                                        strokeWidth: selected ? 2.5 : 1.8,
                                      ),
                                      const SizedBox(height: 2),
                                      Text(
                                        labels[index],
                                        maxLines: 1,
                                        style: GoogleFonts.cairo(
                                          fontSize: 10,
                                          height: 1.5,
                                          color: color,
                                          fontWeight: selected
                                              ? FontWeight.w900
                                              : FontWeight.w700,
                                        ),
                                      ),
                                    ],
                                  ),
                                ),
                              ),
                            ),
                          ),
                        ),
                      );
                    }),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    ),
  );
}
