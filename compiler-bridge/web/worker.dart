import 'dart:js_interop';
import 'dart:js_interop_unsafe';

import 'package:tunhub_compiler_bridge/bridge.dart';

@JS()
external set onmessage(JSFunction listener);

@JS()
external void postMessage(JSAny? response);

void main() {
  onmessage = (JSObject event) {
    final request = event['data'].dartify() as Map;
    postMessage(preview(request.cast<String, Object?>()).jsify());
  }.toJS;
}
