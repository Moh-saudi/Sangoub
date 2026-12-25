import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:provider/provider.dart';
import '../../core/constants/colors.dart';
import '../../models/customer_notification.dart';
import '../../models/notification_destination.dart';
import '../../providers/notification_inbox_provider.dart';
import '../../widgets/app_image.dart';
import '../../widgets/customer_page_frame.dart';
import '../auth/login_screen.dart';
import 'notification_navigation.dart';
import '../../widgets/customer_skeleton.dart';

class NotificationInboxScreen extends StatefulWidget {
  const NotificationInboxScreen({super.key, this.onLogin});

  final VoidCallback? onLogin;

  @override
  State<NotificationInboxScreen> createState() =>
      _NotificationInboxScreenState();
}

class _NotificationInboxScreenState extends State<NotificationInboxScreen> {
  static const _headerIconSize = 22.0;
  static const _rowIconBox = 40.0;
  static const _rowIconSize = 23.0;
  static const _pageSize = 20;
  static final _orderReference = RegExp(r'#?(?:SNG|SG)-[A-Z0-9]{4,}\b');
  static final _orderTitleDecoration = RegExp(r'\s*[🎉💳]+\s*$', unicode: true);

  String? _openingId;
  bool _unreadOnly = false;
  int _visibleCount = _pageSize;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) context.read<NotificationInboxProvider>().refresh();
    });
  }

  void _showError() {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      const SnackBar(
        content: Text('تعذر تسجيل القراءة. يمكنك إعادة المحاولة.'),
      ),
    );
  }

  Future<void> _markAllRead() async {
    try {
      await context.read<NotificationInboxProvider>().markRead('', all: true);
    } catch (_) {
      _showError();
    }
  }

  Future<void> _openNotification(CustomerNotification notification) async {
    if (_openingId != null) return;
    final inbox = context.read<NotificationInboxProvider>();
    if (inbox.isGuest ||
        !inbox.notifications.any((item) => item.id == notification.id)) {
      return;
    }
    setState(() => _openingId = notification.id);
    final owner = inbox.ownerId;
    try {
      try {
        await inbox.markRead(notification.id);
      } catch (_) {
        _showError();
      }
      if (!mounted || inbox.ownerId != owner) return;
      await openCustomerNotificationTarget(
        context,
        screen: notification.targetScreen,
        targetId: notification.targetId,
        legacyOrder: notification.type == 'order',
        expectedOwnerId: owner,
      );
    } finally {
      if (mounted) setState(() => _openingId = null);
    }
  }

  void _login() {
    if (widget.onLogin != null) {
      widget.onLogin!();
      return;
    }
    Navigator.of(context).push<void>(
      MaterialPageRoute(
        builder: (loginContext) => LoginScreen(
          onAuthenticated: () async {
            if (loginContext.mounted) Navigator.of(loginContext).pop();
          },
        ),
      ),
    );
  }

  void _setUnreadOnly(bool unreadOnly) {
    if (_unreadOnly == unreadOnly) return;
    setState(() {
      _unreadOnly = unreadOnly;
      _visibleCount = _pageSize;
    });
  }

  Widget _empty(NotificationInboxProvider inbox, bool unreadOnly) => Padding(
    padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 44),
    child: Column(
      children: [
        const Icon(
          Icons.notifications_none_rounded,
          size: 36,
          color: AppColors.textSecondary,
        ),
        const SizedBox(height: 12),
        Text(
          unreadOnly
              ? inbox.unreadCount == 0
                    ? 'كل الإشعارات مقروءة'
                    : 'لا توجد إشعارات غير مقروءة في القائمة الأخيرة'
              : 'لا توجد إشعارات حتى الآن',
          textAlign: TextAlign.center,
          style: GoogleFonts.cairo(
            fontSize: 14,
            color: AppColors.navy,
            fontWeight: FontWeight.w800,
          ),
        ),
        if (unreadOnly)
          TextButton(
            onPressed: () => _setUnreadOnly(false),
            child: const Text('عرض كل الإشعارات'),
          ),
        if (inbox.isGuest) ...[
          const SizedBox(height: 6),
          Text(
            'سجّل الدخول لعرض إشعارات طلباتك وعروضك.',
            textAlign: TextAlign.center,
            style: GoogleFonts.cairo(
              fontSize: 11,
              color: AppColors.textSecondary,
            ),
          ),
          const SizedBox(height: 16),
          FilledButton(
            onPressed: _login,
            style: FilledButton.styleFrom(backgroundColor: AppColors.primary),
            child: Text(
              'تسجيل الدخول',
              style: GoogleFonts.cairo(
                fontSize: 12,
                fontWeight: FontWeight.w700,
              ),
            ),
          ),
        ],
      ],
    ),
  );

  @override
  Widget build(BuildContext context) {
    final inbox = context.watch<NotificationInboxProvider>();
    final unreadOnly = !inbox.isGuest && _unreadOnly;
    final matchingItems = unreadOnly
        ? inbox.notifications.where((item) => !item.isRead).toList()
        : inbox.notifications;
    final items = matchingItems.take(_visibleCount).toList();
    final hasMore = matchingItems.length > items.length;
    final now = DateTime.now();
    final yesterday = DateTime(now.year, now.month, now.day - 1);
    final sections = items.map((item) {
      final date = item.createdAt?.toLocal();
      if (DateUtils.isSameDay(date, now)) return 'اليوم';
      if (DateUtils.isSameDay(date, yesterday)) return 'أمس';
      return 'السابق';
    }).toList();
    return CustomerPageFrame(
      title: 'الإشعارات',
      backIconSize: _headerIconSize,
      action: inbox.unreadCount == 0
          ? null
          : IconButton(
              tooltip: 'قراءة الكل',
              onPressed: inbox.isUpdating ? null : _markAllRead,
              iconSize: _headerIconSize,
              icon: const Icon(Icons.done_all_rounded),
              color: AppColors.primaryDark,
            ),
      child: Column(
        children: [
          if (!inbox.isGuest && (inbox.hasLoaded || unreadOnly))
            Align(
              alignment: AlignmentDirectional.centerStart,
              child: Padding(
                padding: const EdgeInsets.fromLTRB(14, 6, 14, 2),
                child: Wrap(
                  spacing: 8,
                  children: [
                    _filter('الكل', selected: !unreadOnly, unread: false),
                    _filter(
                      'غير المقروءة',
                      selected: unreadOnly,
                      unread: true,
                      count: inbox.unreadCount,
                    ),
                  ],
                ),
              ),
            ),
          if (inbox.isLoading && inbox.hasLoaded)
            const LinearProgressIndicator(minHeight: 2),
          if (inbox.errorMessage != null)
            Container(
              width: double.infinity,
              color: const Color(0xFFFFFBEB),
              padding: const EdgeInsetsDirectional.only(start: 12, end: 4),
              child: Row(
                children: [
                  Expanded(
                    child: Text(
                      inbox.notifications.isNotEmpty
                          ? 'تعذر التحديث. نعرض آخر إشعارات متاحة.'
                          : inbox.errorMessage!,
                      style: GoogleFonts.cairo(
                        fontSize: 11,
                        color: const Color(0xFFB45309),
                      ),
                    ),
                  ),
                  TextButton(
                    onPressed: inbox.isLoading ? null : inbox.refresh,
                    child: const Text('إعادة المحاولة'),
                  ),
                ],
              ),
            ),
          Expanded(
            child: RefreshIndicator(
              onRefresh: inbox.refresh,
              child: inbox.isLoading && !inbox.hasLoaded
                  ? const CustomerSkeleton(
                      layout: CustomerSkeletonLayout.notifications,
                      label: 'جارٍ تحميل الإشعارات…',
                    )
                  : items.isEmpty
                  ? ListView(
                      physics: const AlwaysScrollableScrollPhysics(),
                      children: [
                        if (!inbox.isLoading && inbox.errorMessage == null)
                          _empty(inbox, unreadOnly),
                      ],
                    )
                  : ListView.builder(
                      key: ValueKey((inbox.ownerId, unreadOnly)),
                      physics: const AlwaysScrollableScrollPhysics(),
                      padding: const EdgeInsets.fromLTRB(14, 0, 14, 16),
                      itemCount: items.length + 1,
                      itemBuilder: (context, index) {
                        if (index == items.length) {
                          return _listFooter(hasMore);
                        }
                        final startsSection =
                            index == 0 ||
                            sections[index] != sections[index - 1];
                        final endsSection =
                            index == items.length - 1 ||
                            sections[index] != sections[index + 1];
                        final notification = items[index];
                        return Column(
                          key: ValueKey(notification.id),
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            if (startsSection)
                              Padding(
                                padding: EdgeInsetsDirectional.fromSTEB(
                                  4,
                                  index == 0 ? 4 : 14,
                                  4,
                                  6,
                                ),
                                child: Semantics(
                                  header: true,
                                  child: Text(
                                    sections[index],
                                    style: GoogleFonts.cairo(
                                      fontSize: 12,
                                      height: 1.4,
                                      fontWeight: FontWeight.w700,
                                      color: AppColors.textSecondary,
                                    ),
                                  ),
                                ),
                              ),
                            _notificationRow(
                              notification,
                              now: now,
                              radius: BorderRadius.vertical(
                                top: Radius.circular(startsSection ? 14 : 0),
                                bottom: Radius.circular(endsSection ? 14 : 0),
                              ),
                            ),
                            if (!endsSection)
                              const Divider(height: 1, color: AppColors.border),
                          ],
                        );
                      },
                    ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _filter(
    String label, {
    required bool selected,
    required bool unread,
    int count = 0,
  }) => ChoiceChip(
    label: Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Text(label),
        if (count > 0) ...[
          const SizedBox(width: 6),
          Semantics(
            label: '$count إشعار غير مقروء',
            excludeSemantics: true,
            child: Text(
              count > 99 ? '99+' : '$count',
              textDirection: TextDirection.ltr,
              style: const TextStyle(fontWeight: FontWeight.w800),
            ),
          ),
        ],
      ],
    ),
    backgroundColor: AppColors.surface,
    selectedColor: AppColors.navy,
    side: BorderSide(color: selected ? Colors.transparent : AppColors.border),
    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
    labelStyle: GoogleFonts.cairo(
      fontSize: 11,
      height: 1.35,
      color: selected ? AppColors.surface : AppColors.navy,
      fontWeight: FontWeight.w700,
    ),
    showCheckmark: false,
    selected: selected,
    onSelected: (_) => _setUnreadOnly(unread),
  );

  Widget _listFooter(bool hasMore) => Padding(
    padding: const EdgeInsets.only(top: 12),
    child: Center(
      child: hasMore
          ? OutlinedButton(
              style: OutlinedButton.styleFrom(
                foregroundColor: AppColors.navy,
                minimumSize: const Size(0, 48),
                side: const BorderSide(color: AppColors.border),
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(10),
                ),
              ),
              onPressed: () => setState(() => _visibleCount += _pageSize),
              child: const Text('عرض إشعارات أقدم'),
            )
          : Padding(
              padding: const EdgeInsets.symmetric(vertical: 10),
              child: Text(
                'نهاية القائمة',
                style: Theme.of(
                  context,
                ).textTheme.bodySmall?.copyWith(color: AppColors.textSecondary),
              ),
            ),
    ),
  );

  String _timeLabel(DateTime date, DateTime now) {
    final elapsed = now.difference(date);
    if (!elapsed.isNegative && elapsed.inMinutes == 0) return 'الآن';
    final format = MaterialLocalizations.of(context);
    if (DateUtils.isSameDay(date, now) ||
        DateUtils.isSameDay(date, DateTime(now.year, now.month, now.day - 1))) {
      return format.formatTimeOfDay(TimeOfDay.fromDateTime(date));
    }
    return date.year == now.year
        ? format.formatShortMonthDay(date)
        : format.formatShortDate(date);
  }

  String _withOrderDirection(String text) => text.replaceAllMapped(
    _orderReference,
    (match) => '\u2066${match[0]}\u2069',
  );

  Widget _notificationRow(
    CustomerNotification notification, {
    required DateTime now,
    required BorderRadius radius,
  }) {
    final unread = !notification.isRead;
    final destination = NotificationDestination.resolve(
      notification.targetScreen,
      notification.targetId,
      legacyOrder: notification.type == 'order',
    ).kind;
    final legacyOrderMention =
        notification.title.contains('طلبك') &&
        _orderReference.hasMatch(notification.body);
    final orderNotice =
        destination == NotificationDestinationKind.order ||
        notification.type == 'order' ||
        legacyOrderMention;
    final stage = notification.orderStage;
    final stageIcon = switch (stage) {
      CustomerOrderStage.received => Icons.receipt_long_outlined,
      CustomerOrderStage.preparing => Icons.inventory_2_outlined,
      CustomerOrderStage.ready => Icons.inventory_outlined,
      CustomerOrderStage.withCourier => Icons.delivery_dining_outlined,
      CustomerOrderStage.delivered => Icons.task_alt_rounded,
      CustomerOrderStage.cancelled => Icons.cancel_outlined,
      null => null,
    };
    final icon =
        stageIcon ??
        switch (destination) {
          NotificationDestinationKind.order => Icons.receipt_long_outlined,
          NotificationDestinationKind.offers => Icons.local_offer_outlined,
          NotificationDestinationKind.store => Icons.storefront_outlined,
          NotificationDestinationKind.product => Icons.shopping_bag_outlined,
          NotificationDestinationKind.appUpdate => Icons.system_update_rounded,
          NotificationDestinationKind.courierTask => Icons.two_wheeler_rounded,
          NotificationDestinationKind.none => switch (notification.type) {
            _ when orderNotice => Icons.receipt_long_outlined,
            'promo' => Icons.local_offer_outlined,
            'alert' => Icons.error_outline_rounded,
            _ => Icons.notifications_none_rounded,
          },
        };
    final image = notification.imageUrl;
    final date = notification.createdAt?.toLocal();
    final hasDestination =
        destination != NotificationDestinationKind.none &&
        destination != NotificationDestinationKind.courierTask;
    final title =
        stage?.label ??
        (orderNotice
            ? notification.title.replaceFirst(_orderTitleDecoration, '')
            : notification.title);
    final orderNumber = notification.orderNumber?.isNotEmpty == true
        ? notification.orderNumber!
        : _orderReference.firstMatch(notification.title)?.group(0);
    final orderReference = orderNumber?.replaceFirst('#', '');
    final showOrderReference =
        stage != null &&
        orderReference != null &&
        !notification.body.contains(orderReference);
    final metadataStyle = GoogleFonts.cairo(
      fontSize: 10,
      height: 1.25,
      color: AppColors.textSecondary,
    );
    final leadingIcon = Center(
      child: Icon(
        icon,
        size: _rowIconSize,
        color: unread ? AppColors.primaryDark : AppColors.textSecondary,
      ),
    );
    return Material(
      color: unread
          ? Color.lerp(AppColors.surface, AppColors.primaryContainer, .28)
          : AppColors.surface,
      borderRadius: radius,
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: unread || hasDestination
            ? () => _openNotification(notification)
            : null,
        child: Padding(
          padding: const EdgeInsetsDirectional.fromSTEB(12, 10, 10, 10),
          child: Row(
            children: [
              Stack(
                clipBehavior: Clip.none,
                children: [
                  Container(
                    width: _rowIconBox,
                    height: _rowIconBox,
                    clipBehavior: Clip.antiAlias,
                    decoration: ShapeDecoration(
                      color: unread
                          ? AppColors.primaryContainer
                          : AppColors.surfaceMuted,
                      shape: const CircleBorder(),
                    ),
                    child: image != null && image.isNotEmpty
                        ? AppImage(
                            urlOrPath: image,
                            width: _rowIconBox,
                            height: _rowIconBox,
                            fallback: leadingIcon,
                          )
                        : leadingIcon,
                  ),
                  if (unread)
                    PositionedDirectional(
                      top: 1,
                      start: 1,
                      child: Semantics(
                        label: 'غير مقروء',
                        child: Container(
                          key: ValueKey('unread-${notification.id}'),
                          width: 9,
                          height: 9,
                          decoration: BoxDecoration(
                            color: AppColors.primaryDark,
                            shape: BoxShape.circle,
                            border: Border.all(color: AppColors.surface),
                          ),
                        ),
                      ),
                    ),
                ],
              ),
              const SizedBox(width: 11),
              Expanded(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      _withOrderDirection(title),
                      style: GoogleFonts.cairo(
                        fontSize: 12,
                        height: 1.35,
                        fontWeight: unread ? FontWeight.w800 : FontWeight.w700,
                        color: AppColors.navy,
                      ),
                    ),
                    if (notification.body.isNotEmpty) ...[
                      const SizedBox(height: 3),
                      Text(
                        _withOrderDirection(notification.body),
                        style: GoogleFonts.cairo(
                          fontSize: 11,
                          height: 1.45,
                          color: AppColors.textSecondary,
                        ),
                      ),
                    ],
                    if (date != null || showOrderReference) ...[
                      const SizedBox(height: 5),
                      Wrap(
                        spacing: 9,
                        runSpacing: 3,
                        children: [
                          if (showOrderReference)
                            Text(
                              '#$orderReference',
                              textDirection: TextDirection.ltr,
                              style: metadataStyle,
                            ),
                          if (date != null)
                            Text(_timeLabel(date, now), style: metadataStyle),
                        ],
                      ),
                    ],
                  ],
                ),
              ),
              Padding(
                padding: const EdgeInsetsDirectional.only(start: 4),
                child: SizedBox(
                  width: 16,
                  height: _rowIconBox,
                  child: hasDestination
                      ? const Center(
                          child: Icon(
                            Icons.chevron_left_rounded,
                            color: AppColors.textSecondary,
                            size: 16,
                          ),
                        )
                      : null,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
