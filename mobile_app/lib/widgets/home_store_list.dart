import 'dart:ui' show PointerDeviceKind;

import 'package:flutter/material.dart';

import '../design/design.dart';
import '../models/store_model.dart';
import 'storefront_rail.dart';

/// The stores the admin chose for the home page, as wide cards that stand
/// apart from the row of all stores below them.
class HomeStoreList extends StatelessWidget {
  const HomeStoreList({
    super.key,
    required this.title,
    required this.stores,
    required this.onOpenStore,
  });

  final String title;
  final List<StoreModel> stores;
  final ValueChanged<String> onOpenStore;

  @override
  Widget build(BuildContext context) {
    final behavior = ScrollConfiguration.of(context);
    return Padding(
      padding: const EdgeInsets.only(bottom: Gap.l),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          StorefrontSectionHeader(title: title),
          const SizedBox(height: Gap.xs),
          DesignScope(
            type: AppType.shop,
            child: ScrollConfiguration(
              behavior: behavior.copyWith(
                dragDevices: {...behavior.dragDevices, PointerDeviceKind.mouse},
              ),
              child: SingleChildScrollView(
                scrollDirection: Axis.horizontal,
                padding: const EdgeInsets.symmetric(horizontal: Gap.l),
                child: Row(
                  spacing: Gap.s,
                  children: [
                    for (final store in stores)
                      _StoreCard(
                        store: store,
                        onTap: () => onOpenStore(store.id),
                      ),
                  ],
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _StoreCard extends StatelessWidget {
  const _StoreCard({required this.store, required this.onTap});

  final StoreModel store;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final time = store.deliveryTime.trim();
    final (detail, color) = store.isOpen
        ? (time.isEmpty ? store.statusLabel : time, Palette.body)
        : store.isBusy
        ? (store.statusLabel, Palette.warning)
        : (store.statusLabel, Palette.muted);
    return SizedBox(
      width: 212,
      child: AppCard(
        padding: EdgeInsets.zero,
        child: InkWell(
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.all(Gap.s),
            child: Row(
              children: [
                Opacity(
                  opacity: store.isClosed ? .5 : 1,
                  child: ExcludeSemantics(
                    child: StoreLogo(url: store.effectiveLogo, size: 52),
                  ),
                ),
                const SizedBox(width: Gap.m),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        store.name,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: context.type.title(),
                      ),
                      Text(
                        detail,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: context.type.note(color: color),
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
