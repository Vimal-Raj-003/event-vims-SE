import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:vims_events_mobile/ui/core/vims_theme.dart';
import 'package:vims_events_mobile/ui/features/organiser/organiser_portal_view.dart';

void main() {
  setUp(() {
    SharedPreferences.setMockInitialValues({});
  });

  group('Priority 2 Batch 1 – Organiser Registration UI', () {
    testWidgets('Organiser login retains login and exposes Register as Organiser button',
        (tester) async {
      await tester.pumpWidget(
        MaterialApp(
          theme: buildVimsDarkTheme(),
          home: OrganiserPortalView(
            session: null,
            onLoggedIn: (_) {},
            onLogout: () {},
            onSwitchPortal: () {},
          ),
        ),
      );
      await tester.pump();
      expect(find.text('Organiser Portal Login'), findsOneWidget);
      expect(find.text('Log In to Organiser Studio →'), findsOneWidget);
      expect(find.text('Register as Organiser / Sign Up'), findsOneWidget);
    });

    testWidgets('OrganiserRegistrationPage validates required inputs before API call',
        (tester) async {
      tester.view.physicalSize = const Size(430, 1400);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);

      await tester.pumpWidget(
        MaterialApp(
          theme: buildVimsDarkTheme(),
          home: const OrganiserRegistrationPage(),
        ),
      );
      await tester.pump();

      expect(find.text('Register as Organiser'), findsOneWidget);
      expect(find.text('Send Verification OTP →'), findsOneWidget);

      // Tap submit with empty form -> shows full name validation error
      await tester.tap(find.text('Send Verification OTP →'));
      await tester.pump();
      expect(find.textContaining('full name'), findsOneWidget);
    });
  });

  group('Priority 2 Batch 1 – Edit Event UI', () {
    testWidgets('EditEventPage prefills event data and validates invalid edits', (tester) async {
      tester.view.physicalSize = const Size(430, 1400);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);

      final sampleEvent = <String, dynamic>{
        'id': '',
        'name': 'Existing Tech Summit',
        'venue': 'Chennai Trade Centre',
        'description': 'Original description',
        'startAt': '2027-02-10T09:00:00Z',
        'endAt': '2027-02-10T17:00:00Z',
        'expectedCount': 150,
        'registrationUrl': 'https://forms.example.com/summit',
        'status': 'REJECTED',
        'rejectionReason': 'Add clearer venue details',
      };

      await tester.pumpWidget(
        MaterialApp(
          theme: buildVimsDarkTheme(),
          home: EditEventPage(initialEvent: sampleEvent),
        ),
      );
      await tester.pump();

      // Verify prefilled fields & REJECTED resubmit option
      expect(find.text('Existing Tech Summit'), findsWidgets);
      expect(find.text('Chennai Trade Centre'), findsOneWidget);
      expect(find.text('Original description'), findsOneWidget);
      expect(find.text('150'), findsOneWidget);
      expect(find.text('https://forms.example.com/summit'), findsOneWidget);
      expect(find.textContaining('Add clearer venue details'), findsOneWidget);
      expect(find.text('Save Changes'), findsOneWidget);
      expect(find.text('Save & Resubmit for Approval →'), findsOneWidget);

      // Clear event name and attempt save -> client validation blocks
      await tester.enterText(find.widgetWithText(TextField, 'Event Name *'), '');
      await tester.tap(find.text('Save Changes'));
      await tester.pump();
      expect(find.textContaining('Event name must be between 2 and 160'), findsOneWidget);
    });
  });
}
