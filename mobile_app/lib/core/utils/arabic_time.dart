/// "3 أصناف", "صنفين", "11 صنف": Arabic counts change their word.
String arabicCount(
  int count, {
  required String one,
  required String two,
  required String few,
  required String many,
}) => switch (count) {
  1 => one,
  2 => two,
  >= 3 && <= 10 => '$count $few',
  _ => '$count $many',
};

/// "منذ 12 دقيقة": how long ago something happened.
String timeAgo(Duration wait) {
  final minutes = wait.inMinutes;
  if (minutes < 1) return 'الآن';
  if (minutes < 60) {
    return 'منذ ${arabicCount(minutes, one: 'دقيقة', two: 'دقيقتين', few: 'دقائق', many: 'دقيقة')}';
  }
  if (wait.inHours < 24) {
    return 'منذ ${arabicCount(wait.inHours, one: 'ساعة', two: 'ساعتين', few: 'ساعات', many: 'ساعة')}';
  }
  return 'منذ ${arabicCount(wait.inDays, one: 'يوم', two: 'يومين', few: 'أيام', many: 'يوم')}';
}
