import 'dart:math';

final _hex32 = RegExp(r'^[a-f0-9]{32}$');
final _hex64 = RegExp(r'^[a-f0-9]{64}$');

/// Generates a random 32-character lowercase hexadecimal identifier (16 bytes).
String newHex32Id([Random? random]) {
  final r = random ?? Random.secure();
  return hexEncode(List.generate(16, (_) => r.nextInt(256)));
}

/// Encodes [bytes] as lowercase hexadecimal (two characters per byte).
String hexEncode(List<int> bytes) {
  final out = StringBuffer();
  for (final byte in bytes) {
    out.write((byte & 0xff).toRadixString(16).padLeft(2, '0'));
  }
  return out.toString();
}

/// Whether [value] is a 32-character lowercase hexadecimal string.
bool isHex32(String value) => _hex32.hasMatch(value);

/// Whether [value] is a 64-character lowercase hexadecimal string.
bool isHex64(String value) => _hex64.hasMatch(value);
