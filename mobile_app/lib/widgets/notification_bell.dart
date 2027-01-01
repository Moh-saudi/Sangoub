import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../core/utils/arabic_time.dart';
import '../design/design.dart';
import '../models/customer_notification.dart';
import '../models/notification_destination.dart';
import '../models/notification_tap.dart';
import '../providers/notification_inbox_provider.dart';

/// The bell of a header: how many notifications are unread, and a curtain
/// that comes down with all of them.
class NotificationBell extends StatelessWidget {
  const NotificationBell({super.key, required this.onOrder, this.onOther});

  /// Opens the order a notification is about.
  final ValueChanged<String> onOrder;

  /// Opens what is not an order: an app update, the offers, a store. Without
  /// it every target is an order.
  final ValueChanged<NotificationTap>? onOther;

  /// Lowers the curtain of the bell in [context], from another button.
  static Future<void> openIn(BuildContext context) =>
      (context.widget as NotificationBell)._open(context);

  NotificationDestination _targetOf(CustomerNotification item) {
    final id = item.targetId?.trim() ?? '';
    if (onOther == null) {
      return NotificationDestination(
        id.isEmpty
            ? NotificationDestinationKind.none
            : NotificationDestinationKind.order,
        id,
      );
    }
    return NotificationDestination.resolve(
      item.targetScreen,
      id,
      legacyOrder: true,
    );
  }

  @override
  Widget build(BuildContext context) {
    final unread =
        context.watch<NotificationInboxProvider?>()?.unreadCount ?? 0;
    return Semantics(
      label: unread == 0 ? 'الإشعارات' : 'الإشعارات، $unread جديد',
      button: true,
      excludeSemantics: true,
      onTap: () => _open(context),
      child: IconButton(
        key: const ValueKey('notification-bell'),
        tooltip: 'الإشعارات',
        constraints: const BoxConstraints(
          minWidth: Tall.normal,
          minHeight: Tall.normal,
        ),
        onPressed: () => _open(context),
        color: Palette.ink,
        icon: Badge(
          isLabelVisible: unread > 0,
          backgroundColor: Palette.danger,
          label: Text(
            unread > 99 ? '99+' : '$unread',
            style: context.type.note(color: Palette.surface, strong: true),
          ),
          child: Icon(
            unread > 0
                ? Icons.notifications_rounded
                : Icons.notifications_none_rounded,
            size: 26,
          ),
        ),
      ),
    );
  }

  Future<void> _open(BuildContext context) async {
    context.read<NotificationInboxProvider?>()?.refresh();
    final bell = context.findRenderObject()! as RenderBox;
    final item = await showAppCurtain<CustomerNotification>(
      context,
      top: bell.localToGlobal(Offset(0, bell.size.height + Gap.xs)).dy,
      label: 'الإشعارات',
      builder: (_) => _Notifications(targetOf: _targetOf),
    );
    if (item == null) return;
    final target = _targetOf(item);
    switch (target.kind) {
      case NotificationDestinationKind.none:
        break;
      case NotificationDestinationKind.order ||
              NotificationDestinationKind.courierTask
          when target.id != null:
        onOrder(target.id!);
      case NotificationDestinationKind.order:
      case NotificationDestinationKind.courierTask:
      case NotificationDestinationKind.offers:
      case NotificationDestinationKind.store:
      case NotificationDestinationKind.product:
      case NotificationDestinationKind.appUpdate:
        onOther?.call(
          NotificationTap(
            screen: item.targetScreen ?? '',
            targetId: item.targetId ?? '',
          ),
        );
    }
  }
}

class _Notifications extends StatelessWidget {
  const _Notifications({required this.targetOf});

  final NotificationDestination Function(CustomerNotification) targetOf;

  @override
  Widget build(BuildContext context) {
    final inbox = context.watch<NotificationInboxProvider?>();
    final items = inbox?.notifications ?? const <CustomerNotification>[];
    final unread = inbox?.unreadCount ?? 0;
    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsetsDirectional.fromSTEB(
            Gap.l,
            Gap.s,
            Gap.s,
            Gap.s,
          ),
          child: Row(
            children: [
              Expanded(
                child: Text(
                  unread == 0 ? 'الإشعارات' : 'الإشعارات ($unread جديد)',
                  style: context.type.title(),
                ),
              ),
              if (unread > 0)
                AppButton.quiet(
                  'قراءة الكل',
                  onPressed: () =>
                      inbox!.markRead('', all: true).catchError((_) {}),
                )
              else
                const SizedBox(height: Tall.normal),
            ],
          ),
        ),
        const Divider(height: 1, color: Palette.line),
        if (items.isEmpty)
          inbox?.errorMessage != null
              ? AppNotice(
                  icon: Icons.wifi_off_rounded,
                  title: 'الإشعارات ما اتحمّلتش',
                  text: 'اتأكد من الإنترنت وحاول تاني.',
                  action: 'حاول تاني',
                  onAction: inbox!.refresh,
                )
              : inbox?.isLoading == true
              ? const AppLoading()
              : const AppNotice(
                  icon: Icons.notifications_none_rounded,
                  title: 'مفيش إشعارات',
                  text: 'الطلبات الجديدة ورسايل الإدارة هتظهر هنا.',
                )
        else
          Flexible(
            child: ListView.separated(
              shrinkWrap: true,
              padding: EdgeInsets.zero,
              itemCount: items.length,
              separatorBuilder: (_, _) =>
                  const Divider(height: 1, color: Palette.line),
              itemBuilder: (context, index) => _row(context, items[index]),
            ),
          ),
      ],
    );
  }

  Widget _row(BuildContext context, CustomerNotification item) {
    final kind = targetOf(item).kind;
    final opens = kind != NotificationDestinationKind.none;
    final order =
        kind == NotificationDestinationKind.order ||
        kind == NotificationDestinationKind.courierTask;
    final at = item.createdAt;
    return Material(
      color: item.isRead ? Palette.surface : Palette.primarySoft,
      child: InkWell(
        key: ValueKey('notification-${item.id}'),
        onTap: () {
          if (!item.isRead) {
            context
                .read<NotificationInboxProvider>()
                .markRead(item.id)
                .catchError((_) {});
          }
          if (opens) Navigator.of(context).pop(item);
        },
        child: Padding(
          padding: const EdgeInsets.symmetric(
            horizontal: Gap.l,
            vertical: Gap.m,
          ),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Icon(
                order ? Icons.receipt_long_rounded : Icons.campaign_rounded,
                color: item.isRead ? Palette.muted : Palette.primaryText,
              ),
              const SizedBox(width: Gap.m),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      item.title,
                      style: context.type.body(strong: !item.isRead),
                    ),
                    if (item.body.isNotEmpty)
                      Text(
                        item.body,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: context.type.note(color: Palette.body),
                      ),
                    if (at != null)
                      Text(
                        timeAgo(DateTime.now().difference(at)),
                        style: context.type.note(),
                      ),
                  ],
                ),
              ),
              if (opens)
                const Icon(Icons.chevron_right_rounded, color: Palette.muted),
            ],
          ),
        ),
      ),
    );
  }
}
