import 'package:flutter/material.dart';

import '../core/constants/colors.dart';
import '../core/theme/app_theme.dart';

enum CustomerSkeletonLayout {
  home,
  products,
  stores,
  storeDetails,
  orders,
  notifications,
  tracking,
  checkout,
  account,
  profile,
  addresses,
  addressResults,
  cards,
  coupons,
  legal,
}

class SkeletonShape extends StatelessWidget {
  const SkeletonShape({super.key, this.width, this.height, this.radius = 7});

  final double? width;
  final double? height;
  final double radius;

  @override
  Widget build(BuildContext context) => Container(
    width: width,
    height: height,
    decoration: BoxDecoration(
      color: AppColors.border,
      borderRadius: BorderRadius.circular(radius),
    ),
  );
}

/// Static placeholders keep the first load light and match the content's layout.
class CustomerSkeleton extends StatelessWidget {
  const CustomerSkeleton({
    super.key,
    required this.layout,
    required this.label,
    this.inline = false,
  });

  final CustomerSkeletonLayout layout;
  final String label;
  final bool inline;

  @override
  Widget build(BuildContext context) {
    final Widget content = switch (layout) {
      CustomerSkeletonLayout.home => const _Home(),
      CustomerSkeletonLayout.products => const _Products(),
      CustomerSkeletonLayout.stores => const _StoreList(),
      CustomerSkeletonLayout.storeDetails => const _Stacked([
        AspectRatio(aspectRatio: 2.15, child: SkeletonShape(radius: 16)),
        _Panel(child: _Tile(icon: 42)),
        SkeletonShape(height: 38, radius: 11),
        _Products(),
      ]),
      CustomerSkeletonLayout.orders => const _Stacked([
        _OrderCard(),
        _OrderCard(),
        _OrderCard(),
      ]),
      CustomerSkeletonLayout.notifications => const _Stacked([
        _Line(.28),
        _Panel(
          child: _Stacked([
            _Tile(icon: 38),
            _Tile(icon: 38),
            _Tile(icon: 38),
            _Tile(icon: 38),
          ]),
        ),
      ]),
      CustomerSkeletonLayout.tracking => const _Stacked([
        _Panel(
          child: _Stacked([
            _Line(.42),
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                SkeletonShape(width: 34, height: 34, radius: 17),
                SkeletonShape(width: 34, height: 34, radius: 17),
                SkeletonShape(width: 34, height: 34, radius: 17),
                SkeletonShape(width: 34, height: 34, radius: 17),
              ],
            ),
            SkeletonShape(height: 44, radius: 10),
          ]),
        ),
        _Panel(child: _Lines()),
        _OrderCard(),
      ]),
      CustomerSkeletonLayout.checkout => const _Stacked([
        _Panel(child: _Tile(icon: 34)),
        _Panel(child: _Tile(icon: 26)),
        _Panel(
          child: _Stacked([
            _Line(.28),
            SkeletonShape(height: 40),
            SkeletonShape(height: 40),
          ]),
        ),
        _Panel(child: _Lines()),
      ]),
      CustomerSkeletonLayout.account => const _Stacked([
        _Tile(icon: 45),
        _Panel(
          child: _Stacked([
            _Tile(icon: 22),
            _Tile(icon: 22),
            _Tile(icon: 22),
            _Tile(icon: 22),
          ]),
        ),
      ]),
      CustomerSkeletonLayout.profile => const _Stacked([
        Center(child: SkeletonShape(width: 76, height: 76, radius: 38)),
        _Panel(child: _Lines()),
        _Panel(child: _Lines()),
        _Panel(child: _Lines()),
      ]),
      CustomerSkeletonLayout.addresses => const _Stacked([
        _Panel(child: _Tile(icon: 36)),
        SkeletonShape(height: 44, radius: 12),
      ]),
      CustomerSkeletonLayout.addressResults => const _Stacked([
        _Tile(icon: 20),
        _Tile(icon: 20),
      ]),
      CustomerSkeletonLayout.cards => const _Stacked([
        _Panel(child: _Tile(icon: 40)),
        _Panel(child: _Tile(icon: 40)),
      ]),
      CustomerSkeletonLayout.coupons => const _Stacked([
        _Panel(child: _Tile(icon: 32)),
        _Panel(child: _Tile(icon: 32)),
      ]),
      CustomerSkeletonLayout.legal => const _Stacked([
        _Line(.42, height: 14),
        _Lines(),
        _Lines(),
        _Lines(),
      ]),
    };
    return Semantics(
      container: true,
      liveRegion: true,
      label: label,
      child: inline
          ? content
          : SingleChildScrollView(
              physics: const AlwaysScrollableScrollPhysics(),
              padding: const EdgeInsets.fromLTRB(12, 12, 12, 20),
              child: content,
            ),
    );
  }
}

class _Stacked extends StatelessWidget {
  const _Stacked(this.children, {this.gap = 12});
  final List<Widget> children;
  final double gap;

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.stretch,
    mainAxisSize: MainAxisSize.min,
    spacing: gap,
    children: children,
  );
}

class _Line extends StatelessWidget {
  const _Line(this.fraction, {this.height = 9});
  final double fraction;
  final double height;

  @override
  Widget build(BuildContext context) => FractionallySizedBox(
    widthFactor: fraction,
    alignment: AlignmentDirectional.centerStart,
    child: SkeletonShape(height: height),
  );
}

class _Lines extends StatelessWidget {
  const _Lines();

  @override
  Widget build(BuildContext context) =>
      const _Stacked([_Line(.96), _Line(.76), _Line(.47)], gap: 8);
}

class _Panel extends StatelessWidget {
  const _Panel({required this.child});
  final Widget child;

  @override
  Widget build(BuildContext context) => DecoratedBox(
    decoration: BoxDecoration(
      color: AppColors.surface,
      border: Border.all(color: AppColors.borderLight),
      borderRadius: BorderRadius.circular(14),
    ),
    child: Padding(padding: const EdgeInsets.all(12), child: child),
  );
}

class _Tile extends StatelessWidget {
  const _Tile({required this.icon});
  final double icon;

  @override
  Widget build(BuildContext context) => Row(
    spacing: 10,
    children: [
      SkeletonShape(width: icon, height: icon, radius: 10),
      const Expanded(
        child: _Stacked([_Line(.7, height: 11), _Line(.49)], gap: 8),
      ),
    ],
  );
}

class _Products extends StatelessWidget {
  const _Products();

  @override
  Widget build(BuildContext context) {
    const product = Expanded(
      child: _Panel(
        child: _Stacked([
          AspectRatio(aspectRatio: 1.25, child: SkeletonShape(radius: 10)),
          _Line(.82, height: 10),
          Divider(height: 1, color: AppColors.borderLight),
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              SkeletonShape(width: 35, height: 11),
              SkeletonShape(width: 23, height: 23),
            ],
          ),
        ], gap: 7),
      ),
    );
    const row = Row(spacing: 10, children: [product, product]);
    return const _Stacked([row, row], gap: 10);
  }
}

class _StoreList extends StatelessWidget {
  const _StoreList();

  @override
  Widget build(BuildContext context) => const _Stacked([
    _Panel(child: _Tile(icon: 48)),
    _Panel(child: _Tile(icon: 48)),
    _Panel(child: _Tile(icon: 48)),
    _Panel(child: _Tile(icon: 48)),
  ]);
}

class _OrderCard extends StatelessWidget {
  const _OrderCard();

  @override
  Widget build(BuildContext context) => const _Panel(
    child: _Stacked([
      _Tile(icon: 33),
      Divider(height: 1, color: AppColors.borderLight),
      _Line(.76),
      _Line(.31, height: 13),
    ]),
  );
}

class _Home extends StatelessWidget {
  const _Home();

  @override
  Widget build(BuildContext context) {
    const category = Column(
      spacing: AppTheme.storeLogoLabelGap,
      children: [
        SkeletonShape(
          height: AppTheme.categoryLogoSize,
          width: AppTheme.categoryLogoSize,
          radius: AppTheme.storeLogoRadius,
        ),
        SkeletonShape(height: 7, width: 42),
      ],
    );
    const categories = Row(
      mainAxisAlignment: MainAxisAlignment.spaceAround,
      children: [category, category, category, category],
    );
    return const _Stacked([
      AspectRatio(aspectRatio: 3.2, child: SkeletonShape(radius: 14)),
      _HomeStores(),
      _Line(.20, height: 13),
      categories,
      categories,
      SkeletonShape(height: 44, radius: 13),
      _Products(),
    ]);
  }
}

class _HomeStores extends StatelessWidget {
  const _HomeStores();

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(horizontal: 4),
    child: Column(
      children: [
        const SizedBox(
          height: 48,
          child: Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              SkeletonShape(width: 58, height: 13),
              SkeletonShape(width: 44, height: 10),
            ],
          ),
        ),
        SizedBox(
          height: AppTheme.logoTileHeight(MediaQuery.textScalerOf(context)),
          child: LayoutBuilder(
            builder: (context, bounds) {
              final count =
                  ((bounds.maxWidth + AppTheme.storeTileSpacing) /
                          (AppTheme.storeTileWidth + AppTheme.storeTileSpacing))
                      .floor();
              return Row(
                spacing: AppTheme.storeTileSpacing,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: List.generate(
                  count,
                  (_) => const SizedBox(
                    width: AppTheme.storeTileWidth,
                    child: Column(
                      spacing: AppTheme.storeLogoLabelGap,
                      children: [
                        SkeletonShape(
                          width: AppTheme.storeLogoSize,
                          height: AppTheme.storeLogoSize,
                          radius: AppTheme.storeLogoRadius,
                        ),
                        SkeletonShape(width: 54, height: 9),
                      ],
                    ),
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
