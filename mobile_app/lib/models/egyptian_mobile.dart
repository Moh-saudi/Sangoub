String latinDigits(String value) =>
    value.replaceAllMapped(RegExp('[٠-٩۰-۹]'), (match) {
      final digit = match[0]!.codeUnitAt(0);
      return (digit - (digit >= 0x6F0 ? 0x6F0 : 0x660)).toString();
    });

String normalizeEgyptianMobile(String value) =>
    latinDigits(value).replaceAll(RegExp(r'[\s-]'), '');

bool isEgyptianMobile(String value) =>
    RegExp(r'^(\+20|0)?1[0125][0-9]{8}$').hasMatch(value);
