import '../profile/customer_legal_screen.dart';
import 'dart:async';
import 'dart:convert';
import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:latlong2/latlong.dart' show LatLng;
import 'package:provider/provider.dart';
import 'package:uuid/uuid.dart';
import '../../core/constants/colors.dart';
import '../../core/services/api_service.dart';
import '../../core/services/customer_address_book.dart';
import '../../core/services/geidea_checkout_launcher.dart';
import '../../core/services/supabase_service.dart';
import '../../providers/auth_provider.dart';
import '../../providers/cart_provider.dart';
import '../../providers/catalog_provider.dart';
import '../../models/checkout_pricing.dart';
import '../../models/order_model.dart';
import '../../models/store_model.dart';
import '../../models/user_model.dart';
import '../../widgets/app_image.dart';
import '../../widgets/checkout_totals.dart';
import '../../widgets/checkout_payment_methods.dart';
import '../../widgets/confirm_delivery_address_sheet.dart';
import '../../widgets/delivery_location_dialog.dart';
import '../auth/login_screen.dart';
import '../profile/account_info_screen.dart';
import 'order_tracking_screen.dart';
import '../../widgets/customer_skeleton.dart';
import '../../models/product_model.dart';

typedef _DisplayedPricing = ({CheckoutPricing pricing, bool deliveryFeeKnown});

class CheckoutInvoiceScreen extends StatefulWidget {
  const CheckoutInvoiceScreen({
    super.key,
    this.onContinueShopping,
    this.loadTransferInfo,
  });

  final VoidCallback? onContinueShopping;
  final Future<StoreTransferInfo?> Function()? loadTransferInfo;

  @override
  State<CheckoutInvoiceScreen> createState() => _CheckoutInvoiceScreenState();
}

Future<void> showCheckoutModal(
  BuildContext context, {
  VoidCallback? onContinueShopping,
}) {
  return showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    barrierColor: Colors.black.withValues(alpha: .60),
    backgroundColor: Colors.transparent,
    builder: (context) => Align(
      alignment: Alignment.bottomCenter,
      child: FractionallySizedBox(
        heightFactor: .92,
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 672),
          child: ClipRRect(
            borderRadius: const BorderRadius.vertical(top: Radius.circular(24)),
            child: CheckoutInvoiceScreen(
              onContinueShopping: onContinueShopping,
            ),
          ),
        ),
      ),
    ),
  );
}

class _CheckoutInvoiceScreenState extends State<CheckoutInvoiceScreen> {
  String _selectedPaymentMethod = 'cash';
  String? _pendingOrderId;
  String? _attemptDraft;
  final TextEditingController _couponController = TextEditingController();
  List<Map<String, dynamic>> _savedAddresses = [];
  String? _selectedAddressId;
  int _addressLoadRequest = 0;

  Map<String, dynamic>? get _selectedSavedAddress {
    for (final address in _savedAddresses) {
      if (address['id'] == _selectedAddressId) return address;
    }
    return null;
  }

  bool _isProcessing = false;
  bool _openingPayment = false;
  String? _checkoutError;
  ({String key, CheckoutPricing pricing})? _reviewedQuote;
  bool _applyingCoupon = false;
  bool _transferLoaded = false;
  StoreTransferInfo? _transferInfo;
  int _transferRequest = 0;

  Future<void> _ensureTransferInfo() async {
    if (_transferLoaded) return;
    final request = ++_transferRequest;
    setState(() {
      _transferLoaded = true;
      _transferInfo = null;
    });
    final info =
        await (widget.loadTransferInfo ?? ApiService().storeTransferInfo)();
    if (!mounted || request != _transferRequest) return;
    setState(() {
      _transferInfo = info;
      if (_selectedPaymentMethod == 'vodafone_cash' &&
          info?.walletPhone == null) {
        _selectedPaymentMethod = 'cash';
      } else if (_selectedPaymentMethod == 'instapay' &&
          info?.instapayHandle == null &&
          info?.instapayLink == null) {
        _selectedPaymentMethod = 'cash';
      }
    });
  }

  String get _deliveryNotes =>
      (_selectedSavedAddress?['notes'] as String?)?.trim() ?? '';

  ({String floor, String room}) _profileDeliveryDetails(
    CartProvider cart,
    UserModel? customer,
  ) {
    final usesProfile =
        cart.selectedAddressLine.isEmpty ||
        cart.selectedAddressLine == customer?.ministry;
    final floor = usesProfile ? (customer?.floorNumber.trim() ?? '') : '';
    final room = usesProfile ? (customer?.roomNumber.trim() ?? '') : '';
    return (
      floor: floor.isEmpty ? 'غير محدد' : floor,
      room: room.isEmpty ? 'غير محدد' : room,
    );
  }

  @override
  void initState() {
    super.initState();
    _couponController.text = context.read<CartProvider>().couponCode ?? '';
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      unawaited(_ensureTransferInfo());
      if (context.read<AuthProvider>().isAuthenticated) {
        _loadSavedAddresses();
      }
    });
  }

  @override
  void dispose() {
    _couponController.dispose();
    super.dispose();
  }

  Future<void> _showMinistryPicker(
    BuildContext context,
    CartProvider cart,
  ) async {
    final auth = context.read<AuthProvider>();
    final result = await showDeliveryLocationDialog(
      context,
      address: cart.selectedAddressLine.isNotEmpty
          ? cart.selectedAddressLine
          : auth.currentUser?.ministry ?? '',
      details: cart.selectedBuildingDetails,
      lat: cart.selectedLatitude,
      lng: cart.selectedLongitude,
      saveAccountAddress: (location) =>
          auth.saveDeliveryLocation(location.formattedAddress),
    );
    if (result == null || !context.mounted) return;
    cart.setDeliveryLocation(
      address: result.address,
      details: result.details,
      latitude: result.lat,
      longitude: result.lng,
    );
    setState(() {
      _selectedAddressId = null;
      if (_checkoutError != null) _checkoutError = null;
    });
    if (auth.isAuthenticated && result.lat != null && result.lng != null) {
      try {
        await CustomerAddressBook().write(
          'add',
          address: {
            'title': 'عنوان التوصيل',
            'fullAddress': result.address,
            'details': result.details,
            'notes': '',
            'coordinates': {'latitude': result.lat, 'longitude': result.lng},
          },
        );
        if (mounted) await _loadSavedAddresses();
      } catch (error) {
        debugPrint('Checkout address persist skipped: ${error.runtimeType}');
      }
    }
  }

  Future<void> _loadSavedAddresses() async {
    if (!mounted) return;
    final request = ++_addressLoadRequest;
    final client = SupabaseService().client;
    final userId = client.auth.currentUser?.id;
    if (userId == null) {
      if (mounted) {
        setState(() {
          _savedAddresses = [];
          _selectedAddressId = null;
        });
      }
      return;
    }

    try {
      final rows = await client
          .from('customer_addresses')
          .select(
            'id,title,city,district,street,full_address,details,notes,coordinates,is_default,created_at',
          )
          .eq('customer_id', userId)
          .order('is_default', ascending: false)
          .order('created_at', ascending: false);
      if (!mounted ||
          request != _addressLoadRequest ||
          client.auth.currentUser?.id != userId) {
        return;
      }
      final addresses = rows.map(_mapSavedAddress).toList();
      final cart = context.read<CartProvider>();
      Map<String, dynamic>? selected;
      if (_selectedAddressId != null) {
        for (final address in addresses) {
          if (address['id'] == _selectedAddressId &&
              _matchesDeliveryLocation(address, cart)) {
            selected = address;
            break;
          }
        }
      }
      if (selected == null && cart.selectedMinistry.isNotEmpty) {
        for (final address in addresses) {
          if (_matchesDeliveryLocation(address, cart)) {
            selected = address;
            break;
          }
        }
      }
      // A location found automatically (or missing map coordinates) gives way
      // to a saved address from the customer's address book.
      final noChosenLocation =
          cart.selectedMinistry.isEmpty || !cart.deliveryLocationConfirmed;
      final needsCoordsFromBook =
          cart.selectedLatitude == null || cart.selectedLongitude == null;
      if (selected == null && (noChosenLocation || needsCoordsFromBook)) {
        for (final address in addresses) {
          if (address['isDefault'] == true &&
              (address['fullAddress'] as String).isNotEmpty &&
              address['lat'] != null &&
              address['lng'] != null) {
            selected = address;
            break;
          }
        }
        if (selected == null) {
          for (final address in addresses) {
            if ((address['fullAddress'] as String).isNotEmpty &&
                address['lat'] != null &&
                address['lng'] != null) {
              selected = address;
              break;
            }
          }
        }
        if (selected == null && noChosenLocation) {
          for (final address in addresses) {
            if (address['isDefault'] == true &&
                (address['fullAddress'] as String).isNotEmpty) {
              selected = address;
              break;
            }
          }
        }
      }

      setState(() {
        _savedAddresses = addresses;
        _selectedAddressId = selected?['id']?.toString();
      });

      if ((noChosenLocation || needsCoordsFromBook) && selected != null) {
        _useSavedAddress(cart, selected);
      }
    } catch (error) {
      debugPrint('Supabase checkout address read failed: ${error.runtimeType}');
      if (mounted &&
          request == _addressLoadRequest &&
          client.auth.currentUser?.id == userId) {
        setState(() => _savedAddresses = []);
      }
    }
  }

  bool _matchesDeliveryLocation(
    Map<String, dynamic> address,
    CartProvider cart,
  ) =>
      address['fullAddress'] == cart.selectedAddressLine &&
      (address['details'] as String).trim() == cart.selectedBuildingDetails &&
      address['lat'] == cart.selectedLatitude &&
      address['lng'] == cart.selectedLongitude;

  void _useSavedAddress(CartProvider cart, Map<String, dynamic> address) {
    cart.setDeliveryLocation(
      address: address['fullAddress'] as String,
      details: (address['details'] as String).trim(),
      latitude: address['lat'] as double?,
      longitude: address['lng'] as double?,
      placeName: _addressTitle(address),
    );
  }

  /// The customer's own name for a saved address (home, work...), for the
  /// header; the generic default title is not shown.
  static String _addressTitle(Map<String, dynamic> address) {
    final title = (address['title'] ?? '').toString().trim();
    return title == 'عنواني' ? '' : title;
  }

  Map<String, dynamic> _mapSavedAddress(Map<String, dynamic> row) {
    final rawCoordinates = row['coordinates'];
    final coordinates = rawCoordinates is Map
        ? Map<String, dynamic>.from(rawCoordinates)
        : const <String, dynamic>{};
    final latitude = double.tryParse(
      (coordinates['latitude'] ?? coordinates['lat'] ?? '').toString(),
    );
    final longitude = double.tryParse(
      (coordinates['longitude'] ?? coordinates['lng'] ?? '').toString(),
    );
    final hasPoint =
        latitude != null &&
        longitude != null &&
        latitude.isFinite &&
        longitude.isFinite &&
        latitude.abs() <= 90 &&
        longitude.abs() <= 180;
    final fullAddress = (row['full_address'] ?? '').toString().trim();
    final address = fullAddress.isNotEmpty
        ? fullAddress
        : [row['street'], row['district'], row['city']]
              .where(
                (part) => part != null && part.toString().trim().isNotEmpty,
              )
              .join('، ');
    return {
      'id': row['id']?.toString() ?? '',
      'title': (row['title'] ?? '').toString(),
      'city': (row['city'] ?? '').toString(),
      'district': (row['district'] ?? '').toString(),
      'street': (row['street'] ?? '').toString(),
      'fullAddress': address,
      'details': (row['details'] ?? '').toString(),
      'notes': (row['notes'] ?? '').toString(),
      'lat': hasPoint ? latitude : null,
      'lng': hasPoint ? longitude : null,
      'isDefault': row['is_default'] == true,
    };
  }

  Future<void> _editCheckoutAddress(CartProvider cart) async {
    if (_savedAddresses.isEmpty ||
        !context.read<AuthProvider>().isAuthenticated) {
      await _showMinistryPicker(context, cart);
      return;
    }
    final selected = await showModalBottomSheet<Map<String, dynamic>>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      backgroundColor: Colors.transparent,
      builder: (sheetContext) => FractionallySizedBox(
        heightFactor: 0.72,
        child: Container(
          decoration: const BoxDecoration(
            color: Color(0xFFF8FAFC),
            borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
          ),
          child: Column(
            children: [
              Padding(
                padding: const EdgeInsets.fromLTRB(20, 16, 12, 12),
                child: Row(
                  children: [
                    Expanded(
                      child: Text(
                        'اختر عنوان التوصيل',
                        style: GoogleFonts.cairo(
                          color: AppColors.navy,
                          fontSize: 17,
                          fontWeight: FontWeight.w900,
                        ),
                      ),
                    ),
                    IconButton(
                      onPressed: () => Navigator.pop(sheetContext),
                      icon: const Icon(Icons.close_rounded),
                    ),
                  ],
                ),
              ),
              Expanded(
                child: ListView.separated(
                  padding: const EdgeInsets.fromLTRB(16, 0, 16, 20),
                  itemCount: _savedAddresses.length,
                  separatorBuilder: (_, _) => const SizedBox(height: 10),
                  itemBuilder: (context, index) {
                    final address = _savedAddresses[index];
                    final title = (address['title'] as String).trim();
                    final fullAddress = (address['fullAddress'] as String)
                        .trim();
                    final details = (address['details'] as String).trim();
                    final isSelected = address['id'] == _selectedAddressId;
                    return Material(
                      color: Colors.white,
                      borderRadius: BorderRadius.circular(16),
                      child: InkWell(
                        borderRadius: BorderRadius.circular(16),
                        onTap: () => Navigator.pop(sheetContext, address),
                        child: Padding(
                          padding: const EdgeInsets.all(14),
                          child: Row(
                            children: [
                              Icon(
                                isSelected
                                    ? Icons.radio_button_checked_rounded
                                    : Icons.radio_button_off_rounded,
                                color: isSelected
                                    ? AppColors.primary
                                    : AppColors.textMuted,
                              ),
                              const SizedBox(width: 12),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Row(
                                      children: [
                                        Flexible(
                                          child: Text(
                                            title.isEmpty
                                                ? 'عنوان التوصيل'
                                                : title,
                                            maxLines: 1,
                                            overflow: TextOverflow.ellipsis,
                                            style: GoogleFonts.cairo(
                                              color: AppColors.navy,
                                              fontWeight: FontWeight.w800,
                                            ),
                                          ),
                                        ),
                                        if (address['isDefault'] == true) ...[
                                          const SizedBox(width: 8),
                                          const Icon(
                                            Icons.check_circle_rounded,
                                            color: Color(0xFF059669),
                                            size: 17,
                                          ),
                                        ],
                                      ],
                                    ),
                                    const SizedBox(height: 4),
                                    Text(
                                      fullAddress,
                                      maxLines: 2,
                                      overflow: TextOverflow.ellipsis,
                                      style: GoogleFonts.cairo(
                                        color: AppColors.textSecondary,
                                        fontSize: 12,
                                      ),
                                    ),
                                    if (details.isNotEmpty) ...[
                                      const SizedBox(height: 3),
                                      Text(
                                        details,
                                        maxLines: 1,
                                        overflow: TextOverflow.ellipsis,
                                        style: GoogleFonts.cairo(
                                          color: AppColors.textMuted,
                                          fontSize: 11,
                                        ),
                                      ),
                                    ],
                                  ],
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                    );
                  },
                ),
              ),
              SafeArea(
                top: false,
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
                  child: TextButton.icon(
                    onPressed: () =>
                        Navigator.pop(sheetContext, {'openMap': true}),
                    icon: const Icon(Icons.map_outlined),
                    label: const Text('تحديد عنوان على الخريطة'),
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
    if (selected == null || !mounted) return;
    if (selected['openMap'] == true) {
      await _showMinistryPicker(context, cart);
      return;
    }
    _applySavedAddress(selected);
  }

  void _applySavedAddress(Map<String, dynamic> address) {
    final fullAddress = (address['fullAddress'] ?? '').toString().trim();
    if (fullAddress.isEmpty) return;
    _useSavedAddress(context.read<CartProvider>(), address);
    setState(() => _selectedAddressId = address['id']?.toString());
  }

  /// Before the first order from a location found by GPS, the customer
  /// confirms it, names it and adds the details; it is then saved to their
  /// addresses. Returns true when checkout can go on.
  Future<bool> _confirmDetectedLocation(CartProvider cart) async {
    final address = cart.selectedAddressLine;
    final placeName = cart.deliveryPlaceName;
    final lat = cart.selectedLatitude;
    final lng = cart.selectedLongitude;
    final result = await showConfirmDeliveryAddressSheet(
      context,
      placeName: placeName,
      address: address,
    );
    if (!mounted || result == null) return false;
    if (result.changeOnMap) {
      await _showMinistryPicker(context, cart);
      return mounted && cart.deliveryLocationConfirmed;
    }
    final confirmed = result.address!;
    final details = [
      confirmed.building,
      if (confirmed.landmark.isNotEmpty) 'بجوار ${confirmed.landmark}',
    ].where((part) => part.isNotEmpty).join('، ');
    try {
      final saved = await CustomerAddressBook().write(
        'add',
        address: {
          'title': confirmed.title,
          'fullAddress': address,
          'details': details,
          'notes': confirmed.notes,
          if (lat != null && lng != null)
            'coordinates': {'latitude': lat, 'longitude': lng},
        },
      );
      if (saved == null) throw StateError('address not saved');
    } catch (_) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              'تعذّر حفظ العنوان. تحقق من الاتصال وحاول مرة أخرى.',
              style: GoogleFonts.cairo(),
            ),
          ),
        );
      }
      return false;
    }
    if (!mounted) return false;
    cart.setDeliveryLocation(
      address: address,
      details: details,
      latitude: lat,
      longitude: lng,
      placeName: placeName.isEmpty
          ? confirmed.title
          : '${confirmed.title} - $placeName',
    );
    await _loadSavedAddresses();
    return mounted;
  }

  Future<void> _processCheckout() async {
    if (_isProcessing) return;
    final cart = Provider.of<CartProvider>(context, listen: false);
    final auth = Provider.of<AuthProvider>(context, listen: false);

    if (cart.items.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            'السلة فارغة حالياً، يرجى إضافة وجبات أولاً',
            style: GoogleFonts.cairo(),
          ),
          backgroundColor: AppColors.navy,
        ),
      );
      return;
    }

    if (!auth.isAuthenticated) {
      await Navigator.of(context).push(
        MaterialPageRoute(
          builder: (_) => LoginScreen(
            checkoutRequired: true,
            onAuthenticated: () async {
              if (!mounted) return;
              Navigator.of(context).pop();
              await Future<void>.delayed(Duration.zero);
              if (mounted) await _processCheckout();
            },
          ),
        ),
      );
      return;
    }

    if (!cart.deliveryLocationConfirmed) {
      await _loadSavedAddresses();
      if (!mounted) return;
      if (!cart.deliveryLocationConfirmed &&
          !await _confirmDetectedLocation(cart)) {
        return;
      }
      if (!mounted) return;
    }

    if (cart.selectedLatitude == null || cart.selectedLongitude == null) {
      await _loadSavedAddresses();
      if (!mounted) return;
      if (cart.selectedLatitude == null || cart.selectedLongitude == null) {
        await _showMinistryPicker(context, cart);
        if (!mounted) return;
      }
      if (cart.selectedLatitude == null || cart.selectedLongitude == null) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              'حدد موقع التوصيل على الخريطة لحساب رسوم التوصيل حسب المنطقة.',
              style: GoogleFonts.cairo(),
            ),
            backgroundColor: AppColors.navy,
          ),
        );
        return;
      }
    }

    final catalog = context.read<CatalogProvider>();
    final displayed = _displayPricing(
      cart,
      catalog.getStoreById(cart.storeId ?? ''),
    );
    final customerId = auth.currentUser?.id;
    FocusManager.instance.primaryFocus?.unfocus();
    setState(() {
      _isProcessing = true;
      _checkoutError = null;
    });

    try {
      await _loadSavedAddresses();
      if (!mounted) return;
      final customer = auth.currentUser;
      if (customer?.id != customerId) {
        throw const ApiRequestException('تغيّر الحساب. أعد مراجعة الطلب.');
      }
      final profileName = customer?.name ?? '';
      final phone = customer?.phone ?? '';

      final ministry = cart.selectedMinistry.isNotEmpty
          ? cart.selectedMinistry
          : customer?.ministry ?? '';

      final (:floor, :room) = _profileDeliveryDetails(cart, customer);
      final notes = _deliveryNotes;
      if (profileName.trim().isEmpty ||
          phone.trim().isEmpty ||
          ministry.trim().isEmpty) {
        throw const ApiRequestException(
          'أكمل الاسم والهاتف وعنوان التوصيل قبل التأكيد.',
        );
      }
      final quoteKey = _quoteKey(
        cart,
        catalog.getStoreById(cart.storeId ?? ''),
      );
      final items = cart.toApiItems();
      final paymentMethod = _selectedPaymentMethod;
      final couponCode = cart.couponCode;
      final latitude = cart.selectedLatitude;
      final longitude = cart.selectedLongitude;
      final quoteResponse = await ApiService().quoteOrder(
        profileName: profileName,
        phone: phone,
        ministry: ministry,
        floorNumber: floor,
        roomNumber: room,
        items: items,
        paymentMethod: paymentMethod,
        couponCode: couponCode,
        notes: notes.isNotEmpty ? notes : null,
        latitude: latitude,
        longitude: longitude,
      );
      if (!mounted) return;
      if (auth.currentUser?.id != customerId ||
          quoteKey !=
              _quoteKey(cart, catalog.getStoreById(cart.storeId ?? ''))) {
        throw const ApiRequestException(
          'تغيّرت بيانات الطلب. راجع السلة وحاول مجددًا.',
        );
      }
      final rawQuote = quoteResponse['quote'];
      if (rawQuote is! Map ||
          CheckoutPricing.number(rawQuote['total']) == null) {
        throw const ApiRequestException('تعذر تحميل تفاصيل السعر النهائي.');
      }
      final quotedPricing = CheckoutPricing.fromMap(
        Map<String, dynamic>.from(rawQuote),
      );
      final quoteHash = quoteResponse['quoteHash']?.toString();
      if (quoteHash == null || quoteHash.isEmpty) {
        throw const ApiRequestException(
          'تعذر اعتماد السعر النهائي. حاول مرة أخرى.',
        );
      }

      if (!displayed.deliveryFeeKnown ||
          roundMoney(quotedPricing.total) !=
              roundMoney(displayed.pricing.total)) {
        setState(() {
          _reviewedQuote = (key: quoteKey, pricing: quotedPricing);
          _checkoutError = 'تم تحديث الإجمالي. راجعه قبل المتابعة.';
          _isProcessing = false;
        });
        return;
      }
      if (_selectedPaymentMethod == 'geidea') {
        setState(() => _openingPayment = true);
      }

      final draft = jsonEncode([
        items,
        paymentMethod,
        profileName,
        phone,
        ministry,
        floor,
        room,
        notes,
        couponCode,
        latitude,
        longitude,
      ]);
      if (_attemptDraft != draft) {
        _attemptDraft = draft;
        _pendingOrderId = 'ord-${const Uuid().v4()}';
      }
      final orderId = _pendingOrderId!;

      // إنشاء الطلب رسمياً عبر الـ Backend API POST /api/orders
      final res = await ApiService().createOrder(
        id: orderId,
        profileName: profileName,
        phone: phone,
        ministry: ministry,
        floorNumber: floor,
        roomNumber: room,
        items: items,
        paymentMethod: paymentMethod,
        couponCode: couponCode,
        notes: notes.isNotEmpty ? notes : null,
        latitude: latitude,
        longitude: longitude,
        quoteHash: quoteHash,
      );

      final savedOrder = res['order'] as Map;
      final createdDocId = savedOrder['id'] as String;
      final checkoutUri = ApiService.geideaCheckoutUri(
        redirectUrl: res['redirectUrl'] as String?,
        sessionId: res['sessionId'] as String?,
      );

      String? paymentNotice;
      if (paymentMethod == 'geidea' &&
          !const {'paid', 'completed'}.contains(savedOrder['paymentStatus'])) {
        try {
          // In a browser the payment page replaces the site, so the saved
          // order must leave the basket before it opens.
          if (kIsWeb && res['paymentError'] == null && checkoutUri != null) {
            cart.clearCart();
          }
          if (res['paymentError'] != null ||
              checkoutUri == null ||
              !await launchGeideaCheckout(checkoutUri)) {
            paymentNotice = 'طلبك محفوظ. يمكنك استكمال الدفع من «طلباتي».';
          }
        } catch (_) {
          paymentNotice = 'طلبك محفوظ. يمكنك استكمال الدفع من «طلباتي».';
        }
      }

      if (!mounted) return;
      cart.clearCart();
      setState(() {
        _isProcessing = false;
        _openingPayment = false;
      });
      if (paymentNotice != null) {
        ScaffoldMessenger.of(
          context,
        ).showSnackBar(SnackBar(content: Text(paymentNotice)));
      }

      // الانتقال فوراً لشاشة التتبع الحي للطلب
      Navigator.of(context).pushReplacement(
        MaterialPageRoute(
          builder: (_) => OrderTrackingScreen(orderId: createdDocId),
        ),
      );
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _isProcessing = false;
        _openingPayment = false;
        _checkoutError = e is ApiRequestException
            ? e.message
            : 'تعذّر تأكيد الطلب. حاول مرة أخرى.';
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final cart = context.watch<CartProvider>();
    if (cart.items.isEmpty) return _buildEmptyCart(context);
    final auth = context.watch<AuthProvider>();
    if (auth.isLoading && auth.currentUser == null) {
      final store = context.watch<CatalogProvider>().getStoreById(
        cart.storeId ?? '',
      );
      return Scaffold(
        body: Column(
          children: [
            _cartHeader(context, store?.name ?? 'المتجر', cart.items.length),
            const Expanded(
              child: CustomerSkeleton(
                layout: CustomerSkeletonLayout.checkout,
                label: 'جارٍ تحميل بيانات إتمام الطلب…',
              ),
            ),
          ],
        ),
      );
    }
    if (!auth.isAuthenticated) return _buildCartBody(context, cart, auth);
    if (auth.currentUser == null) return _buildProfileLoadError(context, auth);
    return _buildCartBody(context, cart, auth);
  }

  Widget _buildEmptyCart(BuildContext context) {
    return Scaffold(
      backgroundColor: Colors.white,
      body: Column(
        children: [
          _cartHeader(context, '', 0),
          Expanded(
            child: Center(
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 20),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const Icon(
                      Icons.shopping_bag_outlined,
                      color: AppColors.primary,
                      size: 32,
                    ),
                    const SizedBox(height: 8),
                    Text(
                      'السلة فارغة حالياً',
                      style: _cartText(15, weight: FontWeight.w900),
                    ),
                    const SizedBox(height: 6),
                    Text(
                      'تصفح المتاجر وأضف المنتجات التي تريدها.',
                      textAlign: TextAlign.center,
                      style: _cartText(11, color: AppColors.textSecondary),
                    ),
                    const SizedBox(height: 10),
                    _compactButton(
                      'تصفح المنتجات الآن',
                      widget.onContinueShopping ??
                          () => Navigator.of(context).maybePop(),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildProfileLoadError(BuildContext context, AuthProvider auth) {
    return Scaffold(
      appBar: AppBar(title: const Text('إتمام الشراء')),
      body: Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const Icon(
                Icons.cloud_off_outlined,
                color: AppColors.textSecondary,
                size: 42,
              ),
              const SizedBox(height: 12),
              Text(
                auth.errorMessage ?? 'تعذر تحميل ملف العميل من Supabase.',
                textAlign: TextAlign.center,
                style: GoogleFonts.cairo(color: AppColors.textSecondary),
              ),
              const SizedBox(height: 16),
              FilledButton.icon(
                onPressed: auth.isLoading ? null : auth.reloadUserSession,
                icon: const Icon(Icons.refresh_rounded),
                label: const Text('إعادة المحاولة'),
              ),
            ],
          ),
        ),
      ),
    );
  }

  static const _cartEdge = Color(0xFFE2E8F0);
  static const _cartPaper = Color(0xFFF8FAFC);
  TextStyle _cartText(
    double size, {
    FontWeight weight = FontWeight.w400,
    Color color = AppColors.navy,
  }) => GoogleFonts.cairo(
    fontSize: size,
    height: 1.4,
    color: color,
    fontWeight: weight,
  );

  Widget _surface({
    required Widget child,
    Color color = Colors.white,
    Color border = _cartEdge,
    EdgeInsetsGeometry padding = const EdgeInsets.all(11),
  }) => Container(
    padding: padding,
    decoration: BoxDecoration(
      color: color,
      border: Border.all(color: border),
      borderRadius: BorderRadius.circular(15),
    ),
    clipBehavior: Clip.antiAlias,
    child: child,
  );

  Widget _squareAction(
    String label,
    IconData icon,
    VoidCallback? tap, {
    double size = 28,
    Color iconColor = const Color(0xFF475569),
    Color fill = Colors.white,
    bool outlined = true,
  }) => Tooltip(
    message: label,
    child: Semantics(
      button: true,
      enabled: tap != null,
      child: Material(
        type: MaterialType.transparency,
        child: InkWell(
          onTap: tap,
          borderRadius: BorderRadius.circular(12),
          child: SizedBox.square(
            dimension: 44,
            child: Center(
              child: Ink(
                width: size,
                height: size,
                decoration: BoxDecoration(
                  color: fill,
                  borderRadius: BorderRadius.circular(size >= 32 ? 12 : 8),
                  border: outlined ? Border.all(color: _cartEdge) : null,
                ),
                child: Icon(
                  icon,
                  size: size >= 32 ? 17 : 14,
                  color: tap == null
                      ? AppColors.textMuted.withValues(alpha: .5)
                      : iconColor,
                ),
              ),
            ),
          ),
        ),
      ),
    ),
  );

  Widget _cartHeader(BuildContext context, String storeName, int count) =>
      Container(
        padding: const EdgeInsets.symmetric(horizontal: 13, vertical: 10),
        decoration: const BoxDecoration(
          color: Color(0xFFFFFBF6),
          border: Border(bottom: BorderSide(color: _cartEdge)),
        ),
        child: Row(
          children: [
            Container(
              width: 34,
              height: 34,
              decoration: BoxDecoration(
                color: AppColors.primary,
                borderRadius: BorderRadius.circular(13),
              ),
              child: const Icon(
                Icons.shopping_bag_outlined,
                size: 17,
                color: Colors.white,
              ),
            ),
            const SizedBox(width: 9),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    'سلة المشتريات',
                    style: _cartText(16, weight: FontWeight.w900),
                  ),
                  if (count > 0)
                    Text(
                      '$count ${count == 1 ? 'صنف' : 'أصناف'} • $storeName',
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: _cartText(10, color: AppColors.textSecondary),
                    ),
                ],
              ),
            ),
            const SizedBox(width: 8),
            _squareAction(
              'إغلاق السلة',
              Icons.close_rounded,
              () => Navigator.of(context).maybePop(),
              size: 34,
              fill: const Color(0xFFF1F5F9),
              outlined: false,
            ),
          ],
        ),
      );

  Widget _cartPhoto(
    String? url,
    double size,
    IconData fallback, {
    BoxFit fit = BoxFit.cover,
  }) => Container(
    width: size,
    height: size,
    clipBehavior: Clip.antiAlias,
    decoration: BoxDecoration(
      color: Colors.white,
      border: Border.all(color: _cartEdge),
      borderRadius: BorderRadius.circular(8),
    ),
    child: AppImage(
      urlOrPath: url,
      width: size,
      height: size,
      fit: fit,
      fallbackIcon: fallback,
    ),
  );

  Widget _storeItems(
    CartProvider cart,
    CatalogProvider catalog,
    String storeName,
  ) {
    final store = catalog.getStoreById(cart.storeId ?? '');
    final items = cart.items.entries.toList();
    final eta = store?.deliveryTime.trim() ?? '';
    return _surface(
      border: const Color(0xFFFED7AA),
      padding: EdgeInsets.zero,
      child: Column(
        children: [
          Container(
            color: const Color(0xFFFFF8EF),
            padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 8),
            child: Row(
              children: [
                _cartPhoto(
                  store?.effectiveLogo,
                  28,
                  Icons.storefront_outlined,
                  fit: BoxFit.contain,
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        storeName,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: _cartText(12, weight: FontWeight.w800),
                      ),
                      Text(
                        '${items.length} ${items.length == 1 ? 'صنف' : 'أصناف'}',
                        style: _cartText(10, color: AppColors.textSecondary),
                      ),
                    ],
                  ),
                ),
                if (eta.isNotEmpty)
                  Flexible(
                    child: _surface(
                      border: const Color(0xFFFED7AA),
                      padding: const EdgeInsets.symmetric(
                        horizontal: 6,
                        vertical: 3,
                      ),
                      child: Text(
                        'توصيل: $eta',
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: _cartText(
                          9,
                          weight: FontWeight.w800,
                          color: const Color(0xFF7C2D12),
                        ),
                      ),
                    ),
                  ),
              ],
            ),
          ),
          for (final entry in items) ...[
            const Divider(height: 1, thickness: 1, color: Color(0xFFFFEDD5)),
            _cartItem(cart, catalog, entry.key, entry.value),
          ],
        ],
      ),
    );
  }

  Widget _cartItem(
    CartProvider cart,
    CatalogProvider catalog,
    String key,
    OrderItem item,
  ) {
    final details = Row(
      children: [
        _cartPhoto(
          catalog.getProductById(item.productId)?.effectiveImageUrl,
          34,
          Icons.shopping_bag_outlined,
        ),
        const SizedBox(width: 8),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                item.name,
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
                style: _cartText(11, weight: FontWeight.w800),
              ),
              if (item.selectedOptions.isNotEmpty)
                Text(
                  describeSelectedOptions(item.selectedOptions),
                  style: _cartText(10, color: AppColors.textSecondary),
                ),
              if (item.notes?.trim().isNotEmpty ?? false)
                Text(
                  item.notes!,
                  style: _cartText(10, color: AppColors.textSecondary),
                ),
              Text(
                formatCheckoutMoney(
                  (item.price + item.extraPrice) * item.quantity,
                ),
                style: _cartText(
                  11,
                  weight: FontWeight.w900,
                  color: const Color(0xFFC2410C),
                ),
              ),
            ],
          ),
        ),
      ],
    );
    final controls = Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        _squareAction(
          'تقليل كمية ${item.name}',
          Icons.remove,
          () => cart.setItemQuantity(key, item.quantity - 1),
          size: 26,
        ),
        Container(
          constraints: const BoxConstraints(minWidth: 20),
          alignment: Alignment.center,
          child: Text(
            '${item.quantity}',
            style: _cartText(11, weight: FontWeight.w800),
          ),
        ),
        _squareAction(
          'زيادة كمية ${item.name}',
          Icons.add,
          item.quantity >= 50
              ? null
              : () => cart.setItemQuantity(key, item.quantity + 1),
          size: 26,
        ),
        _squareAction(
          'حذف ${item.name}',
          Icons.delete_outline,
          () => cart.removeItem(key),
          size: 26,
          outlined: false,
        ),
      ],
    );
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
      child: LayoutBuilder(
        builder: (context, constraints) {
          final textSize = MediaQuery.textScalerOf(context).scale(11);
          if (constraints.maxWidth < 200 + textSize * 8) {
            return Column(
              crossAxisAlignment: CrossAxisAlignment.end,
              children: [details, controls],
            );
          }
          return Row(
            children: [
              Expanded(child: details),
              controls,
            ],
          );
        },
      ),
    );
  }

  Future<void> _loginForCart(BuildContext context) async {
    await Navigator.of(context).push<void>(
      MaterialPageRoute(
        builder: (_) => LoginScreen(
          checkoutRequired: true,
          onAuthenticated: () async {
            if (context.mounted) Navigator.of(context).pop();
          },
        ),
      ),
    );
    if (context.mounted && context.read<AuthProvider>().isAuthenticated) {
      await _loadSavedAddresses();
    }
  }

  Future<void> _editCustomer(BuildContext context) => Navigator.of(
    context,
  ).push<void>(MaterialPageRoute(builder: (_) => const AccountInfoScreen()));

  Future<void> _openPhoneQuickSheet(
    BuildContext context,
    AuthProvider auth,
  ) async {
    final customer = auth.currentUser;
    if (customer == null) return;
    final saved = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      backgroundColor: Colors.transparent,
      builder: (sheetContext) => _QuickPhoneSheet(
        initialPhone: customer.phone,
        onSave: (normalizedPhone) => auth.updateCustomerProfile(
          fullName: customer.name,
          phone: normalizedPhone,
        ),
      ),
    );
    if (saved == true && mounted) {
      setState(() {
        if (_checkoutError != null &&
            (_checkoutError!.contains('هاتف') ||
                _checkoutError!.contains('موبايل'))) {
          _checkoutError = null;
        }
      });
      ScaffoldMessenger.of(this.context)
        ..hideCurrentSnackBar()
        ..showSnackBar(
          SnackBar(
            content: Text(
              'تم حفظ رقم الهاتف في حسابك.',
              style: GoogleFonts.cairo(),
            ),
            backgroundColor: const Color(0xFF059669),
          ),
        );
    }
  }

  Widget _customerCard(
    BuildContext context,
    AuthProvider auth,
    UserModel customer,
  ) {
    final hasPhone = customer.phone.trim().isNotEmpty;
    return _surface(
      color: hasPhone ? const Color(0xFFECFDF5) : const Color(0xFFFFFBEB),
      border: hasPhone ? const Color(0xFFA7F3D0) : const Color(0xFFFCD34D),
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
      child: Wrap(
        alignment: WrapAlignment.spaceBetween,
        crossAxisAlignment: WrapCrossAlignment.center,
        spacing: 8,
        runSpacing: 8,
        children: [
          Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(
                hasPhone ? Icons.check_circle_rounded : Icons.phone_outlined,
                color: hasPhone
                    ? const Color(0xFF059669)
                    : const Color(0xFFB45309),
                size: 22,
              ),
              const SizedBox(width: 8),
              Flexible(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text(
                      customer.name,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: _cartText(11, weight: FontWeight.w800),
                    ),
                    Text(
                      hasPhone ? customer.phone : 'أضف رقم هاتف لتأكيد الطلب',
                      style: _cartText(10, color: AppColors.textSecondary),
                    ),
                  ],
                ),
              ),
            ],
          ),
          if (!hasPhone)
            _compactButton(
              'إضافة رقم الهاتف',
              () => _openPhoneQuickSheet(context, auth),
              minHeight: 34,
            )
          else
            _squareAction(
              'تعديل بيانات العميل',
              Icons.edit_outlined,
              () => _editCustomer(context),
            ),
        ],
      ),
    );
  }

  Widget _addressCard(
    BuildContext context,
    CartProvider cart,
    AuthProvider auth,
  ) {
    final customer = auth.currentUser;
    final stored = _selectedSavedAddress;
    final rawTitle = (stored?['title'] as String? ?? '').trim();
    final savedTitle =
        rawTitle.isEmpty || rawTitle == 'عنواني' || rawTitle == 'عنوان التوصيل'
        ? ''
        : rawTitle;
    final effectiveAddress = cart.selectedAddressLine.isNotEmpty
        ? cart.selectedAddressLine
        : (customer?.ministry ?? '');
    final details = cart.selectedBuildingDetails.trim();
    final hasCoords =
        cart.selectedLatitude != null && cart.selectedLongitude != null;
    final hasCompleteAddress = effectiveAddress.trim().isNotEmpty && hasCoords;

    if (hasCompleteAddress) {
      return _surface(
        color: Colors.white,
        border: _cartEdge,
        padding: EdgeInsets.zero,
        child: Tooltip(
          message: 'تعديل عنوان التوصيل',
          child: InkWell(
            onTap: () => _editCheckoutAddress(cart),
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 9),
              child: Row(
                children: [
                  Container(
                    width: 32,
                    height: 32,
                    decoration: BoxDecoration(
                      color: const Color(0xFFECFDF5),
                      borderRadius: BorderRadius.circular(10),
                    ),
                    child: const Icon(
                      Icons.location_on_rounded,
                      size: 18,
                      color: Color(0xFF059669),
                    ),
                  ),
                  const SizedBox(width: 9),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Wrap(
                          crossAxisAlignment: WrapCrossAlignment.center,
                          spacing: 6,
                          runSpacing: 2,
                          children: [
                            Text(
                              'التوصيل إلى',
                              style: _cartText(
                                10.5,
                                weight: FontWeight.w800,
                                color: AppColors.textSecondary,
                              ),
                            ),
                            if (savedTitle.isNotEmpty)
                              Container(
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 6,
                                  vertical: 1,
                                ),
                                decoration: BoxDecoration(
                                  color: const Color(0xFFFFF7ED),
                                  borderRadius: BorderRadius.circular(6),
                                  border: Border.all(
                                    color: const Color(0xFFFED7AA),
                                  ),
                                ),
                                child: Text(
                                  savedTitle,
                                  style: _cartText(
                                    9.5,
                                    weight: FontWeight.w800,
                                    color: AppColors.primaryDark,
                                  ),
                                ),
                              ),
                          ],
                        ),
                        const SizedBox(height: 1),
                        Text(
                          effectiveAddress,
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                          style: _cartText(11.5, weight: FontWeight.w800),
                        ),
                        if (details.isNotEmpty &&
                            !effectiveAddress.contains(details))
                          Text(
                            details,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: _cartText(
                              10,
                              color: AppColors.textSecondary,
                            ),
                          ),
                      ],
                    ),
                  ),
                  const SizedBox(width: 8),
                  Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      const Icon(
                        Icons.edit_outlined,
                        size: 14,
                        color: AppColors.primaryDark,
                      ),
                      const SizedBox(width: 3),
                      Text(
                        'تغيير',
                        style: _cartText(
                          11,
                          weight: FontWeight.w800,
                          color: AppColors.primaryDark,
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ),
        ),
      );
    }

    return _surface(
      color: const Color(0xFFFFFBF6),
      border: const Color(0xFFFED7AA),
      padding: EdgeInsets.zero,
      child: Tooltip(
        message: 'تحديد الموقع على الخريطة',
        child: InkWell(
          onTap: () => _editCheckoutAddress(cart),
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 10),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  children: [
                    const Icon(
                      Icons.location_on_outlined,
                      size: 17,
                      color: AppColors.primary,
                    ),
                    const SizedBox(width: 6),
                    Expanded(
                      child: Text(
                        'عنوان التوصيل',
                        style: _cartText(12, weight: FontWeight.w800),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 5),
                Text(
                  effectiveAddress.trim().isNotEmpty
                      ? effectiveAddress
                      : 'لم يتم تحديد مكان التوصيل بعد',
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: _cartText(11, weight: FontWeight.w700),
                ),
                const SizedBox(height: 2),
                Text(
                  'حدد الموقع على الخريطة مرة واحدة ليُحفظ تلقائياً في حسابك.',
                  style: _cartText(10, color: AppColors.textSecondary),
                ),
                const SizedBox(height: 8),
                Wrap(
                  alignment: WrapAlignment.start,
                  spacing: 8,
                  runSpacing: 6,
                  children: [
                    _compactButton(
                      'إضافة مكان التوصيل',
                      () => _editCheckoutAddress(cart),
                      minHeight: 34,
                    ),
                  ],
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  Widget _compactButton(
    String label,
    VoidCallback? onPressed, {
    double minHeight = 38,
  }) => FilledButton(
    onPressed: onPressed,
    style: FilledButton.styleFrom(
      minimumSize: Size(0, minHeight),
      padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
      backgroundColor: AppColors.primary,
      foregroundColor: Colors.white,
      tapTargetSize: MaterialTapTargetSize.shrinkWrap,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(9)),
    ),
    child: Text(
      label,
      style: GoogleFonts.cairo(fontSize: 10, fontWeight: FontWeight.w800),
    ),
  );

  Widget _paymentCard() => _surface(
    child: CheckoutPaymentMethods(
      selectedMethod: _selectedPaymentMethod,
      transferInfo: _transferInfo,
      onChanged: _isProcessing
          ? null
          : (method) {
              setState(() {
                if (_selectedPaymentMethod != method) _checkoutError = null;
                _selectedPaymentMethod = method;
              });
              if (method == 'instapay' || method == 'vodafone_cash') {
                _ensureTransferInfo();
              }
            },
    ),
  );

  Future<void> _applyCartCoupon(
    BuildContext context,
    CartProvider cart,
    AuthProvider auth,
  ) async {
    final code = _couponController.text.trim();
    if (code.isEmpty || _applyingCoupon) return;
    final customer = auth.currentUser;
    if (customer == null) {
      await _loginForCart(context);
      return;
    }
    setState(() => _applyingCoupon = true);
    try {
      final (:floor, :room) = _profileDeliveryDetails(cart, customer);
      await cart.applyCoupon(
        code,
        profileName: customer.name,
        phone: customer.phone,
        ministry: cart.selectedMinistry.isEmpty
            ? customer.ministry
            : cart.selectedMinistry,
        floorNumber: floor,
        roomNumber: room,
        paymentMethod: _selectedPaymentMethod,
        notes: _deliveryNotes,
      );
    } finally {
      if (mounted) setState(() => _applyingCoupon = false);
    }
  }

  Widget _coupon(BuildContext context, CartProvider cart, AuthProvider auth) =>
      Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Container(
            key: const ValueKey('checkout-coupon-box'),
            height: 40,
            decoration: BoxDecoration(
              color: _cartPaper,
              borderRadius: BorderRadius.circular(10),
              border: Border.all(color: AppColors.border),
            ),
            child: Row(
              children: [
                const Padding(
                  padding: EdgeInsetsDirectional.only(start: 10, end: 4),
                  child: Icon(
                    Icons.local_offer_outlined,
                    size: 15,
                    color: AppColors.textSecondary,
                  ),
                ),
                Expanded(
                  child: TextField(
                    controller: _couponController,
                    onChanged: (_) => setState(() {}),
                    onSubmitted: (_) => _applyCartCoupon(context, cart, auth),
                    textCapitalization: TextCapitalization.characters,
                    style: _cartText(11.5, weight: FontWeight.w700),
                    decoration: InputDecoration(
                      hintText: 'كود الخصم',
                      hintStyle: _cartText(11, color: AppColors.textSecondary),
                      filled: false,
                      isDense: true,
                      border: InputBorder.none,
                      enabledBorder: InputBorder.none,
                      focusedBorder: InputBorder.none,
                      contentPadding: const EdgeInsets.symmetric(
                        horizontal: 6,
                        vertical: 8,
                      ),
                    ),
                  ),
                ),
                Padding(
                  padding: const EdgeInsets.all(4),
                  child: FilledButton(
                    onPressed:
                        _applyingCoupon || _couponController.text.trim().isEmpty
                        ? null
                        : () => _applyCartCoupon(context, cart, auth),
                    style: FilledButton.styleFrom(
                      minimumSize: const Size(0, 30),
                      tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                      padding: const EdgeInsets.symmetric(
                        horizontal: 12,
                        vertical: 0,
                      ),
                      backgroundColor: AppColors.primary,
                      foregroundColor: Colors.white,
                      disabledBackgroundColor: const Color(0xFFE2E8F0),
                      disabledForegroundColor: AppColors.textSecondary,
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(7),
                      ),
                    ),
                    child: Text(
                      _applyingCoupon ? 'جارٍ…' : 'تطبيق',
                      style: _cartText(
                        11,
                        weight: FontWeight.w800,
                        color:
                            _applyingCoupon ||
                                _couponController.text.trim().isEmpty
                            ? AppColors.textSecondary
                            : Colors.white,
                      ),
                    ),
                  ),
                ),
              ],
            ),
          ),
          if (cart.couponError != null)
            Padding(
              padding: const EdgeInsets.only(top: 5),
              child: Text(
                cart.couponError!,
                style: _cartText(10, color: Colors.redAccent),
              ),
            ),
          if (cart.couponCode != null)
            Row(
              children: [
                Expanded(
                  child: Text(
                    'تم تطبيق ${cart.couponCode}',
                    style: _cartText(10, color: const Color(0xFF047857)),
                  ),
                ),
                _squareAction(
                  'إزالة كود الخصم',
                  Icons.close,
                  () {
                    _couponController.clear();
                    cart.removeCoupon();
                  },
                  size: 24,
                  outlined: false,
                ),
              ],
            ),
        ],
      );

  String _quoteKey(CartProvider cart, StoreModel? store) => jsonEncode([
    cart.storeId,
    cart.toApiItems(),
    cart.subtotal,
    cart.discount,
    cart.couponCode,
    cart.selectedMinistry,
    cart.selectedLatitude,
    cart.selectedLongitude,
    store?.deliveryFee,
    _selectedPaymentMethod,
  ]);

  _DisplayedPricing _displayPricing(CartProvider cart, StoreModel? store) {
    final reviewed = _reviewedQuote;
    if (reviewed != null && reviewed.key == _quoteKey(cart, store)) {
      return (pricing: reviewed.pricing, deliveryFeeKnown: true);
    }
    // Estimate with the same zone price the server will charge, so the
    // customer rarely meets a changed total at confirmation.
    final coverage = context.read<CatalogProvider>().deliveryCoverage;
    final latitude = cart.selectedLatitude;
    final longitude = cart.selectedLongitude;
    final zonePricing = coverage != null && coverage.hasZonePricing;
    final zone =
        zonePricing && store != null && latitude != null && longitude != null
        ? coverage.quote([
            store.latitude != null && store.longitude != null
                ? LatLng(store.latitude!, store.longitude!)
                : null,
          ], LatLng(latitude, longitude))
        : null;
    final fee =
        zone?.fee ??
        (zonePricing && (latitude == null || longitude == null)
            ? null
            : store?.deliveryFee);
    return (
      pricing: CheckoutPricing.estimate(
        subtotal: cart.subtotal,
        deliveryFee: fee ?? 0,
        discount: cart.discount,
        deliveryZoneName: zone?.zoneName,
      ),
      deliveryFeeKnown: fee != null,
    );
  }

  Widget _summary(
    BuildContext context,
    CartProvider cart,
    AuthProvider auth,
    StoreModel? store,
    _DisplayedPricing displayed,
  ) => _surface(
    color: _cartPaper,
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text('ملخص الطلب', style: _cartText(12, weight: FontWeight.w800)),
        const SizedBox(height: 8),
        _coupon(context, cart, auth),
        const Divider(height: 16, color: _cartEdge),
        CheckoutTotals(
          pricing: displayed.pricing,
          showHints: true,
          deliveryFeeKnown: displayed.deliveryFeeKnown,
          deliveryTime: store?.deliveryTime.trim() ?? '',
          couponCode: cart.couponCode,
        ),
      ],
    ),
  );

  Widget _footer(
    BuildContext context,
    CartProvider cart,
    AuthProvider auth,
    _DisplayedPricing displayed,
  ) {
    final pricing = displayed.pricing;
    final customer = auth.currentUser;
    final guest = customer == null;
    final needsPhone = !guest && customer.phone.trim().isEmpty;
    final needsLocation =
        !guest &&
        (cart.selectedLatitude == null || cart.selectedLongitude == null);
    final isCard = _selectedPaymentMethod == 'geidea';

    String? bannerText;
    String? bannerActionLabel;
    Key? bannerActionKey;
    VoidCallback? bannerAction;

    if (_checkoutError case final message?) {
      bannerText = message;
      if (needsPhone ||
          message.contains('هاتف') ||
          message.contains('موبايل')) {
        bannerActionLabel = 'إضافة رقم الهاتف';
        bannerActionKey = const ValueKey('checkout-banner-phone-btn');
        bannerAction = () => _openPhoneQuickSheet(context, auth);
      } else if (needsLocation ||
          message.contains('موقع') ||
          message.contains('الخريطة')) {
        bannerActionLabel = 'إضافة مكان التوصيل';
        bannerActionKey = const ValueKey('checkout-banner-location-btn');
        bannerAction = () => _editCheckoutAddress(cart);
      }
    } else if (needsPhone) {
      bannerText = 'أضف رقم هاتفك للتواصل معك عند التوصيل.';
      bannerActionLabel = 'إضافة رقم الهاتف';
      bannerActionKey = const ValueKey('checkout-banner-phone-btn');
      bannerAction = () => _openPhoneQuickSheet(context, auth);
    } else if (needsLocation) {
      bannerText =
          'حدد موقع التوصيل على الخريطة لحساب رسوم التوصيل حسب المنطقة.';
      bannerActionLabel = 'إضافة مكان التوصيل';
      bannerActionKey = const ValueKey('checkout-banner-location-btn');
      bannerAction = () => _editCheckoutAddress(cart);
    }

    final actionLabel = _isProcessing
        ? (_openingPayment ? 'جارٍ فتح الدفع…' : 'جارٍ مراجعة السعر…')
        : guest
        ? 'تسجيل الدخول للمتابعة'
        : needsPhone
        ? 'أدخل رقم الهاتف لتأكيد الطلب'
        : isCard
        ? 'متابعة الدفع'
        : 'تأكيد وإرسال الطلب';
    final onTap = guest
        ? () => _loginForCart(context)
        : needsPhone
        ? () => _openPhoneQuickSheet(context, auth)
        : needsLocation
        ? () => _editCheckoutAddress(cart)
        : _processCheckout;
    Widget legal(String label, String path) => InkWell(
      onTap: () => Navigator.push(
        context,
        MaterialPageRoute(
          builder: (_) => CustomerLegalScreen(
            initialTab: path == '/privacy' ? 'privacy' : 'terms',
          ),
        ),
      ),
      child: Text(
        label,
        style: _cartText(9, weight: FontWeight.w800, color: AppColors.primary),
      ),
    );
    return SafeArea(
      top: false,
      child: Container(
        padding: const EdgeInsets.fromLTRB(12, 9, 12, 8),
        decoration: const BoxDecoration(
          color: Colors.white,
          border: Border(top: BorderSide(color: _cartEdge)),
        ),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            if (bannerText != null)
              Container(
                width: double.infinity,
                margin: const EdgeInsets.only(bottom: 7),
                padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 7),
                decoration: BoxDecoration(
                  color: AppColors.primaryContainer,
                  borderRadius: BorderRadius.circular(10),
                  border: Border.all(color: const Color(0xFFFED7AA)),
                ),
                child: Semantics(
                  liveRegion: true,
                  child: LayoutBuilder(
                    builder: (context, constraints) {
                      final textScale = MediaQuery.textScalerOf(context).scale(1);
                      final stackVertically =
                          constraints.maxWidth < 330 || textScale > 1.3;
                      final messageRow = Row(
                        mainAxisSize: stackVertically
                            ? MainAxisSize.max
                            : MainAxisSize.min,
                        children: [
                          const Icon(
                            Icons.info_outline_rounded,
                            color: AppColors.primaryDark,
                            size: 16,
                          ),
                          const SizedBox(width: 6),
                          Expanded(
                            child: Text(
                              bannerText!,
                              style: _cartText(11, weight: FontWeight.w700),
                            ),
                          ),
                        ],
                      );
                      if (bannerActionLabel == null || bannerAction == null) {
                        return messageRow;
                      }
                      final actionBtn = FilledButton(
                        key: bannerActionKey,
                        onPressed: _isProcessing ? null : bannerAction,
                        style: FilledButton.styleFrom(
                          minimumSize: const Size(0, 32),
                          padding: const EdgeInsets.symmetric(
                            horizontal: 10,
                            vertical: 4,
                          ),
                          backgroundColor: AppColors.primary,
                          foregroundColor: Colors.white,
                          tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(8),
                          ),
                        ),
                        child: Text(
                          bannerActionLabel,
                          style: GoogleFonts.cairo(
                            fontSize: 10.5,
                            fontWeight: FontWeight.w800,
                          ),
                        ),
                      );
                      if (stackVertically) {
                        return Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            messageRow,
                            const SizedBox(height: 6),
                            Align(
                              alignment: AlignmentDirectional.centerEnd,
                              child: actionBtn,
                            ),
                          ],
                        );
                      }
                      return Row(
                        children: [
                          Expanded(child: messageRow),
                          const SizedBox(width: 8),
                          actionBtn,
                        ],
                      );
                    },
                  ),
                ),
              ),
            Material(
              borderRadius: BorderRadius.circular(12),
              clipBehavior: Clip.antiAlias,
              child: Ink(
                decoration: const BoxDecoration(
                  gradient: LinearGradient(
                    begin: Alignment.centerRight,
                    end: Alignment.centerLeft,
                    colors: [Color(0xFFF04400), Color(0xFFDE7700)],
                  ),
                ),
                child: InkWell(
                  onTap: _isProcessing || _applyingCoupon ? null : onTap,
                  child: Container(
                    constraints: const BoxConstraints(minHeight: 44),
                    padding: const EdgeInsets.symmetric(
                      horizontal: 10,
                      vertical: 8,
                    ),
                    child: Row(
                      children: [
                        Icon(
                          guest
                              ? Icons.person_outline
                              : needsPhone
                              ? Icons.phone_outlined
                              : isCard
                              ? Icons.lock_outline_rounded
                              : Icons.arrow_forward,
                          color: Colors.white,
                          size: 15,
                        ),
                        const SizedBox(width: 6),
                        Expanded(
                          child: Text(
                            actionLabel,
                            style: _cartText(
                              13,
                              weight: FontWeight.w800,
                              color: Colors.white,
                            ),
                          ),
                        ),
                        const SizedBox(width: 6),
                        ConstrainedBox(
                          constraints: const BoxConstraints(maxWidth: 112),
                          child: Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 7,
                              vertical: 3,
                            ),
                            decoration: BoxDecoration(
                              color: Colors.black26,
                              borderRadius: BorderRadius.circular(7),
                            ),
                            child: Column(
                              mainAxisSize: MainAxisSize.min,
                              crossAxisAlignment: CrossAxisAlignment.end,
                              children: [
                                Text(
                                  formatCheckoutMoney(pricing.total),
                                  textAlign: TextAlign.end,
                                  style: _cartText(
                                    11,
                                    weight: FontWeight.w900,
                                    color: Colors.white,
                                  ),
                                ),
                                if (!displayed.deliveryFeeKnown)
                                  Text(
                                    'قبل التوصيل',
                                    textAlign: TextAlign.end,
                                    style: _cartText(9, color: Colors.white),
                                  ),
                              ],
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
            ),
            const SizedBox(height: 5),
            Wrap(
              alignment: WrapAlignment.center,
              spacing: 3,
              children: [
                Text(
                  'بتأكيد الطلب، أنت توافق على',
                  style: _cartText(9, color: AppColors.textSecondary),
                ),
                legal('الشروط والأحكام', '/terms'),
                Text('و', style: _cartText(9, color: AppColors.textSecondary)),
                legal('سياسة الخصوصية', '/privacy'),
              ],
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildCartBody(
    BuildContext context,
    CartProvider cart,
    AuthProvider auth,
  ) {
    final catalog = context.watch<CatalogProvider>();
    final store = catalog.getStoreById(cart.storeId ?? '');
    final storeName = store?.name ?? 'المتجر';
    final displayed = _displayPricing(cart, store);
    final customer = auth.currentUser;
    final needsPhone = customer != null && customer.phone.trim().isEmpty;
    return Scaffold(
      backgroundColor: Colors.white,
      body: Column(
        children: [
          _cartHeader(context, storeName, cart.items.length),
          Expanded(
            child: AbsorbPointer(
              absorbing: _isProcessing,
              child: ListView(
                keyboardDismissBehavior:
                    ScrollViewKeyboardDismissBehavior.onDrag,
                padding: const EdgeInsets.all(12),
                children: [
                  _storeItems(cart, catalog, storeName),
                  const SizedBox(height: 10),
                  if (needsPhone) ...[
                    _customerCard(context, auth, customer),
                    const SizedBox(height: 10),
                  ],
                  _addressCard(context, cart, auth),
                  const SizedBox(height: 10),
                  _paymentCard(),
                  const SizedBox(height: 10),
                  _summary(context, cart, auth, store, displayed),
                ],
              ),
            ),
          ),
          if (MediaQuery.viewInsetsOf(context).bottom == 0)
            _footer(context, cart, auth, displayed),
        ],
      ),
    );
  }
}

class _QuickPhoneSheet extends StatefulWidget {
  const _QuickPhoneSheet({required this.initialPhone, required this.onSave});

  final String initialPhone;
  final Future<void> Function(String normalizedPhone) onSave;

  @override
  State<_QuickPhoneSheet> createState() => _QuickPhoneSheetState();
}

class _QuickPhoneSheetState extends State<_QuickPhoneSheet> {
  static final _egyptianMobile = RegExp(r'^01[0125]\d{8}$');

  late final TextEditingController _controller = TextEditingController(
    text: widget.initialPhone,
  );
  String? _error;
  bool _saving = false;

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  String _normalizePhone(String raw) {
    final buffer = StringBuffer();
    for (final rune in raw.runes) {
      if (rune >= 0x0660 && rune <= 0x0669) {
        buffer.writeCharCode(0x30 + (rune - 0x0660));
      } else if (rune >= 0x06F0 && rune <= 0x06F9) {
        buffer.writeCharCode(0x30 + (rune - 0x06F0));
      } else {
        buffer.writeCharCode(rune);
      }
    }
    var digits = buffer.toString().replaceAll(RegExp(r'[^\d+]'), '');
    if (digits.startsWith('+20')) {
      digits = '0${digits.substring(3)}';
    } else if (digits.startsWith('20') && digits.length == 12) {
      digits = '0${digits.substring(2)}';
    }
    return digits.replaceAll('+', '');
  }

  Future<void> _submit() async {
    if (_saving) return;
    final normalized = _normalizePhone(_controller.text.trim());
    if (!_egyptianMobile.hasMatch(normalized)) {
      setState(() {
        _error = 'أدخل رقم موبايل مصري صحيح (11 رقم يبدأ بـ 01).';
      });
      return;
    }
    FocusManager.instance.primaryFocus?.unfocus();
    setState(() {
      _saving = true;
      _error = null;
    });
    try {
      await widget.onSave(normalized);
      if (mounted) Navigator.of(context).pop(true);
    } catch (_) {
      if (mounted) {
        setState(() {
          _saving = false;
          _error = 'تعذر حفظ رقم الهاتف. تحقق من الاتصال وحاول مرة أخرى.';
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final bottomInset = MediaQuery.viewInsetsOf(context).bottom;
    return Padding(
      padding: EdgeInsets.only(bottom: bottomInset),
      child: Container(
        decoration: const BoxDecoration(
          color: Colors.white,
          borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
        ),
        padding: const EdgeInsets.fromLTRB(20, 16, 20, 20),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(
                    'إضافة رقم الهاتف',
                    style: GoogleFonts.cairo(
                      fontSize: 16,
                      fontWeight: FontWeight.w900,
                      color: AppColors.navy,
                    ),
                  ),
                ),
                IconButton(
                  onPressed: _saving
                      ? null
                      : () => Navigator.of(context).pop(false),
                  icon: const Icon(Icons.close_rounded),
                ),
              ],
            ),
            Text(
              'سيُحفظ الرقم في حسابك للتواصل معك عند التوصيل.',
              style: GoogleFonts.cairo(
                fontSize: 12,
                color: AppColors.textSecondary,
              ),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _controller,
              autofocus: true,
              enabled: !_saving,
              keyboardType: TextInputType.phone,
              textDirection: TextDirection.ltr,
              textAlign: TextAlign.start,
              onChanged: (_) {
                if (_error != null) setState(() => _error = null);
              },
              onSubmitted: (_) => _submit(),
              decoration: InputDecoration(
                hintText: '01xxxxxxxxx',
                prefixIcon: const Icon(Icons.phone_outlined),
                errorText: _error,
                filled: true,
                fillColor: const Color(0xFFF8FAFC),
                border: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(12),
                  borderSide: const BorderSide(color: Color(0xFFE2E8F0)),
                ),
                enabledBorder: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(12),
                  borderSide: const BorderSide(color: Color(0xFFE2E8F0)),
                ),
                focusedBorder: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(12),
                  borderSide: const BorderSide(
                    color: AppColors.primary,
                    width: 1.5,
                  ),
                ),
              ),
            ),
            const SizedBox(height: 14),
            FilledButton(
              key: const ValueKey('checkout-save-phone-btn'),
              onPressed: _saving ? null : _submit,
              style: FilledButton.styleFrom(
                minimumSize: const Size(double.infinity, 46),
                backgroundColor: AppColors.primary,
                foregroundColor: Colors.white,
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(12),
                ),
              ),
              child: _saving
                  ? const SizedBox(
                      width: 20,
                      height: 20,
                      child: CircularProgressIndicator(
                        strokeWidth: 2.2,
                        color: Colors.white,
                      ),
                    )
                  : Text(
                      'حفظ رقم الهاتف',
                      style: GoogleFonts.cairo(
                        fontSize: 13.5,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
            ),
          ],
        ),
      ),
    );
  }
}
