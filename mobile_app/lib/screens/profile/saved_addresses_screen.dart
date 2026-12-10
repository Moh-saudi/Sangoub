import 'dart:async';

import 'package:flutter/material.dart';
import 'package:latlong2/latlong.dart' show LatLng;
import 'package:provider/provider.dart';

import '../../core/constants/colors.dart';
import '../../core/services/customer_address_book.dart';
import '../../core/services/delivery_service_coverage.dart';
import '../../providers/auth_provider.dart';
import '../../providers/cart_provider.dart';
import '../../widgets/customer_page_frame.dart';
import '../../widgets/customer_skeleton.dart';
import '../../widgets/delivery_location_dialog.dart';

class SavedAddressesScreen extends StatefulWidget {
  const SavedAddressesScreen({super.key});

  @override
  State<SavedAddressesScreen> createState() => _SavedAddressesScreenState();
}

class _SavedAddressesScreenState extends State<SavedAddressesScreen> {
  final _book = CustomerAddressBook();
  List<SavedCustomerAddress> _addresses = [];
  String? _owner;
  bool _loading = false;
  bool _busy = false;
  bool _loadFailed = false;
  int _loadRequest = 0;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final owner = context.watch<AuthProvider>().authenticatedUserId;
    if (_owner == owner) return;
    _owner = owner;
    _addresses = [];
    _loadFailed = false;
    _busy = false;
    _loading = owner != null;
    if (owner != null) unawaited(_load(owner));
  }

  Future<void> _load(String owner) async {
    final request = ++_loadRequest;
    try {
      final addresses = await _book.load(owner);
      if (mounted && owner == _owner && request == _loadRequest) {
        setState(() {
          _addresses = addresses;
          _loadFailed = false;
        });
      }
    } catch (_) {
      if (mounted && owner == _owner && request == _loadRequest) {
        setState(() => _loadFailed = true);
      }
    } finally {
      if (mounted && owner == _owner && request == _loadRequest) {
        setState(() => _loading = false);
      }
    }
  }

  void _message(String text) {
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(text)));
  }

  void _useAddress(SavedCustomerAddress? address) {
    context.read<CartProvider>().setDeliveryLocation(
      address: address?.address ?? '',
      details: address?.details ?? '',
      latitude: address?.latitude,
      longitude: address?.longitude,
    );
  }

  Future<void> _edit({SavedCustomerAddress? address, String? legacy}) async {
    final auth = context.read<AuthProvider>();
    final owner = _owner;
    if (owner == null || _busy) return;
    final cart = context.read<CartProvider>();
    final legacyMatchesCart = legacy != null && legacy == cart.selectedMinistry;
    SavedCustomerAddress? saved;
    final location = await showDeliveryLocationDialog(
      context,
      address:
          address?.address ??
          (legacyMatchesCart ? cart.selectedAddressLine : legacy ?? ''),
      details:
          address?.details ??
          (legacyMatchesCart ? cart.selectedBuildingDetails : ''),
      lat:
          address?.latitude ??
          (legacyMatchesCart ? cart.selectedLatitude : null),
      lng:
          address?.longitude ??
          (legacyMatchesCart ? cart.selectedLongitude : null),
      saveAccountAddress: (location) async {
        if (auth.authenticatedUserId != owner) {
          throw StateError('تغيّر الحساب.');
        }
        if (legacy != null) {
          await auth.saveDeliveryLocation(location.formattedAddress);
        } else {
          saved = await _book.write(
            address == null ? 'add' : 'edit',
            id: address?.id,
            address: {
              'fullAddress': location.address,
              'details': location.details,
              if (location.lat != null && location.lng != null)
                'coordinates': {
                  'latitude': location.lat,
                  'longitude': location.lng,
                },
            },
          );
          if (saved == null) throw StateError('تعذّر تأكيد حفظ العنوان.');
        }
        if (auth.authenticatedUserId != owner) {
          throw StateError('تغيّر الحساب.');
        }
      },
      requireAccountSave: true,
    );
    if (!mounted || location == null || _owner != owner) return;
    if (legacy != null) {
      cart.setDeliveryLocation(
        address: location.address,
        details: location.details,
        latitude: location.lat,
        longitude: location.lng,
      );
    } else {
      if (saved?.isDefault == true) {
        _useAddress(saved);
        await auth.reloadUserSession();
      }
      await _load(owner);
    }
    if (mounted && _owner == owner) _message('تم حفظ عنوان التوصيل');
  }

  Future<void> _change(String action, SavedCustomerAddress address) async {
    final auth = context.read<AuthProvider>();
    final owner = _owner;
    if (owner == null || _busy) return;
    setState(() => _busy = true);
    try {
      final lat = address.latitude;
      final lng = address.longitude;
      if (action == 'select' && lat != null && lng != null) {
        final coverage = await DeliveryServiceCoverage.load();
        if (!mounted || _owner != owner) return;
        if (coverage.strictMode && !coverage.covers(LatLng(lat, lng))) {
          _message(coverage.outsideMessage);
          return;
        }
      }
      final selected = await _book.write(action, id: address.id);
      if (!mounted || _owner != owner) return;
      if (action == 'select' && selected == null) {
        throw StateError('تعذّر تأكيد العنوان المعتمد.');
      }
      if (action == 'select' || address.isDefault) {
        _useAddress(selected);
        await auth.reloadUserSession();
      }
      await _load(owner);
    } catch (_) {
      if (mounted && _owner == owner) {
        _message('تعذّر تحديث العنوان. حاول مرة أخرى.');
      }
    } finally {
      if (mounted && _owner == owner) setState(() => _busy = false);
    }
  }

  Future<void> _delete(SavedCustomerAddress address) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('حذف العنوان؟'),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: const Text('إلغاء'),
          ),
          TextButton(
            onPressed: () => Navigator.pop(context, true),
            child: const Text('حذف'),
          ),
        ],
      ),
    );
    if (mounted && confirmed == true) await _change('delete', address);
  }

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthProvider>();
    final legacy = auth.currentUser?.ministry.trim() ?? '';
    return CustomerPageFrame(
      title: 'عناوين التوصيل',
      child: _loading || (auth.isLoading && auth.currentUser == null)
          ? const CustomerSkeleton(
              layout: CustomerSkeletonLayout.addresses,
              label: 'جارٍ تحميل عناوين التوصيل…',
            )
          : ListView(
              padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
              children: [
                if (_loadFailed)
                  TextButton(
                    onPressed: _owner == null ? null : () => _load(_owner!),
                    child: const Text('تعذّر تحميل العناوين. أعد المحاولة.'),
                  ),
                for (final address in _addresses)
                  Card(
                    margin: const EdgeInsets.only(bottom: 8),
                    child: ListTile(
                      onTap: _busy ? null : () => _change('select', address),
                      leading: Icon(
                        address.isDefault
                            ? Icons.check_circle_outline
                            : Icons.location_on_outlined,
                        color: AppColors.primary,
                      ),
                      title: Text(address.address),
                      subtitle: Text(
                        [
                          if (address.title.isNotEmpty &&
                              address.title != 'عنواني')
                            address.title,
                          if (address.isDefault) 'العنوان المعتمد',
                          if (address.details.isNotEmpty) address.details,
                        ].join(' · '),
                      ),
                      trailing: PopupMenuButton<String>(
                        enabled: !_busy,
                        tooltip: 'خيارات العنوان',
                        onSelected: (action) => action == 'edit'
                            ? _edit(address: address)
                            : _delete(address),
                        itemBuilder: (_) => const [
                          PopupMenuItem(
                            value: 'edit',
                            child: Text('تعديل العنوان'),
                          ),
                          PopupMenuItem(
                            value: 'delete',
                            child: Text('حذف العنوان'),
                          ),
                        ],
                      ),
                    ),
                  ),
                if (_addresses.isEmpty && legacy.isNotEmpty && !_loadFailed)
                  Card(
                    child: ListTile(
                      leading: const Icon(
                        Icons.location_on_outlined,
                        color: AppColors.primary,
                      ),
                      title: Text(legacy),
                      subtitle: const Text('العنوان المعتمد'),
                      trailing: TextButton(
                        onPressed: () => _edit(legacy: legacy),
                        child: const Text('تعديل العنوان'),
                      ),
                    ),
                  ),
                if (_addresses.isEmpty && legacy.isEmpty && !_loadFailed)
                  const Padding(
                    padding: EdgeInsets.symmetric(vertical: 20),
                    child: Center(child: Text('لا توجد عناوين محفوظة')),
                  ),
                const SizedBox(height: 8),
                OutlinedButton.icon(
                  onPressed: _owner == null || _busy ? null : () => _edit(),
                  icon: const Icon(Icons.add),
                  label: const Text('إضافة عنوان'),
                ),
              ],
            ),
    );
  }
}
