import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
import '../core/constants/colors.dart';
import '../models/order_model.dart';
import '../models/order_tracking_state.dart';
import 'checkout_totals.dart';

class OrderInvoiceCard extends StatelessWidget {
  const OrderInvoiceCard({
    super.key,
    required this.order,
    this.showAddress = false,
  });

  final OrderModel order;
  final bool showAddress;

  Widget _itemRow(OrderItem item) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 6),
    child: Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Semantics(
          label: 'الكمية ${item.quantity}',
          excludeSemantics: true,
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
            decoration: BoxDecoration(
              color: AppColors.surfaceMuted,
              borderRadius: BorderRadius.circular(6),
            ),
            child: Text(
              '×${item.quantity}',
              textDirection: TextDirection.ltr,
              style: GoogleFonts.cairo(
                fontSize: 10,
                fontWeight: FontWeight.w800,
                color: AppColors.textSecondary,
              ),
            ),
          ),
        ),
        const SizedBox(width: 8),
        Expanded(
          flex: 5,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                item.name,
                style: GoogleFonts.cairo(
                  fontSize: 11,
                  fontWeight: FontWeight.w700,
                  color: AppColors.navy,
                ),
              ),
              if (item.selectedOptions.isNotEmpty)
                Text(
                  item.selectedOptions.entries
                      .map((e) => '${e.key}: ${e.value}')
                      .join('، '),
                  style: GoogleFonts.cairo(
                    fontSize: 10,
                    color: AppColors.textSecondary,
                  ),
                ),
              if (item.notes?.trim().isNotEmpty ?? false)
                Text(
                  item.notes!,
                  style: GoogleFonts.cairo(
                    fontSize: 10,
                    color: AppColors.textSecondary,
                  ),
                ),
            ],
          ),
        ),
        const SizedBox(width: 8),
        Expanded(
          flex: 2,
          child: Text(
            formatCheckoutMoney((item.price + item.extraPrice) * item.quantity),
            textAlign: TextAlign.end,
            style: GoogleFonts.cairo(
              fontSize: 11,
              fontWeight: FontWeight.w700,
              color: AppColors.navy,
            ),
          ),
        ),
      ],
    ),
  );

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.all(12),
    decoration: BoxDecoration(
      color: AppColors.surface,
      border: Border.all(color: AppColors.border),
      borderRadius: BorderRadius.circular(16),
    ),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Wrap(
          spacing: 8,
          crossAxisAlignment: WrapCrossAlignment.center,
          children: [
            Text(
              'تفاصيل الأصناف',
              style: GoogleFonts.cairo(
                fontSize: 12,
                fontWeight: FontWeight.w800,
                color: AppColors.navy,
              ),
            ),
            Semantics(
              label: 'عدد الأصناف ${order.items.length}',
              excludeSemantics: true,
              child: Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 1),
                decoration: BoxDecoration(
                  color: AppColors.surfaceMuted,
                  borderRadius: BorderRadius.circular(6),
                ),
                child: Text(
                  '${order.items.length}',
                  style: GoogleFonts.cairo(
                    fontSize: 10,
                    fontWeight: FontWeight.w800,
                    color: AppColors.textSecondary,
                  ),
                ),
              ),
            ),
          ],
        ),
        if (order.restaurantName.isNotEmpty)
          Padding(
            padding: const EdgeInsets.only(top: 4),
            child: Text(
              order.restaurantName,
              style: GoogleFonts.cairo(
                fontSize: 11,
                color: AppColors.textSecondary,
              ),
            ),
          ),
        if (order.items.isNotEmpty) ...[
          const Divider(height: 12, color: AppColors.border),
          for (final (index, item) in order.items.indexed) ...[
            if (index > 0)
              const Divider(height: 1, color: AppColors.borderLight),
            _itemRow(item),
          ],
        ],
        const Divider(height: 14, color: AppColors.border),
        CheckoutTotals(pricing: order.pricing),
        if (showAddress && order.deliveryAddress.isNotEmpty) ...[
          const Divider(height: 16, color: AppColors.border),
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Icon(
                Icons.location_on_outlined,
                size: 14,
                color: AppColors.textMuted,
              ),
              const SizedBox(width: 6),
              Expanded(
                child: Text(
                  'عنوان التوصيل: ${order.deliveryAddress}',
                  style: GoogleFonts.cairo(
                    fontSize: 11,
                    color: AppColors.textSecondary,
                  ),
                ),
              ),
            ],
          ),
        ],
      ],
    ),
  );
}
