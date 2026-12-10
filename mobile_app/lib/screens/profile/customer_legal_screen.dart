import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../core/constants/colors.dart';
import '../../widgets/customer_page_frame.dart';
import '../../widgets/customer_skeleton.dart';

class CustomerLegalScreen extends StatefulWidget {
  const CustomerLegalScreen({super.key, this.initialTab = 'terms'});
  final String initialTab;
  @override
  State<CustomerLegalScreen> createState() => _CustomerLegalScreenState();
}

class _CustomerLegalScreenState extends State<CustomerLegalScreen> {
  late String _tab;
  final _scroll = ScrollController();
  late final Future<Map<String, dynamic>> _content;
  @override
  void initState() {
    super.initState();
    _tab = ['terms', 'privacy', 'careers'].contains(widget.initialTab)
        ? widget.initialTab
        : 'terms';
    _content = rootBundle
        .loadString('assets/content/customer-legal.json')
        .then(
          (text) => Map<String, dynamic>.from(jsonDecode(text)['pages'] as Map),
        );
  }

  @override
  Widget build(BuildContext context) => CustomerPageFrame(
    title: 'السياسات',
    maxWidth: 896,
    child: SingleChildScrollView(
      controller: _scroll,
      padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
      child: Column(
        children: [
          Wrap(
            spacing: 4,
            runSpacing: 4,
            children: [
              for (final entry in const {
                'terms': 'الشروط والأحكام',
                'privacy': 'سياسة الخصوصية',
                'careers': 'الوظائف',
              }.entries)
                TextButton(
                  onPressed: () {
                    setState(() => _tab = entry.key);
                    _scroll.jumpTo(0);
                  },
                  style: TextButton.styleFrom(
                    backgroundColor: _tab == entry.key
                        ? Colors.white
                        : const Color(0xFFF3F4F6),
                    foregroundColor: _tab == entry.key
                        ? AppColors.primary
                        : const Color(0xFF6B7280),
                    textStyle: GoogleFonts.cairo(
                      fontSize: 12,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  child: Text(entry.value),
                ),
            ],
          ),
          const SizedBox(height: 24),
          FutureBuilder<Map<String, dynamic>>(
            future: _content,
            builder: (context, snapshot) => snapshot.hasError
                ? const Text('تعذر عرض السياسات. أعد فتح الصفحة.')
                : !snapshot.hasData
                ? const CustomerSkeleton(
                    layout: CustomerSkeletonLayout.legal,
                    label: 'جارٍ تحميل السياسات…',
                    inline: true,
                  )
                : CustomerLegalBody(
                    node: Map<String, dynamic>.from(
                      snapshot.data![_tab] as Map,
                    ),
                  ),
          ),
        ],
      ),
    ),
  );
  @override
  void dispose() {
    _scroll.dispose();
    super.dispose();
  }
}

/// Native rendering of the exact web content, generated from LegalPolicyPage.tsx.
class CustomerLegalBody extends StatelessWidget {
  const CustomerLegalBody({super.key, required this.node});
  final Map<String, dynamic> node;
  String _text(dynamic node) => node is String
      ? node
      : ((node['children'] as List?) ?? []).map(_text).join();
  TextSpan _inline(dynamic node, TextStyle base) {
    if (node is String) {
      return TextSpan(text: node.replaceAll(RegExp(r'\s+'), ' '));
    }
    final tag = node['tag'];
    final children = List<dynamic>.from((node['children'] as List?) ?? []);
    if (['p', 'h1', 'h2', 'h3', 'li'].contains(tag) && children.isNotEmpty) {
      if (children.first is String) {
        children[0] = (children.first as String).trimLeft();
      }
      if (children.last is String) {
        children[children.length - 1] = (children.last as String).trimRight();
      }
    }
    return TextSpan(
      style: tag == 'strong'
          ? base.copyWith(fontWeight: FontWeight.w900)
          : null,
      children: children.map((child) => _inline(child, base)).toList(),
    );
  }

  Widget _render(dynamic node, {bool root = false}) {
    if (node is String) return Text(node.trim());
    final tag = node['tag'] as String;
    final css = node['className'] as String? ?? '';
    final children = (node['children'] as List? ?? [])
        .where((child) => child is! String || child.trim().isNotEmpty)
        .toList();
    final size = tag == 'h1'
        ? 20.0
        : tag == 'h2' || tag == 'h3'
        ? 14.0
        : 12.0;
    final style = GoogleFonts.cairo(
      fontSize: size,
      height: 1.65,
      color: tag.startsWith('h')
          ? AppColors.accountInk
          : css.contains('text-[#FF5900]')
          ? AppColors.primary
          : const Color(0xFF4B5563),
      fontWeight: tag.startsWith('h') ? FontWeight.w900 : FontWeight.w500,
    );
    if (tag == 'a') {
      return TextButton(
        onPressed: () {
          final uri = Uri.tryParse(node['href'] as String? ?? '');
          if (uri != null && ['https', 'mailto'].contains(uri.scheme)) {
            launchUrl(uri, mode: LaunchMode.externalApplication);
          }
        },
        child: Text(
          _text(node).trim(),
          style: style.copyWith(
            color: AppColors.primary,
            fontWeight: FontWeight.w700,
          ),
        ),
      );
    }
    if (['p', 'h1', 'h2', 'h3', 'span', 'li', 'code', 'strong'].contains(tag)) {
      final text = Text.rich(_inline(node, style), style: style);
      return tag == 'li'
          ? Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('• '),
                Expanded(child: text),
              ],
            )
          : text;
    }
    final inline =
        children.isNotEmpty &&
        children.every(
          (child) =>
              child is String ||
              ['strong', 'span', 'code'].contains(child['tag']),
        );
    if (inline) return Text.rich(_inline(node, style), style: style);
    final gap = root
        ? 24.0
        : css.contains('space-y-5')
        ? 20.0
        : css.contains('grid')
        ? 14.0
        : css.contains('space-y-2.5')
        ? 10.0
        : 6.0;
    final body = Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        for (var i = 0; i < children.length; i++) ...[
          if (i > 0) SizedBox(height: gap),
          _render(children[i]),
        ],
      ],
    );
    final orange = css.contains('bg-orange-50'),
        green = css.contains('bg-emerald-50');
    if (root || orange || green || css.contains('p-4')) {
      return Container(
        padding: EdgeInsets.all(root ? 20 : 16),
        decoration: BoxDecoration(
          color: orange
              ? const Color(0xFFFFF7ED)
              : green
              ? const Color(0xFFECFDF5)
              : Colors.white,
          borderRadius: BorderRadius.circular(root ? 16 : 12),
          border: Border.all(
            color: orange
                ? const Color(0xFFFFEDD5)
                : green
                ? const Color(0xFFD1FAE5)
                : const Color(0xFFE5E7EB),
          ),
        ),
        child: body,
      );
    }
    return body;
  }

  @override
  Widget build(BuildContext context) => _render(node, root: true);
}
