import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:vims_events_mobile/data/models/vims_models.dart';
import 'package:vims_events_mobile/ui/core/vims_theme.dart';
import 'package:vims_events_mobile/ui/features/attendee/attendee_connect_view.dart';
import 'package:vims_events_mobile/ui/features/attendee/attendee_connected_view.dart';

void main() {
  setUp(() {
    SharedPreferences.setMockInitialValues({});
  });

  group('Priority 2 Batch 3 – Attendee Connection Requests & Privacy UI', () {
    testWidgets(
        'Incoming request shows Name/Company/Designation only, confirms Decline, and never says Connected',
        (tester) async {
      tester.view.physicalSize = const Size(430, 1400);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);

      final calls = <String>[];
      final incomingReq = const ConnectionSummary(
        id: 'conn_in_1',
        peerId: 'att_peer_1',
        fullName: 'Meera Krishnan',
        designation: 'VP Engineering',
        company: 'Solaris Systems',
        phone: '+919999900001',
        email: 'meera@solaris.test',
        eventName: 'VIMS TechSummit 2026',
        status: 'PENDING',
        isIncoming: true,
        isLiveEvent: true,
      );

      await tester.pumpWidget(
        MaterialApp(
          theme: buildVimsDarkTheme(),
          home: Scaffold(
            body: AttendeeConnectedView(
              initialConnectionsForTest: [incomingReq],
              respondOverrideForTest: (id, action) async {
                calls.add('$id:$action');
              },
            ),
          ),
        ),
      );
      await tester.pump();

      // Incoming tab is auto-selected; Name, Company, Designation shown; private phone/email hidden
      expect(find.text('Meera Krishnan'), findsOneWidget);
      expect(find.text('VP Engineering · Solaris Systems'), findsOneWidget);
      expect(find.textContaining('+919999900001'), findsNothing);
      expect(find.textContaining('meera@solaris.test'), findsNothing);
      expect(find.text('Accept'), findsOneWidget);
      expect(find.text('Decline'), findsOneWidget);

      // Tap Decline -> confirmation dialog appears
      await tester.tap(find.text('Decline'));
      await tester.pumpAndSettle();
      expect(find.text('Decline Connection Request?'), findsOneWidget);

      await tester.tap(find.text('Decline Request'));
      await tester.pumpAndSettle();

      expect(calls, ['conn_in_1:decline']);
      expect(find.text('Declined connection request from Meera Krishnan.'), findsOneWidget);
      expect(find.textContaining('Connected with Meera Krishnan'), findsNothing);
    });

    testWidgets('Incoming Accept shows Connected confirmation and outgoing Sent allows Withdraw',
        (tester) async {
      tester.view.physicalSize = const Size(430, 1400);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);

      final calls = <String>[];
      final items = const [
        ConnectionSummary(
          id: 'conn_in_2',
          peerId: 'att_peer_2',
          fullName: 'Rohan Mehta',
          designation: 'CTO',
          company: 'CloudGrid',
          phone: '+919999900002',
          email: 'rohan@cloudgrid.test',
          eventName: 'VIMS TechSummit 2026',
          status: 'PENDING',
          isIncoming: true,
          isLiveEvent: true,
        ),
        ConnectionSummary(
          id: 'conn_out_1',
          peerId: 'att_peer_3',
          fullName: 'Divya Iyer',
          designation: 'Founder',
          company: 'FinEdge',
          phone: '',
          email: '',
          eventName: 'VIMS TechSummit 2026',
          status: 'PENDING',
          isIncoming: false,
          isLiveEvent: true,
        ),
      ];

      await tester.pumpWidget(
        MaterialApp(
          theme: buildVimsDarkTheme(),
          home: Scaffold(
            body: AttendeeConnectedView(
              initialConnectionsForTest: items,
              respondOverrideForTest: (id, action) async {
                calls.add('$id:$action');
              },
            ),
          ),
        ),
      );
      await tester.pump();

      // Accept incoming request
      await tester.tap(find.text('Accept'));
      await tester.pumpAndSettle();
      expect(calls, ['conn_in_2:accept']);
      expect(find.text('Connected with Rohan Mehta!'), findsOneWidget);

      // Switch to Sent tab and withdraw outgoing request
      await tester.tap(find.text('Sent (1)'));
      await tester.pumpAndSettle();
      expect(find.text('Divya Iyer'), findsOneWidget);
      expect(find.text('Withdraw'), findsOneWidget);

      await tester.tap(find.text('Withdraw'));
      await tester.pumpAndSettle();
      expect(find.text('Withdraw Connection Request?'), findsOneWidget);
      await tester.tap(find.text('Withdraw Request'));
      await tester.pumpAndSettle();

      expect(calls, ['conn_in_2:accept', 'conn_out_1:withdraw']);
      expect(find.text('Withdrew connection request to Divya Iyer.'), findsOneWidget);
    });
  });

  group('Priority 2 Batch 3 – Public Event Discovery & Registration UI', () {
    testWidgets('PublicEventDetailPage renders event info and registers eligible attendee once',
        (tester) async {
      tester.view.physicalSize = const Size(430, 1400);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);

      int registerCount = 0;
      const ev = PublicEventSummary(
        id: 'ev_disc_1',
        slug: 'chennai-ai-2027',
        name: 'Chennai AI & Founders Summit 2027',
        description: 'Executive networking forum for AI founders and enterprise leaders.',
        startAt: '2027-01-20T09:00:00Z',
        endAt: '2027-01-20T17:00:00Z',
        venue: 'Chennai Trade Centre',
        status: 'PUBLISHED',
        organiserName: 'VIMS Organiser',
        organisation: 'TechConnect Events',
        attendeeCount: 40,
        capacity: 100,
        spotsRemaining: 60,
        isFull: false,
      );

      await tester.pumpWidget(
        MaterialApp(
          theme: buildVimsDarkTheme(),
          home: PublicEventDetailPage(
            event: ev,
            isRegistered: false,
            isAuthenticated: true,
            onRegister: () async {
              registerCount++;
              return true;
            },
          ),
        ),
      );
      await tester.pump();

      expect(find.text('Chennai AI & Founders Summit 2027'), findsOneWidget);
      expect(find.text('Chennai Trade Centre'), findsOneWidget);
      expect(find.textContaining('60 of 100 spots available'), findsOneWidget);
      expect(find.text('Register for Event →'), findsOneWidget);

      await tester.tap(find.text('Register for Event →'));
      await tester.pumpAndSettle();

      expect(registerCount, 1);
      expect(find.text('ALREADY REGISTERED'), findsOneWidget);
      expect(find.text('Open Event Community →'), findsOneWidget);
      expect(find.text('Register for Event →'), findsNothing);
    });

    testWidgets('PublicEventDetailPage blocks registration when event is full', (tester) async {
      tester.view.physicalSize = const Size(430, 1400);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);

      const fullEv = PublicEventSummary(
        id: 'ev_disc_full',
        slug: 'full-summit-2027',
        name: 'Full Capacity Summit',
        description: 'Sold out event.',
        startAt: '2027-02-15T09:00:00Z',
        endAt: '2027-02-15T17:00:00Z',
        venue: 'ITC Grand Chola',
        status: 'PUBLISHED',
        organiserName: 'VIMS Organiser',
        organisation: 'TechConnect Events',
        attendeeCount: 50,
        capacity: 50,
        spotsRemaining: 0,
        isFull: true,
      );

      await tester.pumpWidget(
        MaterialApp(
          theme: buildVimsDarkTheme(),
          home: const PublicEventDetailPage(
            event: fullEv,
            isRegistered: false,
            isAuthenticated: true,
          ),
        ),
      );
      await tester.pump();

      expect(find.text('EVENT FULL'), findsOneWidget);
      expect(find.text('Registration Full'), findsOneWidget);
      expect(find.text('Register for Event →'), findsNothing);
    });
  });
}
