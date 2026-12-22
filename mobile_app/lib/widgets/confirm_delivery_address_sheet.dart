import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';

import '../core/constants/colors.dart';

/// What the customer added to the location found automatically.
typedef ConfirmedDeliveryAddress = ({
  String title,
  String building,
  String landmark,
  String notes,
});

/// The answer of [showConfirmDeliveryAddressSheet]: the confirmed details,
/// or a request to move the point on the map instead.
typedef ConfirmDeliveryAddressResult = ({
  ConfirmedDeliveryAddress? address,
  bool changeOnMap,
});

/// Asks the customer, before their first order from a location found by GPS,
/// to confirm it, name it (home, work...) and add the details a courier needs.
Future<ConfirmDeliveryAddressResult?> showConfirmDeliveryAddressSheet(
  BuildContext context, {
  required String placeName,
  required String address,
}) => showModalBottomSheet<ConfirmDeliveryAddressResult>(
  context: context,
  isScrollControlled: true,
  useSafeArea: true,
  backgroundColor: Colors.white,
  shape: const RoundedRectangleBorder(
    borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
  ),
  builder: (_) => _ConfirmAddressSheet(placeName: placeName, address: address),
);

class _ConfirmAddressSheet extends StatefulWidget {
  const _ConfirmAddressSheet({required this.placeName, required this.address});

  final String placeName;
  final String address;

  @override
  State<_ConfirmAddressSheet> createState() => _ConfirmAddressSheetState();
}

class _ConfirmAddressSheetState extends State<_ConfirmAddressSheet> {
  static const _types = ['المنزل', 'العمل', 'أخرى'];
  String _type = _types.first;
  final _building = TextEditingController();
  final _landmark = TextEditingController();
  final _notes = TextEditingController();

  @override
  void dispose() {
    _building.dispose();
    _landmark.dispose();
    _notes.dispose();
    super.dispose();
  }

  TextStyle _text(double size, [FontWeight weight = FontWeight.w500]) =>
      GoogleFonts.cairo(
        fontSize: size,
        fontWeight: weight,
        color: AppColors.navy,
      );

  Widget _field(
    TextEditingController controller,
    String hint,
    IconData icon, {
    int maxLines = 1,
  }) => Padding(
    padding: const EdgeInsets.only(bottom: 8),
    child: TextField(
      controller: controller,
      maxLines: maxLines,
      textInputAction: maxLines == 1
          ? TextInputAction.next
          : TextInputAction.done,
      style: _text(13),
      decoration: InputDecoration(
        hintText: hint,
        hintStyle: GoogleFonts.cairo(fontSize: 12, color: AppColors.textMuted),
        prefixIcon: Icon(icon, size: 18, color: AppColors.textMuted),
        isDense: true,
        filled: true,
        fillColor: const Color(0xFFF9FAFB),
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: const BorderSide(color: Color(0xFFE5E7EB)),
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: const BorderSide(color: Color(0xFFE5E7EB)),
        ),
      ),
    ),
  );

  @override
  Widget build(BuildContext context) {
    return Directionality(
      textDirection: TextDirection.rtl,
      child: Padding(
        padding: EdgeInsets.fromLTRB(
          16,
          12,
          16,
          16 + MediaQuery.viewInsetsOf(context).bottom,
        ),
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Center(
                child: Container(
                  width: 36,
                  height: 4,
                  decoration: BoxDecoration(
                    color: const Color(0xFFE5E7EB),
                    borderRadius: BorderRadius.circular(2),
                  ),
                ),
              ),
              const SizedBox(height: 12),
              Text('أكّد عنوان التوصيل', style: _text(16, FontWeight.w800)),
              const SizedBox(height: 2),
              Text(
                'حدّدنا موقعك تلقائيًا. أكمل التفاصيل ليصل المندوب بسهولة.',
                style: GoogleFonts.cairo(
                  fontSize: 12,
                  color: AppColors.textMuted,
                ),
              ),
              const SizedBox(height: 12),
              Container(
                padding: const EdgeInsets.all(10),
                decoration: BoxDecoration(
                  color: const Color(0xFFFFF7F2),
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(color: const Color(0xFFFFD9C2)),
                ),
                child: Row(
                  children: [
                    const Icon(
                      Icons.location_on_rounded,
                      color: AppColors.primary,
                      size: 22,
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          if (widget.placeName.isNotEmpty)
                            Text(
                              widget.placeName,
                              style: _text(13, FontWeight.w800),
                            ),
                          Text(
                            widget.address,
                            style: GoogleFonts.cairo(
                              fontSize: 12,
                              color: AppColors.textSecondary,
                            ),
                          ),
                        ],
                      ),
                    ),
                    TextButton(
                      key: const ValueKey('confirm-address-change'),
                      onPressed: () => Navigator.of(
                        context,
                      ).pop((address: null, changeOnMap: true)),
                      child: const Text('تغيير'),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 12),
              Text('نوع العنوان', style: _text(13, FontWeight.w700)),
              const SizedBox(height: 6),
              Wrap(
                spacing: 8,
                children: [
                  for (final type in _types)
                    ChoiceChip(
                      label: Text(type),
                      selected: _type == type,
                      showCheckmark: false,
                      onSelected: (_) => setState(() => _type = type),
                      labelStyle: GoogleFonts.cairo(
                        fontSize: 12,
                        fontWeight: FontWeight.w700,
                        color: _type == type ? Colors.white : AppColors.navy,
                      ),
                      selectedColor: AppColors.primary,
                      backgroundColor: Colors.white,
                      side: BorderSide(
                        color: _type == type
                            ? AppColors.primary
                            : const Color(0xFFE5E7EB),
                      ),
                    ),
                ],
              ),
              const SizedBox(height: 12),
              _field(
                _building,
                'رقم المبنى / الدور / الشقة أو المكتب',
                Icons.apartment_rounded,
              ),
              _field(
                _landmark,
                'علامة مميزة قريبة (اختياري)',
                Icons.flag_outlined,
              ),
              _field(
                _notes,
                'ملاحظات للمندوب عند التوصيل (اختياري)',
                Icons.sticky_note_2_outlined,
                maxLines: 2,
              ),
              const SizedBox(height: 4),
              FilledButton(
                key: const ValueKey('confirm-address-save'),
                style: FilledButton.styleFrom(
                  backgroundColor: AppColors.primary,
                  minimumSize: const Size.fromHeight(48),
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(12),
                  ),
                ),
                onPressed: () => Navigator.of(context).pop((
                  address: (
                    title: _type,
                    building: _building.text.trim(),
                    landmark: _landmark.text.trim(),
                    notes: _notes.text.trim(),
                  ),
                  changeOnMap: false,
                )),
                child: const Text('تأكيد وحفظ العنوان'),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
