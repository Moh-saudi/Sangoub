import 'package:flutter/widgets.dart';
import 'package:latlong2/latlong.dart' show LatLng;
import 'package:provider/provider.dart';

import '../core/services/delivery_service_coverage.dart';
import '../models/store_model.dart';
import '../providers/cart_provider.dart';
import '../providers/catalog_provider.dart';
import 'checkout_totals.dart';

/// What a store card says about delivery.
///
/// With zone pricing and a known address it shows the exact fee checkout will
/// charge; with zone pricing and no address it asks for the area; otherwise it
/// shows the store's own fee. Null means there is nothing to show.
String? storeDeliveryLabel({
  required StoreModel store,
  DeliveryServiceCoverage? coverage,
  double? latitude,
  double? longitude,
}) {
  if (coverage != null && coverage.hasZonePricing) {
    if (latitude == null || longitude == null) return 'التوصيل حسب منطقتك';
    final pickup = store.latitude != null && store.longitude != null
        ? LatLng(store.latitude!, store.longitude!)
        : null;
    final quote = coverage.quote([pickup], LatLng(latitude, longitude));
    if (quote != null) return '${formatCheckoutMoney(quote.fee)} توصيل';
  }
  final fee = store.deliveryFee;
  if (fee == null) return null;
  return fee == 0 ? 'توصيل مجاني' : '${formatCheckoutMoney(fee)} توصيل';
}

/// [storeDeliveryLabel] for the customer's current address, rebuilt when the
/// address or the zone prices change.
String? watchStoreDeliveryLabel(BuildContext context, StoreModel store) {
  final coverage = context.select<CatalogProvider, DeliveryServiceCoverage?>(
    (catalog) => catalog.deliveryCoverage,
  );
  final latitude = context.select<CartProvider, double?>(
    (cart) => cart.selectedLatitude,
  );
  final longitude = context.select<CartProvider, double?>(
    (cart) => cart.selectedLongitude,
  );
  return storeDeliveryLabel(
    store: store,
    coverage: coverage,
    latitude: latitude,
    longitude: longitude,
  );
}
