import 'package:flutter_test/flutter_test.dart';
import 'package:vims_events_mobile/data/services/vims_excel_export.dart';

void main() {
  group('M-02 Excel Formula Injection Protection', () {
    test('neutralises all dangerous formula and control prefixes', () {
      final cases = <String, String>{
        "=CMD|' /C calc'!A0": "'=CMD|' /C calc'!A0",
        '=HYPERLINK("https://evil.test","Click")':
            '\'=HYPERLINK("https://evil.test","Click")',
        '+1+1': "'+1+1",
        '+91 98765 43210': "'+91 98765 43210",
        '-2+3+cmd|\' /C calc\'!A0': "'-2+3+cmd|' /C calc'!A0",
        '@SUM(1+1)': "'@SUM(1+1)",
        '\t=1+1': "'\t=1+1",
        '\r=1+1': "'\r=1+1",
        '  =1+1': "'  =1+1",
        ' \t@SUM(A1:A2)': "' \t@SUM(A1:A2)",
      };

      cases.forEach((input, expected) {
        expect(sanitizeExcelCell(input), equals(expected), reason: 'Input: $input');
      });
    });

    test('preserves normal values, empty strings, and standalone hyphen placeholder', () {
      for (final safe in [
        '',
        '-',
        'Priya Sharma',
        'Acme Tech Pvt. Ltd.',
        'priya@acmetech.com',
        '9876543210',
        'VP - Engineering',
        'Chennai, Tamil Nadu',
      ]) {
        expect(sanitizeExcelCell(safe), equals(safe), reason: 'Safe input: $safe');
      }
    });

    test('buildFilteredPeopleExcelHtml neutralises hostile fields and HTML tags', () {
      final html = buildFilteredPeopleExcelHtml([
        {
          'fullName': '=CMD|" /C calc"!A0',
          'company': '@SUM(1+1)',
          'designation': '-2+3',
          'industry': '+1+2',
          'email': '\t=evil@test.com',
          'phone': '+91 98765 43210',
          'city': '\r=1+1',
          'eventName': 'TechSummit 2026',
        },
        {
          'fullName': 'Priya Sharma',
          'company': 'Acme Tech',
          'designation': 'Founder',
          'industry': 'Software',
          'email': 'priya@acme.com',
          'phone': '9876543210',
          'city': 'Chennai',
          'eventName': 'TechSummit 2026',
        },
      ]);

      expect(html, contains('&#39;=CMD|&quot; /C calc&quot;!A0'));
      expect(html, contains('&#39;@SUM(1+1)'));
      expect(html, contains('&#39;-2+3'));
      expect(html, contains('&#39;+1+2'));
      expect(html, contains('&#39;\t=evil@test.com'));
      expect(html, contains('&#39;+91 98765 43210'));
      expect(html, contains('&#39;\r=1+1'));
      // Normal values preserved without leading quote
      expect(html, contains('>Priya Sharma<'));
      expect(html, contains('>Acme Tech<'));
      expect(html, contains('>TechSummit 2026<'));
    });

    test('buildEventQrsExcelHtml neutralises formula injection in event fields', () {
      final html = buildEventQrsExcelHtml(
        [
          {
            'name': '=HYPERLINK("https://evil.test")',
            'status': 'PUBLISHED',
            'venue': '+Grand Hall',
            'slug': 'summit-2026',
          },
        ],
        origin: 'https://events.vimsenterprise.com',
      );

      expect(html, contains('&#39;=HYPERLINK(&quot;https://evil.test&quot;)'));
      expect(html, contains('&#39;+Grand Hall'));
      expect(html, contains('>PUBLISHED<'));
      // M-05: Must embed self-hosted local QR data URI and NEVER call external api.qrserver.com
      expect(html, contains('src="data:image/svg+xml;base64,'));
      expect(html, isNot(contains('api.qrserver.com')));
    });

    test('M-05 buildLocalQrSvgDataUri generates valid local SVG QR code without external URLs', () {
      final uri = buildLocalQrSvgDataUri('https://events.vimsenterprise.com/?portal=attendee&event=summit-2026');
      expect(uri, startsWith('data:image/svg+xml;base64,'));
      expect(uri.length, greaterThan(100));
    });
  });
}
