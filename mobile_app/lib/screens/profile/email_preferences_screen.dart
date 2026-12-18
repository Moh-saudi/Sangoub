import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';

import '../../core/constants/colors.dart';
import '../../core/services/email_preferences_service.dart';
import '../../widgets/customer_page_frame.dart';

/// Lets the customer choose, once, which emails reach them: the invoice of
/// each delivered order and Sangoub offers.
class EmailPreferencesScreen extends StatefulWidget {
  const EmailPreferencesScreen({super.key, this.service});

  final EmailPreferencesService? service;

  @override
  State<EmailPreferencesScreen> createState() => _EmailPreferencesScreenState();
}

class _EmailPreferencesScreenState extends State<EmailPreferencesScreen> {
  late final EmailPreferencesService _service =
      widget.service ?? EmailPreferencesService();
  EmailPreferences? _prefs;
  String? _error;
  String _saving = '';

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _error = null);
    try {
      final prefs = await _service.load();
      if (mounted) setState(() => _prefs = prefs);
    } on EmailPreferencesException catch (error) {
      if (mounted) setState(() => _error = error.message);
    }
  }

  Future<void> _toggle(String key, bool value) async {
    if (_saving.isNotEmpty) return;
    setState(() {
      _saving = key;
      _error = null;
    });
    try {
      final prefs = key == 'invoices'
          ? await _service.save(invoices: value)
          : await _service.save(offers: value);
      if (mounted) setState(() => _prefs = prefs);
    } on EmailPreferencesException catch (error) {
      if (mounted) setState(() => _error = error.message);
    } finally {
      if (mounted) setState(() => _saving = '');
    }
  }

  Widget _switch({
    required String key,
    required String title,
    required String description,
    required bool value,
  }) => SwitchListTile(
    value: value,
    onChanged: _prefs == null || _saving.isNotEmpty
        ? null
        : (next) => _toggle(key, next),
    activeThumbColor: Colors.white,
    activeTrackColor: AppColors.primary,
    contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
    title: Text(
      title,
      style: GoogleFonts.cairo(
        fontSize: 14,
        fontWeight: FontWeight.w700,
        color: AppColors.accountInk,
      ),
    ),
    subtitle: Text(
      _saving == key ? 'جارٍ الحفظ...' : description,
      style: GoogleFonts.cairo(fontSize: 12, color: AppColors.accountMuted),
    ),
  );

  @override
  Widget build(BuildContext context) {
    final prefs = _prefs;
    return CustomerPageFrame(
      title: 'رسائل البريد الإلكتروني',
      child: ListView(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
        children: [
          Text(
            prefs == null
                ? 'اختر ما يصلك على بريدك.'
                : 'تصل الرسائل إلى ${prefs.email}',
            style: GoogleFonts.cairo(
              fontSize: 13,
              color: AppColors.accountMuted,
            ),
          ),
          const SizedBox(height: 10),
          Material(
            color: Colors.white,
            clipBehavior: Clip.antiAlias,
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(16),
              side: const BorderSide(color: AppColors.accountDivider),
            ),
            child: Column(
              children: [
                _switch(
                  key: 'invoices',
                  title: 'فاتورة كل طلب',
                  description: 'تصلك الفاتورة تلقائياً بعد توصيل الطلب.',
                  value: prefs?.invoices ?? false,
                ),
                const Divider(height: 1, color: AppColors.accountDivider),
                _switch(
                  key: 'offers',
                  title: 'العروض والأخبار',
                  description: 'خصومات سنجوب والمتاجر الجديدة.',
                  value: prefs?.offers ?? false,
                ),
              ],
            ),
          ),
          const SizedBox(height: 10),
          Text(
            'رسائل الأمان مثل تغيير كلمة المرور تصلك دائماً.',
            style: GoogleFonts.cairo(
              fontSize: 12,
              color: AppColors.accountMuted,
            ),
          ),
          if (prefs == null && _error == null)
            const Padding(
              padding: EdgeInsets.only(top: 24),
              child: Center(child: CircularProgressIndicator()),
            ),
          if (_error != null) ...[
            const SizedBox(height: 12),
            Text(
              _error!,
              semanticsLabel: _error,
              style: GoogleFonts.cairo(
                fontSize: 13,
                fontWeight: FontWeight.w700,
                color: const Color(0xFFB91C1C),
              ),
            ),
            if (prefs == null)
              Align(
                alignment: AlignmentDirectional.centerStart,
                child: TextButton(
                  onPressed: _load,
                  child: const Text('إعادة المحاولة'),
                ),
              ),
          ],
        ],
      ),
    );
  }
}
