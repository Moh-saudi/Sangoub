import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../core/services/app_update_checker.dart';
import '../../models/notification_destination.dart';
import '../../providers/catalog_provider.dart';
import '../../providers/auth_provider.dart';
import '../auth/login_screen.dart';
import 'offers_screen.dart';
import 'order_tracking_screen.dart';
import 'product_details_screen.dart';
import 'store_details_screen.dart';

Future<void> openCustomerNotificationTarget(
  BuildContext context, {
  String? screen,
  String? targetId,
  bool legacyOrder = false,
  bool waitForClose = true,
  String? expectedOwnerId,
}) async {
  final destination = NotificationDestination.resolve(
    screen,
    targetId,
    legacyOrder: legacyOrder,
  );
  Widget? page;
  final ownerBefore = context.read<AuthProvider>().authenticatedUserId;
  if (expectedOwnerId != null &&
      ownerBefore != null &&
      ownerBefore != expectedOwnerId) {
    return;
  }
  if (destination.kind == NotificationDestinationKind.order &&
      !context.read<AuthProvider>().isAuthenticated) {
    var signedIn = false;
    await Navigator.of(context).push<void>(
      MaterialPageRoute(
        builder: (loginContext) => LoginScreen(
          onAuthenticated: () async {
            signedIn = true;
            if (loginContext.mounted) Navigator.of(loginContext).pop();
          },
        ),
      ),
    );
    if (!context.mounted || !signedIn) return;
  }
  if (expectedOwnerId != null &&
      destination.kind == NotificationDestinationKind.order &&
      context.read<AuthProvider>().authenticatedUserId != expectedOwnerId) {
    return;
  }
  switch (destination.kind) {
    case NotificationDestinationKind.order:
      page = OrderTrackingScreen(orderId: destination.id!);
    case NotificationDestinationKind.offers:
      page = const OffersScreen();
    case NotificationDestinationKind.store:
      page = StoreDetailsScreen(storeId: destination.id!);
    case NotificationDestinationKind.product:
      final catalog = context.read<CatalogProvider>();
      if (catalog.isLoading) await catalog.refresh();
      await catalog.ensureProducts([destination.id!]);
      if (!context.mounted) return;
      final product = catalog.getProductById(destination.id!);
      if (product != null && product.isAvailable) {
        page = ProductDetailsScreen(product: product);
      } else {
        ScaffoldMessenger.maybeOf(context)?.showSnackBar(
          SnackBar(
            content: Text(
              catalog.errorMessage != null
                  ? 'تعذر تحميل الصنف. أعد المحاولة.'
                  : 'هذا الصنف غير متاح حاليًا.',
            ),
          ),
        );
      }
    case NotificationDestinationKind.appUpdate:
      if (!await AppUpdateChecker.openStore() && context.mounted) {
        ScaffoldMessenger.maybeOf(context)?.showSnackBar(
          const SnackBar(content: Text('حدّث سنجوب من متجر التطبيقات.')),
        );
      }
    // Couriers open their own work from the courier screens.
    case NotificationDestinationKind.courierTask:
    case NotificationDestinationKind.none:
      break;
  }
  if (page != null) {
    final navigation = Navigator.of(
      context,
    ).push<void>(MaterialPageRoute(builder: (_) => page!));
    if (waitForClose) await navigation;
  }
}
