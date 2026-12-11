import 'package:flutter/widgets.dart';

import '../models/store_model.dart';
import 'checkout_totals.dart';

/// What a store card says about delivery: the store's own fee.
///
/// Zone prices are the courier's guide fare for the admin and the merchant,
/// never what the customer pays. Null means there is nothing to show.
String? storeDeliveryLabel({required StoreModel store}) {
  final fee = store.deliveryFee;
  if (fee == null) return null;
  return fee == 0 ? 'توصيل مجاني' : '${formatCheckoutMoney(fee)} توصيل';
}

/// [storeDeliveryLabel] for a store card.
String? watchStoreDeliveryLabel(BuildContext context, StoreModel store) =>
    storeDeliveryLabel(store: store);
