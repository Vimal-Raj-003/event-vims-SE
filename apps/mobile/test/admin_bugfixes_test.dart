import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:vims_events_mobile/data/models/vims_models.dart';
import 'package:vims_events_mobile/ui/core/vims_theme.dart';
import 'package:vims_events_mobile/ui/features/admin/admin_portal_view.dart';

void main() {
  testWidgets('BUG-03 & BUG-04: Super Admin shows loading placeholders instead of misleading 0s and crisp light-mode KPI contrast',
      (WidgetTester tester) async {
    tester.view.physicalSize = const Size(1280, 800);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    // Mount initially with null session (simulating async session restore on page reload)
    VimsUserSession? activeSession;
    late StateSetter outerSetState;

    await tester.pumpWidget(
      MaterialApp(
        theme: buildVimsLightTheme(),
        home: StatefulBuilder(
          builder: (context, setState) {
            outerSetState = setState;
            return AdminPortalView(
              session: activeSession,
              onLoggedIn: (_) {},
              onLogout: () {},
              onSwitchPortal: () {},
            );
          },
        ),
      ),
    );

    // While signed out, login screen renders
    expect(find.text('Super Admin Access'), findsOneWidget);

    // Simulate async session restore completing (BUG-03 didUpdateWidget trigger)
    outerSetState(() {
      activeSession = const VimsUserSession(
        token: 'fake-test-token-for-widget-test',
        role: 'super_admin',
        email: 'admin@vims.events',
        name: 'Super Admin',
      );
    });
    await tester.pump();

    // Immediately during initial hydration, KPI cards show '…' (NOT misleading '0's)
    expect(find.text('Platform Governance'), findsOneWidget);
    expect(find.text('ORGANISERS'), findsOneWidget);
    expect(find.text('USERS'), findsOneWidget);
    expect(find.text('…'), findsWidgets);

    // BUG-04: In Light Theme, ORGANISERS and USERS KPI numeral color MUST be VimsColors.navy (NOT Colors.white)
    final loadingNumeralTexts = tester.widgetList<Text>(find.text('…')).where(
      (t) => t.style?.fontSize == 25,
    );
    expect(loadingNumeralTexts.length, 4);
    final colors = loadingNumeralTexts.map((t) => t.style?.color).toList();
    expect(colors.contains(Colors.white), isFalse,
        reason: 'Light-mode KPI numerals must never use Colors.white');
    expect(colors.contains(VimsColors.navy), isTrue,
        reason: 'ORGANISERS and USERS KPI numerals must use VimsColors.navy in light mode');

    // Clean up pending timers/async HTTP calls cleanly (including VimsLiquidNavBar 700ms entrance timer)
    await tester.pump(const Duration(seconds: 1));
    outerSetState(() {
      activeSession = null;
    });
    await tester.pumpAndSettle();
  });

  testWidgets('BUG-05: Non-home tabs use inline non-overlapping Back to Overview button at mobile 390px width',
      (WidgetTester tester) async {
    tester.view.physicalSize = const Size(390, 844);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    VimsUserSession? activeSession = const VimsUserSession(
      token: 'fake-test-token-mobile',
      role: 'super_admin',
      email: 'admin@vims.events',
      name: 'Super Admin',
    );
    late StateSetter outerSetState;

    await tester.pumpWidget(
      MaterialApp(
        theme: buildVimsDarkTheme(),
        home: StatefulBuilder(
          builder: (context, setState) {
            outerSetState = setState;
            return AdminPortalView(
              session: activeSession,
              onLoggedIn: (_) {},
              onLogout: () {},
              onSwitchPortal: () {},
            );
          },
        ),
      ),
    );
    await tester.pump();

    // Tap Organisers tab via bottom nav bar
    await tester.tap(find.byIcon(Icons.groups_rounded));
    await tester.pump();

    // Inline non-floating Back to Overview button is visible and no layout overflow occurred
    expect(find.byKey(const ValueKey('admin-back-to-overview')), findsOneWidget);
    expect(find.text('Back to Overview'), findsOneWidget);
    expect(tester.takeException(), isNull);

    // Tapping Back to Overview returns cleanly to Home tab
    await tester.tap(find.byKey(const ValueKey('admin-back-to-overview')));
    await tester.pump();
    expect(find.text('Platform Governance'), findsOneWidget);

    // Tear down session cleanly so periodic timer & nav entrance timer settle
    await tester.pump(const Duration(seconds: 1));
    outerSetState(() {
      activeSession = null;
    });
    await tester.pumpAndSettle();
  });
}
