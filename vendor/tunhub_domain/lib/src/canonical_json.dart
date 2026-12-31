import 'dart:convert';

/// A canonical ordering for nested mappings; list order remains semantic.
Object? canonicalValue(Object? value) {
  if (value is Map) {
    final keys = [
      for (final key in value.keys)
        if (key is String)
          key
        else
          throw const FormatException('canonical_json_key'),
    ]..sort();
    return {for (final key in keys) key: canonicalValue(value[key])};
  }
  if (value is List) return value.map(canonicalValue).toList();
  return value;
}

String canonicalJson(Object? value) => jsonEncode(canonicalValue(value));
