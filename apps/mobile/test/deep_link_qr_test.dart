import 'package:flutter_test/flutter_test.dart';
import 'package:vims_events_mobile/data/services/browser_helper.dart';

void main() {
  group('Native Event QR Deep Link Parsing', () {
    test('extracts slug from HTTPS production & tunnel Event QR URLs', () {
      expect(
        extractEventSlugFromUrl('https://vims.events/e/vims-tech-ai-summit-2026'),
        'vims-tech-ai-summit-2026',
      );
      expect(
        extractEventSlugFromUrl('https://demo-tunnel.trycloudflare.com/e/test-1-hzq2feln'),
        'test-1-hzq2feln',
      );
      expect(
        extractEventSlugFromUrl('https://vims.events/e/chennai-mixer/checkin'),
        'chennai-mixer',
      );
    });

    test('extracts slug from query parameter and custom app URI schemes', () {
      expect(
        extractEventSlugFromUrl('https://vims.events/?event=summit-2026'),
        'summit-2026',
      );
      expect(
        extractEventSlugFromUrl('vimsevents://e/summit-2026'),
        'summit-2026',
      );
      expect(
        extractEventSlugFromUrl('vconnect://e/summit-2026'),
        'summit-2026',
      );
    });

    test('returns null for unrelated or empty URLs', () {
      expect(extractEventSlugFromUrl(''), isNull);
      expect(extractEventSlugFromUrl('https://vims.events/'), isNull);
      expect(extractEventSlugFromUrl('https://example.com/about'), isNull);
    });
  });
}
