import 'package:flutter/material.dart';

import '../../core/services/cashier_service.dart';
import '../cashier/cashier_home_screen.dart';
import 'merchant_account_screen.dart';

/// A store account in the app: a cashier gets the orders screen; the owner,
/// the manager and other staff keep the store dashboard on the website.
class MerchantHomeGate extends StatefulWidget {
  const MerchantHomeGate({super.key, this.loadProfile});

  /// Tests pass their own.
  final Future<CashierProfile> Function()? loadProfile;

  @override
  State<MerchantHomeGate> createState() => _MerchantHomeGateState();
}

class _MerchantHomeGateState extends State<MerchantHomeGate> {
  late final Future<CashierProfile> _profile =
      (widget.loadProfile ?? CashierService().profile)();

  @override
  Widget build(BuildContext context) {
    return FutureBuilder<CashierProfile>(
      future: _profile,
      builder: (context, snapshot) {
        if (snapshot.connectionState != ConnectionState.done) {
          return const Scaffold(
            backgroundColor: Colors.white,
            body: Center(child: CircularProgressIndicator()),
          );
        }
        final profile = snapshot.data;
        if (profile != null &&
            profile.isCashier &&
            profile.storeId.isNotEmpty) {
          return CashierHomeScreen(profile: profile);
        }
        return const MerchantAccountScreen();
      },
    );
  }
}
