import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:vims_events_mobile/data/services/vims_api_service.dart';
import 'package:vims_events_mobile/ui/core/vims_theme.dart';
import 'package:vims_events_mobile/ui/features/admin/admin_portal_view.dart';

void main() {
  setUp(() {
    SharedPreferences.setMockInitialValues({});
  });

  group('Priority 2 Batch 2 – Organiser Applications API & UI', () {
    test('rejectAdminOrganiserApplication rejects empty or short (<3 char) reasons', () async {
      expect(
        () => VimsApiService.rejectAdminOrganiserApplication('oa_test', reason: ''),
        throwsA(isA<Exception>()),
      );
      expect(
        () => VimsApiService.rejectAdminOrganiserApplication('oa_test', reason: 'no'),
        throwsA(isA<Exception>()),
      );
    });

    testWidgets(
        'AdminOrganiserApplicationDetailPage renders details, enforces >=3 char rejection reason, and requires confirmation',
        (tester) async {
      tester.view.physicalSize = const Size(430, 1400);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);

      String? rejectedReason;
      bool approvedCalled = false;

      final sampleApp = <String, dynamic>{
        'id': 'oa_sample_1',
        'contactName': 'Priya Nair',
        'organisation': 'Summit Bridge Pvt Ltd',
        'contactEmail': 'priya@summitbridge.in',
        'contactMobile': '+91 98400 11223',
        'website': 'https://summitbridge.in',
        'description': 'Hosting annual B2B manufacturing summits.',
        'status': 'PENDING',
        'createdAt': '2026-12-30T10:00:00Z',
      };

      await tester.pumpWidget(
        MaterialApp(
          theme: buildVimsDarkTheme(),
          home: AdminOrganiserApplicationDetailPage(
            application: sampleApp,
            formattedDate: '30 Dec 2026 · 10:00',
            onApprove: () async {
              approvedCalled = true;
              return true;
            },
            onReject: (reason) async {
              rejectedReason = reason;
              return true;
            },
          ),
        ),
      );
      await tester.pump();

      expect(find.text('Priya Nair'), findsOneWidget);
      expect(find.text('Summit Bridge Pvt Ltd'), findsWidgets);
      expect(find.text('priya@summitbridge.in'), findsOneWidget);
      expect(find.text('+91 98400 11223'), findsOneWidget);
      expect(find.text('Approve Application'), findsOneWidget);
      expect(find.text('Reject Application'), findsOneWidget);

      // Reveal rejection input and test <3 char validation
      await tester.tap(find.text('Reject Application'));
      await tester.pump();
      await tester.enterText(find.byType(TextField), 'no');
      await tester.tap(find.text('Submit Rejection'));
      await tester.pump();
      expect(find.textContaining('at least 3 characters'), findsOneWidget);
      expect(rejectedReason, isNull);

      // Enter valid reason -> shows confirmation dialog -> confirm calls callback
      await tester.enterText(find.byType(TextField), 'Missing GST verification');
      await tester.tap(find.text('Submit Rejection'));
      await tester.pumpAndSettle();
      expect(find.text('Confirm Application Rejection?'), findsOneWidget);
      await tester.tap(find.text('Confirm Reject'));
      await tester.pumpAndSettle();
      expect(rejectedReason, 'Missing GST verification');
      expect(approvedCalled, isFalse);
    });

    testWidgets('Processed organiser application hides approve/reject actions', (tester) async {
      tester.view.physicalSize = const Size(430, 1400);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);

      final rejectedApp = <String, dynamic>{
        'id': 'oa_sample_2',
        'contactName': 'Arjun Rao',
        'organisation': 'Apex Expo',
        'contactEmail': 'arjun@apexexpo.in',
        'contactMobile': '+91 98400 55443',
        'status': 'REJECTED',
        'rejectionReason': 'Incomplete company details',
      };

      await tester.pumpWidget(
        MaterialApp(
          theme: buildVimsDarkTheme(),
          home: AdminOrganiserApplicationDetailPage(
            application: rejectedApp,
            formattedDate: '30 Dec 2026 · 10:00',
            onApprove: () async => true,
            onReject: (_) async => true,
          ),
        ),
      );
      await tester.pump();

      expect(find.text('REJECTED'), findsOneWidget);
      expect(find.text('Incomplete company details'), findsOneWidget);
      expect(find.text('Approve Application'), findsNothing);
      expect(find.text('Reject Application'), findsNothing);
    });
  });

  group('Priority 2 Batch 2 – Users Management & Self-Block Protection UI', () {
    testWidgets('AdminUserDetailPage displays user roles/info and triggers Suspend/Block actions',
        (tester) async {
      tester.view.physicalSize = const Size(430, 1400);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);

      final triggered = <String>[];
      final sampleUser = <String, dynamic>{
        'id': 'usr_sample_1',
        'fullName': 'Karthik Subramanian',
        'email': 'karthik@example.com',
        'mobile': '+91 98401 00099',
        'status': 'ACTIVE',
        'emailVerified': true,
        'capabilities': {'attendee': true, 'organiser': false, 'admin': false},
        'eventsAttended': 3,
        'eventsOwned': 0,
      };

      await tester.pumpWidget(
        MaterialApp(
          theme: buildVimsDarkTheme(),
          home: AdminUserDetailPage(
            user: sampleUser,
            isCurrentAdmin: false,
            joinedLabel: '25 Dec 2026 · 09:30',
            lastLoginLabel: '30 Dec 2026 · 14:10',
            onChangeStatus: (st) async {
              triggered.add(st);
              return false;
            },
          ),
        ),
      );
      await tester.pump();

      expect(find.text('Karthik Subramanian'), findsOneWidget);
      expect(find.text('ATTENDEE'), findsOneWidget);
      expect(find.text('ACTIVE'), findsOneWidget);
      expect(find.text('Verified'), findsOneWidget);
      expect(find.text('Suspend Account'), findsOneWidget);
      expect(find.text('Block Account'), findsOneWidget);

      await tester.tap(find.text('Suspend Account'));
      await tester.pump();
      await tester.tap(find.text('Block Account'));
      await tester.pump();
      expect(triggered, ['SUSPENDED', 'BLOCKED']);
    });

    testWidgets('AdminUserDetailPage disables block/suspend on current Super Admin own account',
        (tester) async {
      tester.view.physicalSize = const Size(430, 1400);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);

      final adminUser = <String, dynamic>{
        'id': 'usr_admin_1',
        'fullName': 'VIMS Super Admin',
        'email': 'admin@vims.events',
        'status': 'ACTIVE',
        'emailVerified': true,
        'capabilities': {'attendee': true, 'organiser': true, 'admin': true},
      };

      await tester.pumpWidget(
        MaterialApp(
          theme: buildVimsDarkTheme(),
          home: AdminUserDetailPage(
            user: adminUser,
            isCurrentAdmin: true,
            joinedLabel: '01 Dec 2026 · 00:00',
            lastLoginLabel: '30 Dec 2026 · 15:00',
            onChangeStatus: (_) async => true,
          ),
        ),
      );
      await tester.pump();

      expect(find.text('YOUR ACCOUNT'), findsOneWidget);
      expect(find.text('Self-Block / Suspend Disabled'), findsOneWidget);
      expect(find.text('Block Account'), findsNothing);
      expect(find.text('Suspend Account'), findsNothing);
    });
  });
}
