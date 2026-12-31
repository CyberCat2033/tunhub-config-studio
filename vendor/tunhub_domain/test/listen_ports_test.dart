import 'package:test/test.dart';
import 'package:tunhub_domain/tunhub_domain.dart';

void main() {
  group('listenAddressesOverlap', () {
    test('treats :: (canonical or expanded) on either side as dual-stack', () {
      for (final any6 in ['::', '0:0::0', '0000:0000:0000:0000::0']) {
        for (final other in [
          '0.0.0.0',
          '127.0.0.1',
          '203.0.113.10',
          '::1',
          '2001:db8::1',
          '::',
        ]) {
          expect(
            listenAddressesOverlap(any6, other),
            isTrue,
            reason: 'held=$any6 wanted=$other',
          );
          expect(
            listenAddressesOverlap(other, any6),
            isTrue,
            reason: 'held=$other wanted=$any6',
          );
        }
      }
    });

    test('distinguishes non-wildcard cross-family and distinct addresses', () {
      expect(listenAddressesOverlap('0.0.0.0', '2001:db8::1'), isFalse);
      expect(listenAddressesOverlap('2001:db8::1', '0.0.0.0'), isFalse);
      expect(listenAddressesOverlap('127.0.0.1', '::1'), isFalse);
      expect(listenAddressesOverlap('127.0.0.1', '127.0.0.2'), isFalse);
      expect(listenAddressesOverlap('::1', '2001:db8::1'), isFalse);
      expect(listenAddressesOverlap('0.0.0.0', '127.0.0.1'), isTrue);
      expect(listenAddressesOverlap('127.0.0.1', '0.0.0.0'), isTrue);
      expect(listenAddressesOverlap('*', '127.0.0.1'), isTrue);
      expect(listenAddressesOverlap('127.0.0.1', '*'), isTrue);
      expect(listenAddressesOverlap('not-an-ip', '127.0.0.1'), isTrue);
    });
  });
}
