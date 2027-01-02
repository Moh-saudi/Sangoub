import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../design/design.dart';

/// The dashboard's notice at the top of the customer's home. Closing it hides
/// it until the dashboard saves another one.
class HomeAnnouncement extends StatefulWidget {
  const HomeAnnouncement({
    super.key,
    required this.announcement,
    required this.onOpen,
  });

  final Map<String, dynamic> announcement;
  final VoidCallback onOpen;

  @override
  State<HomeAnnouncement> createState() => _HomeAnnouncementState();
}

class _HomeAnnouncementState extends State<HomeAnnouncement> {
  static const _closedKey = 'sangoub_closed_announcement';

  /// Null until the phone says which notice was closed last, so a closed one
  /// never flashes on screen.
  String? _closed;

  String get _id => '${widget.announcement['id'] ?? ''}';

  @override
  void initState() {
    super.initState();
    _readClosed();
  }

  Future<void> _readClosed() async {
    var closed = '';
    try {
      final preferences = await SharedPreferences.getInstance();
      closed = preferences.getString(_closedKey) ?? '';
    } catch (_) {
      // Without device storage the notice simply shows.
    }
    if (mounted) setState(() => _closed = closed);
  }

  Future<void> _close() async {
    final id = _id;
    setState(() => _closed = id);
    try {
      final preferences = await SharedPreferences.getInstance();
      await preferences.setString(_closedKey, id);
    } catch (_) {
      // It stays closed until the app opens again.
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_closed == null || _closed == _id) return const SizedBox.shrink();
    final (icon, color, soft) = switch (widget.announcement['tone']) {
      'warning' => (AppIcons.circleAlert, Palette.warning, Palette.warningSoft),
      'offer' => (AppIcons.tag, Palette.primaryText, Palette.primarySoft),
      _ => (AppIcons.megaphone, Palette.ink, Palette.subtle),
    };
    final action = switch (widget.announcement['targetType']) {
      'offers' => 'شاهد العروض',
      'store' => 'افتح المتجر',
      _ => null,
    };
    return DesignScope(
      type: AppType.shop,
      child: Builder(
        builder: (context) => Padding(
          padding: const EdgeInsets.fromLTRB(Gap.l, Gap.m, Gap.l, Gap.s),
          child: Material(
            color: soft,
            borderRadius: Corner.medium,
            clipBehavior: Clip.antiAlias,
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Expanded(
                  child: InkWell(
                    onTap: action == null ? null : widget.onOpen,
                    child: Padding(
                      padding: const EdgeInsetsDirectional.fromSTEB(
                        Gap.m,
                        Gap.m,
                        0,
                        Gap.m,
                      ),
                      child: Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Icon(icon, size: 20, color: color),
                          const SizedBox(width: Gap.s),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  '${widget.announcement['text']}',
                                  style: context.type.body(strong: true),
                                ),
                                if (action != null)
                                  Text(
                                    action,
                                    style: context.type.body(
                                      color: Palette.primaryText,
                                      strong: true,
                                    ),
                                  ),
                              ],
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
                IconButton(
                  tooltip: 'إخفاء الإعلان',
                  onPressed: _close,
                  icon: const Icon(AppIcons.x, size: 18, color: Palette.body),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
