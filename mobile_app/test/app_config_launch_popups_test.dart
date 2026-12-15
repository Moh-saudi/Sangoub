import 'package:flutter_test/flutter_test.dart';
import 'package:sangoub_customer_app/providers/app_config_provider.dart';

Map<String, dynamic> _popup(
  String id, {
  int priority = 0,
  Map<String, dynamic>? audience,
  bool enabled = true,
  Duration endsIn = const Duration(days: 1),
}) => {
  'id': id,
  'title': id,
  'priority': priority,
  'enabled': enabled,
  'imageUrl': 'https://example.test/$id.webp',
  'targetType': 'offers',
  'targetId': '',
  'frequency': 'once',
  'startsAt': DateTime.now()
      .toUtc()
      .subtract(const Duration(hours: 1))
      .toIso8601String(),
  'endsAt': DateTime.now().toUtc().add(endsIn).toIso8601String(),
  'audience': ?audience,
};

Future<AppConfigProvider> _config(
  Map<String, dynamic> content, {
  Future<Object?> Function(Map<String, dynamic> params)? loadPopups,
}) async {
  final config = AppConfigProvider(
    loadContent: () async => content,
    loadPopups: loadPopups,
  );
  await config.refresh();
  return config;
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  test('the server picks the popups and sends the delivery location', () async {
    Map<String, dynamic>? sent;
    final config = await _config(
      {'launchPopups': []},
      loadPopups: (params) async {
        sent = params;
        return [
          _popup('gov'),
          _popup('off', enabled: false),
          _popup('ended', endsIn: const Duration(hours: -1)),
        ];
      },
    );
    final popups = await config.launchPopupsForMe(
      latitude: 30.01,
      longitude: 31.75,
      location: ' وزارة الصحة ',
    );
    expect(popups.map((popup) => popup['id']), ['gov']);
    expect(sent, {'p_lat': 30.01, 'p_lng': 31.75, 'p_location': 'وزارة الصحة'});
  });

  test('without the server only popups for everyone show', () async {
    final config = await _config({
      'launchPopups': [
        _popup('everyone-low', priority: 1),
        _popup('new-customers', priority: 9, audience: {'segment': 'new'}),
        _popup(
          'gov-only',
          priority: 9,
          audience: {
            'segment': 'all',
            'zoneIds': ['gov-district'],
          },
        ),
        _popup(
          'everyone-high',
          priority: 5,
          audience: {'segment': 'all', 'zoneIds': [], 'locationText': ''},
        ),
      ],
    }, loadPopups: (_) async => throw Exception('offline'));
    final popups = await config.launchPopupsForMe();
    expect(popups.map((popup) => popup['id']), [
      'everyone-high',
      'everyone-low',
    ]);
  });

  test('the single popup of the first version still shows', () async {
    final config = await _config({
      'launchPopup': _popup('legacy'),
    }, loadPopups: (_) async => 'not a list');
    expect((await config.launchPopupsForMe()).map((popup) => popup['id']), [
      'legacy',
    ]);
  });

  test('popup events reach the database and never throw', () async {
    final sent = <String>[];
    final config = AppConfigProvider(
      loadContent: () async => {'launchPopups': []},
      sendPopupEvent: (id, event) async {
        sent.add('$id:$event');
        if (event == 'tap') throw Exception('offline');
      },
    );
    await config.recordLaunchPopupEvent('welcome', 'view');
    await config.recordLaunchPopupEvent('welcome', 'tap');
    expect(sent, ['welcome:view', 'welcome:tap']);
  });

  test('each content read moves the revision on', () async {
    final config = await _config({'launchPopups': []});
    final before = config.contentRevision;
    await config.refresh();
    expect(config.contentRevision, before + 1);
  });
}
