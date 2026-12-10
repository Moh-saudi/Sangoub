import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';

import '../core/constants/colors.dart';
import '../screens/volt/volt_courier_screen.dart';

/// Home entry to "مندوب سنجوب" (Sangoub Volt courier trips).
class VoltEntryCard extends StatelessWidget {
  const VoltEntryCard({super.key});

  static void open(BuildContext context) => Navigator.of(
    context,
  ).push(MaterialPageRoute<void>(builder: (_) => const VoltCourierScreen()));

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 12, 16, 4),
      child: Material(
        color: AppColors.primaryContainer,
        borderRadius: BorderRadius.circular(18),
        child: InkWell(
          borderRadius: BorderRadius.circular(18),
          onTap: () => open(context),
          child: Padding(
            padding: const EdgeInsets.fromLTRB(14, 10, 8, 10),
            child: Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'مندوب سنجوب',
                        style: GoogleFonts.cairo(
                          fontSize: 16,
                          fontWeight: FontWeight.w800,
                          color: const Color(0xFF0F172A),
                          height: 1.3,
                        ),
                      ),
                      const SizedBox(height: 2),
                      Text(
                        'وصّل مفاتيح أو أوراق أو أي غرض داخل منطقتك، وأقرب مندوب يرسل لك السعر.',
                        style: GoogleFonts.cairo(
                          fontSize: 12,
                          color: const Color(0xFF64748B),
                          height: 1.55,
                        ),
                      ),
                      const SizedBox(height: 6),
                      Text(
                        'اطلب مشوار',
                        style: GoogleFonts.cairo(
                          fontSize: 13,
                          fontWeight: FontWeight.w800,
                          color: AppColors.primaryDark,
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(width: 8),
                Image.asset(
                  'assets/images/volt_scooter.webp',
                  width: 84,
                  height: 84,
                  fit: BoxFit.contain,
                  semanticLabel: 'سنجوب على دراجة التوصيل',
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
