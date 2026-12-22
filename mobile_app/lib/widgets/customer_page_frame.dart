import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:provider/provider.dart';
import '../core/constants/colors.dart';
import '../providers/auth_provider.dart';
import '../providers/cart_provider.dart';
import '../providers/customer_shell_controller.dart';
import 'storefront_app_bar.dart';

class CustomerBrandMark extends StatelessWidget {
  const CustomerBrandMark({super.key});
  @override
  Widget build(BuildContext context) => Row(
    mainAxisSize: MainAxisSize.min,
    children: [
      ClipRRect(
        borderRadius: BorderRadius.circular(10),
        child: Image.asset(
          'assets/images/app_icon.png',
          width: 32,
          height: 32,
          cacheWidth: 128,
          fit: BoxFit.contain,
          excludeFromSemantics: true,
        ),
      ),
      const SizedBox(width: 3),
      Flexible(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              'سنجوب',
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: GoogleFonts.cairo(
                fontSize: 12,
                height: 1.12,
                fontWeight: FontWeight.w900,
                color: AppColors.primary,
              ),
            ),
            ExcludeSemantics(
              child: Text(
                'SANGOUB',
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: GoogleFonts.cairo(
                  fontSize: 7,
                  height: 1.15,
                  fontWeight: FontWeight.w900,
                  color: AppColors.textSecondary,
                ),
              ),
            ),
          ],
        ),
      ),
    ],
  );
}

class CustomerPageFrame extends StatelessWidget {
  const CustomerPageFrame({
    super.key,
    required this.title,
    required this.child,
    this.action,
    this.onBack,
    this.backLabel = 'رجوع',
    this.backIconSize,
    this.bottomNavigationBar,
    this.maxWidth = 576,
  });

  final String title;
  final Widget child;
  final Widget? action;
  final VoidCallback? onBack;
  final String backLabel;
  final double? backIconSize;
  final Widget? bottomNavigationBar;
  final double maxWidth;

  @override
  Widget build(BuildContext context) {
    final shell = context.read<CustomerShellController>();
    final cartAddress = context.select<CartProvider, String>(
      (cart) => cart.deliveryHeaderLabel,
    );
    final savedAddress = context.select<AuthProvider, String>(
      (auth) => auth.currentUser?.ministry ?? '',
    );
    final address = cartAddress.isNotEmpty
        ? cartAddress
        : savedAddress.isNotEmpty
        ? savedAddress
        : 'حدد موقع التوصيل';
    final sectionHeight =
        (MediaQuery.textScalerOf(context).scale(15) * 2.5 + 10).clamp(
          46.0,
          double.infinity,
        );
    return PopScope(
      canPop: onBack == null,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) onBack?.call();
      },
      child: Scaffold(
        backgroundColor: AppColors.accountBackground,
        appBar: StorefrontAppBar(
          brand: const CustomerBrandMark(),
          deliveryLabel: address,
          onDeliveryTap: shell.openDelivery,
          section: PreferredSize(
            preferredSize: Size.fromHeight(sectionHeight),
            child: Container(
              height: sectionHeight,
              decoration: const BoxDecoration(
                border: Border(
                  top: BorderSide(color: AppColors.accountDivider),
                ),
              ),
              padding: const EdgeInsetsDirectional.only(start: 4, end: 12),
              child: Row(
                children: [
                  IconButton(
                    tooltip: backLabel,
                    iconSize: backIconSize,
                    onPressed: onBack ?? () => Navigator.of(context).maybePop(),
                    icon: const BackButtonIcon(),
                  ),
                  Expanded(
                    child: Text(
                      title,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: GoogleFonts.cairo(
                        fontSize: 15,
                        height: 1.25,
                        fontWeight: FontWeight.w800,
                        color: AppColors.accountInk,
                      ),
                    ),
                  ),
                  if (action != null) ...[const SizedBox(width: 8), action!],
                ],
              ),
            ),
          ),
        ),
        bottomNavigationBar: bottomNavigationBar,
        body: SafeArea(
          top: false,
          bottom: bottomNavigationBar == null,
          child: Align(
            alignment: Alignment.topCenter,
            child: ConstrainedBox(
              constraints: BoxConstraints(maxWidth: maxWidth),
              child: child,
            ),
          ),
        ),
      ),
    );
  }
}
