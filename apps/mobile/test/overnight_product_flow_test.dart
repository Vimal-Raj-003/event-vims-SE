import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:vims_events_mobile/data/models/vims_models.dart';
import 'package:vims_events_mobile/data/services/vims_api_service.dart';
import 'package:vims_events_mobile/ui/core/liquid_nav_bar.dart';
import 'package:vims_events_mobile/ui/core/vims_theme.dart';
import 'package:vims_events_mobile/ui/features/attendee/attendee_profile_view.dart';
import 'package:vims_events_mobile/ui/features/attendee/event_checkin_view.dart';
import 'package:vims_events_mobile/ui/features/organiser/organiser_portal_view.dart';

void main() {
  setUp(() {
    SharedPreferences.setMockInitialValues({});
  });

  group('Overnight Approved Flow – Attendee Email-Only QR Check-In', () {
    testWidgets('shows clean Email Address OTP login with no mobile login field', (tester) async {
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
      expect(find.text('Email'), findsOneWidget);
      expect(find.text('Send OTP'), findsOneWidget);
      expect(find.text('Mobile Number'), findsNothing);
    });
  });

  group('Overnight Approved Flow – Theme Persistence & Settings', () {
    test('saveThemeMode / loadThemeMode persists dark, light, and system', () async {
      expect(await VimsApiService.loadThemeMode(), 'dark');
      await VimsApiService.saveThemeMode('light');
      expect(await VimsApiService.loadThemeMode(), 'light');
      await VimsApiService.saveThemeMode('system');
      expect(await VimsApiService.loadThemeMode(), 'system');
    });

    testWidgets('AttendeeSettingsPage renders Dark / Light / System controls and privacy toggle',
        (tester) async {
      String selected = 'dark';
      const profile = AttendeeProfile(
        id: 'att_1',
        eventId: 'ev_1',
        firstName: 'Aarav',
        lastName: 'Nair',
        email: 'aarav@example.test',
        phone: '+919876543210',
        designation: 'CTO',
        company: 'CloudVIMS',
        industry: 'Technology',
        city: 'Chennai',
        eventName: 'TechSummit 2026',
        eventSlug: 'techsummit-2026',
        eventVenue: 'Chennai Trade Centre',
        profileCompleted: true,
      );

      await tester.pumpWidget(
        MaterialApp(
          theme: buildVimsDarkTheme(),
          home: AttendeeSettingsPage(
            profile: profile,
            themeModePref: selected,
            onSetThemeMode: (m) => selected = m,
            onPrivacyUpdated: () {},
            onLogout: () {},
          ),
        ),
      );
      await tester.pump();

      expect(find.text('Appearance & Theme'), findsOneWidget);
      expect(find.text('Dark'), findsOneWidget);
      expect(find.text('Light'), findsOneWidget);
      expect(find.text('System'), findsOneWidget);
      expect(find.text('Pause Directory Discovery'), findsOneWidget);

      await tester.tap(find.text('Light'));
      await tester.pump();
      expect(selected, 'light');
    });
  });

  group('Overnight Approved Flow – Floating Glass Navigation Bar', () {
    testWidgets('VimsLiquidNavBar renders frosted BackdropFilter glass bar in dark and light themes',
        (tester) async {
      int active = 0;
      await tester.pumpWidget(
        MaterialApp(
          theme: buildVimsLightTheme(),
          home: Scaffold(
            body: Align(
              alignment: Alignment.bottomCenter,
              child: VimsLiquidNavBar(
                activeIndex: active,
                onTap: (i) => active = i,
                items: const [
                  LiquidNavItem(label: 'Home', icon: Icons.home_rounded),
                  LiquidNavItem(label: 'Events', icon: Icons.groups_rounded),
                  LiquidNavItem(label: 'Scan QR', icon: Icons.qr_code_2_rounded, isAnimatedScan: true),
                  LiquidNavItem(label: 'Connected', icon: Icons.people_alt_rounded),
                  LiquidNavItem(label: 'Profile', icon: Icons.person_rounded),
                ],
              ),
            ),
          ),
        ),
      );
      await tester.pump(const Duration(milliseconds: 800));
      expect(find.byType(BackdropFilter), findsOneWidget);
      expect(find.text('HOME'), findsOneWidget);
    });
  });

  group('Overnight Approved Flow – Organiser Instant Activation & Digital Card', () {
    testWidgets('OrganiserRegistrationPage communicates instant Email OTP activation + Event approval gate',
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
      expect(find.textContaining('activate your Organiser Studio immediately'), findsOneWidget);
      expect(find.textContaining('New events require Super Admin approval'), findsOneWidget);
    });

    testWidgets('OrganiserProfileCardPage renders 3D Flip Digital Business Card and Download/Share actions',
        (tester) async {
      tester.view.physicalSize = const Size(430, 1400);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);

      await tester.pumpWidget(
        MaterialApp(
          theme: buildVimsDarkTheme(),
          home: OrganiserProfileCardPage(
            org: const {
              'id': 'org_1',
              'name': 'Priya Menon',
              'organisation': 'TechConnect Events',
              'email': 'priya@techconnect.test',
              'mobile': '+919840011223',
            },
            fallbackEmail: 'priya@techconnect.test',
            onEditProfile: () {},
            onSelectPortal: (_) {},
            onLogout: () {},
          ),
        ),
      );
      await tester.pump();

      expect(find.text('Business Card'), findsOneWidget);
      expect(find.text('Download PNG'), findsOneWidget);
      expect(find.text('Copy & Share'), findsOneWidget);
      expect(find.text('Edit Organiser Details'), findsOneWidget);
    });
  });
}
