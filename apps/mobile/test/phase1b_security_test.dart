import 'dart:typed_data';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:vims_events_mobile/data/services/vims_api_service.dart';
import 'package:vims_events_mobile/ui/features/attendee/event_checkin_view.dart';
import 'package:vims_events_mobile/ui/core/vims_theme.dart';

void main() {
  setUp(() {
    SharedPreferences.setMockInitialValues({});
  });

  group('Phase 1B – WebSocket JWT URL integration', () {
    test('rejects missing or blank token', () {
      expect(VimsApiService.buildAuthenticatedWsUri('http://127.0.0.1:3003/api/v1', null), isNull);
      expect(VimsApiService.buildAuthenticatedWsUri('http://127.0.0.1:3003/api/v1', '   '), isNull);
    });

    test('builds ws:// and wss:// URLs with JWT token query param', () {
      final httpWs = VimsApiService.buildAuthenticatedWsUri(
        'http://127.0.0.1:3003/api/v1',
        'hdr.pay.sig',
      );
      expect(httpWs, isNotNull);
      expect(httpWs!.scheme, 'ws');
      expect(httpWs.host, '127.0.0.1');
      expect(httpWs.port, 3003);
      expect(httpWs.path, '/ws');
      expect(httpWs.queryParameters['token'], 'hdr.pay.sig');

      final httpsWs = VimsApiService.buildAuthenticatedWsUri(
        'https://se.vimsenterprise.com/api/v1',
        'jwt.token.val',
      );
      expect(httpsWs, isNotNull);
      expect(httpsWs!.scheme, 'wss');
      expect(httpsWs.host, 'se.vimsenterprise.com');
      expect(httpsWs.path, '/ws');
      expect(httpsWs.queryParameters['token'], 'jwt.token.val');
    });
  });

  group('Phase 1B – Authenticated OCR guard', () {
    test('scanVisitingCard fails fast when user is not signed in', () async {
      expect(
        () => VimsApiService.scanVisitingCard(Uint8List.fromList([0xFF, 0xD8, 0xFF]), 'card.jpg'),
        throwsA(
          predicate<Exception>(
            (e) => e.toString().contains('Please sign in first'),
          ),
        ),
      );
    });
  });

  group('Phase 1B – Admin rejection reason client validation', () {
    test('reviewAdminEvent rejects empty or < 3 character reason', () async {
      expect(
        () => VimsApiService.reviewAdminEvent('evt_demo', 'reject', reason: ''),
        throwsA(predicate<Exception>((e) => e.toString().contains('at least 3 characters'))),
      );
      expect(
        () => VimsApiService.reviewAdminEvent('evt_demo', 'reject', reason: '  no '),
        throwsA(predicate<Exception>((e) => e.toString().contains('at least 3 characters'))),
      );
    });
  });

  group('Phase 1B – EventCheckInView widget safety', () {
    testWidgets('mounts check-in screen cleanly with email/mobile prompt', (tester) async {
      await tester.pumpWidget(
        MaterialApp(
          theme: buildVimsDarkTheme(),
          home: Scaffold(
            body: EventCheckInView(
              initialSlug: 'techsummit-2026-demo',
              onAuthenticated: (_) {},
              onSwitchPortal: () {},
            ),
          ),
        ),
      );
      await tester.pump();
      expect(find.text('Enter Email'), findsOneWidget);
      expect(find.text('Send OTP'), findsOneWidget);
    });
  });
}
