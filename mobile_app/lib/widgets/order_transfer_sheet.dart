import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:image_picker/image_picker.dart';
import 'package:url_launcher/url_launcher.dart';

import '../core/constants/colors.dart';
import '../core/services/api_service.dart';
import '../core/services/transfer_receipt_image.dart';
import 'checkout_totals.dart';
import 'customer_skeleton.dart';

class OrderTransferSheet extends StatefulWidget {
  const OrderTransferSheet({
    super.key,
    required this.method,
    required this.amount,
    required this.load,
    required this.submit,
  });

  final String method;
  final double amount;
  final Future<({Uri? link, String? instapayHandle, String? walletNumber})>
  Function() load;
  final Future<void> Function(Uint8List bytes, String type) submit;

  @override
  State<OrderTransferSheet> createState() => _OrderTransferSheetState();
}

class _OrderTransferSheetState extends State<OrderTransferSheet> {
  late var _details = widget.load();
  Uint8List? _receipt;
  String? _error;
  bool _busy = false;
  bool _copiedWallet = false;
  bool _copiedHandle = false;

  Future<void> _pickReceipt() async {
    if (_busy) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final file = await ImagePicker().pickImage(
        source: ImageSource.gallery,
        maxWidth: 2000,
        maxHeight: 2000,
        requestFullMetadata: false,
      );
      if (file == null || !mounted) return;
      if (await file.length() > 20 * 1024 * 1024) {
        throw const FormatException('اختر صورة بحجم 20 ميغابايت أو أقل.');
      }
      final bytes = await compute(
        compressTransferReceipt,
        await file.readAsBytes(),
      );
      if (mounted) {
        setState(() {
          _receipt = bytes;
        });
      }
    } catch (error) {
      if (mounted) {
        setState(() {
          _error = error is FormatException
              ? error.message.toString()
              : 'تعذر فتح الصورة. حاول مجددًا.';
        });
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _sendReceipt() async {
    final receipt = _receipt;
    if (_busy || receipt == null) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await widget.submit(receipt, 'jpeg');
      if (mounted) Navigator.pop(context, true);
    } catch (error) {
      if (mounted) {
        setState(() {
          _error = error is ApiRequestException
              ? error.message
              : 'تعذر رفع الإيصال. حاول مجددًا.';
        });
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _openLink(Uri link) async {
    setState(() => _error = null);
    try {
      if (await launchUrl(link, mode: LaunchMode.externalApplication)) return;
    } on Exception {
      // Keep the sheet available so the customer can retry.
    }
    if (mounted) setState(() => _error = 'تعذر فتح رابط إنستاباي.');
  }

  Future<void> _copyText(String value, {required bool isHandle}) async {
    try {
      await Clipboard.setData(ClipboardData(text: value));
      if (mounted) {
        setState(() {
          if (isHandle) {
            _copiedHandle = true;
          } else {
            _copiedWallet = true;
          }
          _error = null;
        });
      }
    } on Exception {
      if (mounted) {
        setState(
          () => _error = isHandle
              ? 'تعذر نسخ عنوان إنستاباي.'
              : 'تعذر نسخ رقم المحفظة.',
        );
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final instapay = widget.method == 'instapay';
    final text = Theme.of(context).textTheme;
    final primaryButton = FilledButton.styleFrom(
      backgroundColor: AppColors.navy,
      foregroundColor: Colors.white,
      minimumSize: const Size(0, 48),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
    );
    return SafeArea(
      child: SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(18, 0, 18, 18),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          mainAxisSize: MainAxisSize.min,
          spacing: 12,
          children: [
            Row(
              children: [
                SizedBox(
                  width: 36,
                  height: 36,
                  child: Image.asset(
                    instapay
                        ? 'assets/icons/payment/instapay.png'
                        : 'assets/icons/payment/vodafone cach.png',
                    excludeFromSemantics: true,
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: Text(
                    instapay ? 'الدفع عبر إنستاباي' : 'الدفع بالمحفظة',
                    style: text.titleMedium?.copyWith(
                      color: AppColors.navy,
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                ),
                IconButton(
                  tooltip: 'إغلاق',
                  onPressed: _busy ? null : () => Navigator.pop(context),
                  icon: const Icon(Icons.close_rounded, color: AppColors.navy),
                ),
              ],
            ),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
              decoration: BoxDecoration(
                color: AppColors.surfaceMuted,
                borderRadius: BorderRadius.circular(12),
              ),
              child: Row(
                children: [
                  Expanded(
                    child: Text('المبلغ المطلوب', style: text.bodyMedium),
                  ),
                  const SizedBox(width: 8),
                  Text(
                    formatCheckoutMoney(widget.amount),
                    style: text.titleMedium?.copyWith(
                      color: AppColors.navy,
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                ],
              ),
            ),
            FutureBuilder(
              future: _details,
              builder: (context, snapshot) {
                if (snapshot.connectionState != ConnectionState.done) {
                  return const CustomerSkeleton(
                    layout: CustomerSkeletonLayout.cards,
                    label: 'جارٍ تحميل بيانات التحويل…',
                    inline: true,
                  );
                }
                final data = snapshot.data;
                if (data == null) {
                  return Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Semantics(
                        liveRegion: true,
                        child: const Text('تعذر جلب بيانات الدفع.'),
                      ),
                      Align(
                        alignment: AlignmentDirectional.centerStart,
                        child: OutlinedButton.icon(
                          onPressed: () {
                            final details = widget.load();
                            setState(() {
                              _details = details;
                            });
                          },
                          icon: const Icon(Icons.refresh_rounded, size: 18),
                          label: const Text('إعادة المحاولة'),
                        ),
                      ),
                    ],
                  );
                }
                final link = data.link;
                final handle = data.instapayHandle;
                final wallet = data.walletNumber;
                return Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  spacing: 8,
                  children: [
                    if (instapay && handle != null && _receipt == null)
                      Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 12,
                          vertical: 10,
                        ),
                        decoration: BoxDecoration(
                          color: AppColors.primaryContainer,
                          border: Border.all(
                            color: AppColors.primary.withValues(alpha: .35),
                          ),
                          borderRadius: BorderRadius.circular(12),
                        ),
                        child: Row(
                          children: [
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    'عنوان / رقم إنستاباي',
                                    style: text.labelMedium?.copyWith(
                                      color: AppColors.textSecondary,
                                    ),
                                  ),
                                  const SizedBox(height: 2),
                                  Directionality(
                                    textDirection: TextDirection.ltr,
                                    child: SelectableText(
                                      handle,
                                      style: text.titleSmall?.copyWith(
                                        color: AppColors.navy,
                                        fontWeight: FontWeight.w800,
                                      ),
                                    ),
                                  ),
                                ],
                              ),
                            ),
                            OutlinedButton.icon(
                              onPressed: _busy
                                  ? null
                                  : () => _copyText(handle, isHandle: true),
                              icon: Icon(
                                _copiedHandle
                                    ? Icons.check_rounded
                                    : Icons.copy_outlined,
                                size: 15,
                              ),
                              label: Text(_copiedHandle ? 'تم النسخ' : 'نسخ'),
                            ),
                          ],
                        ),
                      ),
                    if (instapay && link != null && _receipt == null)
                      FilledButton.icon(
                        style: primaryButton,
                        onPressed: _busy ? null : () => _openLink(link),
                        icon: const Icon(Icons.open_in_new_rounded, size: 16),
                        label: const Text('فتح رابط إنستاباي'),
                      )
                    else if (!instapay && wallet != null && _receipt == null)
                      FilledButton.icon(
                        style: primaryButton,
                        onPressed: _busy
                            ? null
                            : () => _copyText(wallet, isHandle: false),
                        icon: Icon(
                          _copiedWallet
                              ? Icons.check_rounded
                              : Icons.copy_outlined,
                          size: 16,
                        ),
                        label: Text(
                          _copiedWallet
                              ? 'تم نسخ $wallet'
                              : 'نسخ رقم المحفظة $wallet',
                        ),
                      )
                    else if (instapay
                        ? (link == null && handle == null)
                        : wallet == null)
                      Text(
                        instapay
                            ? 'رابط إنستاباي غير متاح لهذا الطلب. يمكنك تغيير طريقة الدفع.'
                            : 'رقم المحفظة غير متاح لهذا الطلب. يمكنك تغيير طريقة الدفع.',
                        style: text.bodyMedium,
                      ),
                    if (_receipt != null)
                      ClipRRect(
                        borderRadius: BorderRadius.circular(10),
                        child: Image.memory(
                          _receipt!,
                          height: 84,
                          fit: BoxFit.contain,
                        ),
                      ),
                    OutlinedButton.icon(
                      onPressed: _busy ? null : _pickReceipt,
                      icon: const Icon(Icons.upload_file_outlined, size: 17),
                      label: Text(
                        _receipt == null ? 'رفع صورة الإيصال' : 'تغيير الصورة',
                      ),
                    ),
                    if (_error != null)
                      Semantics(
                        liveRegion: true,
                        child: Text(
                          _error!,
                          style: TextStyle(
                            color: Theme.of(context).colorScheme.error,
                          ),
                        ),
                      ),
                    if (_receipt != null)
                      FilledButton(
                        style: primaryButton,
                        onPressed: _busy ? null : _sendReceipt,
                        child: Text(
                          _busy
                              ? 'جارٍ إرسال الإيصال…'
                              : 'إرسال الإيصال للمراجعة',
                        ),
                      ),
                  ],
                );
              },
            ),
          ],
        ),
      ),
    );
  }
}
