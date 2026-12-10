import 'supabase_service.dart';

class SavedCustomerAddress {
  SavedCustomerAddress.fromRow(Map<String, dynamic> row)
    : id = row['id'] as String,
      title = row['title'] as String? ?? '',
      address = row['full_address'] as String? ?? '',
      details = row['details'] as String? ?? '',
      coordinates = row['coordinates'] as Map?,
      isDefault = row['is_default'] == true;

  final String id;
  final String title;
  final String address;
  final String details;
  final bool isDefault;
  final Map? coordinates;

  double? get latitude => _coordinate('latitude', 'lat');
  double? get longitude => _coordinate('longitude', 'lng');

  double? _coordinate(String name, String alias) =>
      double.tryParse('${coordinates?[name] ?? coordinates?[alias]}');
}

class CustomerAddressBook {
  Future<List<SavedCustomerAddress>> load(String owner) async {
    final rows = await SupabaseService().client
        .from('customer_addresses')
        .select('id,title,full_address,details,coordinates,is_default')
        .eq('customer_id', owner)
        .order('is_default', ascending: false)
        .order('created_at', ascending: false);
    return rows.map(SavedCustomerAddress.fromRow).toList();
  }

  Future<SavedCustomerAddress?> write(
    String action, {
    String? id,
    Map<String, Object?>? address,
  }) async {
    final row = await SupabaseService().client.rpc(
      'manage_customer_address',
      params: {'p_action': action, 'p_address_id': id, 'p_address': address},
    );
    if (row is! Map<String, dynamic> || row['id'] == null) return null;
    return SavedCustomerAddress.fromRow(row);
  }
}
