import 'supabase_service.dart';

/// The courier's own account details: what the customer and the store see,
/// and the vehicle they deliver with. Saved to the courier's profile row;
/// the database lets a courier change only these fields.
class CourierProfile {
  const CourierProfile({
    this.fullName = '',
    this.phone = '',
    this.email = '',
    this.avatarUrl,
    this.vehicleType = 'motorcycle',
    this.vehicleRecorded = true,
    this.vehiclePlate = '',
    this.vehicleMake = '',
    this.vehicleModel = '',
    this.hasThermalBox = false,
    this.hasThermalBackpack = false,
    this.courierStatus = '',
    this.storeId,
  });

  factory CourierProfile.fromRow(Map<String, dynamic> row) {
    String text(String key) => '${row[key] ?? ''}'.trim();
    final avatar = text('avatar_url');
    return CourierProfile(
      fullName: text('full_name'),
      phone: text('phone'),
      email: text('email'),
      avatarUrl: avatar.isEmpty ? null : avatar,
      vehicleType: vehicleNames.containsKey(text('vehicle_type'))
          ? text('vehicle_type')
          : 'motorcycle',
      vehicleRecorded: vehicleNames.containsKey(text('vehicle_type')),
      vehiclePlate: text('vehicle_plate'),
      vehicleMake: text('vehicle_make'),
      vehicleModel: text('vehicle_model'),
      hasThermalBox: row['has_thermal_box'] == true,
      hasThermalBackpack: row['has_thermal_backpack'] == true,
      courierStatus: text('courier_status'),
      storeId: text('store_id').isEmpty ? null : text('store_id'),
    );
  }

  static const vehicleNames = <String, String>{
    'motorcycle': 'موتوسيكل',
    'car': 'سيارة',
    'auto': 'سكوتر أو تروسيكل',
    'bicycle': 'دراجة',
  };

  static const columns =
      'full_name,phone,email,avatar_url,vehicle_type,vehicle_plate,'
      'vehicle_make,vehicle_model,has_thermal_box,has_thermal_backpack,'
      'courier_status,store_id';

  final String fullName;
  final String phone;
  final String email;
  final String? avatarUrl;
  final String vehicleType;

  /// False when no vehicle was chosen yet and the default is shown.
  final bool vehicleRecorded;
  final String vehiclePlate;
  final String vehicleMake;
  final String vehicleModel;
  final bool hasThermalBox;
  final bool hasThermalBackpack;
  final String courierStatus;

  /// Set when the courier works for one store: that store's orders reach
  /// them directly and nearby requests from other stores do not.
  final String? storeId;

  String get vehicleName => vehicleNames[vehicleType] ?? 'موتوسيكل';
  bool get approved => courierStatus == 'active';
  bool get storeCourier => storeId != null;

  /// The fields a courier may change, as the profile row names them.
  Map<String, dynamic> toUpdate() => {
    'full_name': fullName.trim(),
    'phone': phone.trim(),
    'avatar_url': avatarUrl,
    'vehicle_type': vehicleType,
    'vehicle_plate': vehiclePlate.trim(),
    'vehicle_make': vehicleMake.trim(),
    'vehicle_model': vehicleModel.trim(),
    'has_thermal_box': hasThermalBox,
    'has_thermal_backpack': hasThermalBackpack,
  };

  CourierProfile copyWith({
    String? fullName,
    String? phone,
    String? avatarUrl,
    String? vehicleType,
    String? vehiclePlate,
    String? vehicleMake,
    String? vehicleModel,
    bool? hasThermalBox,
    bool? hasThermalBackpack,
  }) => CourierProfile(
    fullName: fullName ?? this.fullName,
    phone: phone ?? this.phone,
    email: email,
    avatarUrl: avatarUrl ?? this.avatarUrl,
    vehicleType: vehicleType ?? this.vehicleType,
    vehiclePlate: vehiclePlate ?? this.vehiclePlate,
    vehicleMake: vehicleMake ?? this.vehicleMake,
    vehicleModel: vehicleModel ?? this.vehicleModel,
    hasThermalBox: hasThermalBox ?? this.hasThermalBox,
    hasThermalBackpack: hasThermalBackpack ?? this.hasThermalBackpack,
    courierStatus: courierStatus,
    storeId: storeId,
  );
}

/// What the administration recorded about the courier. The courier reads it
/// and asks the administration to change it. An empty text means missing.
class CourierRecord {
  const CourierRecord({
    this.storeName = '',
    this.offDuty = false,
    this.nationalId = '',
    this.emergencyPhone = '',
    this.currentAddress = '',
    this.idCardAddress = '',
    this.drivingLicenseNumber = '',
    this.licenseIssueDate = '',
    this.licenseExpiryDate = '',
    this.vehicleYear = '',
    this.drugTestStatus = '',
    this.drugTestDate = '',
    this.criminalRecordStatus = '',
    this.criminalRecordDate = '',
  });

  factory CourierRecord.fromMap(Map<String, dynamic> map) {
    String text(String key) => '${map[key] ?? ''}'.trim();
    return CourierRecord(
      storeName: text('storeName'),
      offDuty: map['offDuty'] == true,
      nationalId: text('nationalId'),
      emergencyPhone: text('emergencyPhone'),
      currentAddress: text('currentAddress'),
      idCardAddress: text('idCardAddress'),
      drivingLicenseNumber: text('drivingLicenseNumber'),
      licenseIssueDate: text('licenseIssueDate'),
      licenseExpiryDate: text('licenseExpiryDate'),
      vehicleYear: text('vehicleYear'),
      drugTestStatus: text('drugTestStatus'),
      drugTestDate: text('drugTestDate'),
      criminalRecordStatus: text('criminalRecordStatus'),
      criminalRecordDate: text('criminalRecordDate'),
    );
  }

  static const _checks = {
    'passed': 'سليم',
    'failed': 'غير مجتاز',
    'pending': 'قيد الفحص',
  };

  final String storeName;
  final bool offDuty;
  final String nationalId;
  final String emergencyPhone;
  final String currentAddress;
  final String idCardAddress;
  final String drivingLicenseNumber;
  final String licenseIssueDate;
  final String licenseExpiryDate;
  final String vehicleYear;
  final String drugTestStatus;
  final String drugTestDate;
  final String criminalRecordStatus;
  final String criminalRecordDate;

  String get drugTest => _checks[drugTestStatus] ?? '';
  String get criminalRecord => _checks[criminalRecordStatus] ?? '';
}

/// Reads and saves the signed-in courier's profile.
class CourierProfileStore {
  const CourierProfileStore();

  Future<CourierProfile?> load() async {
    final service = SupabaseService();
    final uid = service.client.auth.currentUser?.id;
    if (uid == null) return null;
    final row = await service.client
        .from('profiles')
        .select(CourierProfile.columns)
        .eq('id', uid)
        .maybeSingle();
    return row == null ? null : CourierProfile.fromRow(row);
  }

  Future<void> save(CourierProfile profile) async {
    final service = SupabaseService();
    final uid = service.client.auth.currentUser?.id;
    if (uid == null) throw StateError('انتهت جلسة الدخول.');
    await service.updateProfile(uid, profile.toUpdate());
  }
}
