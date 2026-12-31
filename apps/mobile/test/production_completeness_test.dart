import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:vims_events_mobile/data/models/vims_models.dart';
import 'package:vims_events_mobile/ui/core/vims_pages.dart';
import 'package:vims_events_mobile/ui/core/vims_theme.dart';

void main() {
  setUp(() {
    SharedPreferences.setMockInitialValues({});
  });

  group('Production Completeness – Saved Contacts & Accepted Member vCard UI', () {
    testWidgets('SavedContactsBookPage renders contacts, search, and Excel/vCard export actions',
        (tester) async {
      tester.view.physicalSize = const Size(460, 1200);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);

      final contacts = [
        ScannedCardDraft(
          dbId: 'sc_1',
          name: 'Ananya Rao',
          company: 'Vertex Cloud',
          phone: '+91 98400 77889',
          email: 'ananya@vertexcloud.in',
          address: 'Guindy, Chennai',
        ),
        ScannedCardDraft(
          dbId: 'sc_2',
          name: 'Vikram Patel',
          company: 'Nova Robotics',
          phone: '+91 98400 11220',
          email: 'vikram@novarobotics.in',
          address: 'Whitefield, Bengaluru',
        ),
      ];

      await tester.pumpWidget(
        MaterialApp(
          theme: buildVimsDarkTheme(),
          home: SavedContactsBookPage(initialContactsForTest: contacts),
        ),
      );
      await tester.pump();

      expect(find.text('My Saved Contacts'), findsOneWidget);
      expect(find.text('Ananya Rao (Vertex Cloud)'), findsOneWidget);
      expect(find.text('Vikram Patel (Nova Robotics)'), findsOneWidget);
      expect(find.text('Export Excel'), findsOneWidget);
      expect(find.text('Save to Phone (.vcf)'), findsOneWidget);

      await tester.enterText(find.byType(TextField), 'Vertex');
      await tester.pump();
      expect(find.text('Ananya Rao (Vertex Cloud)'), findsOneWidget);
      expect(find.text('Vikram Patel (Nova Robotics)'), findsNothing);
    });

    testWidgets('VimsMemberProfilePage hides vCard & private info before acceptance, unlocks after',
        (tester) async {
      tester.view.physicalSize = const Size(460, 1400);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);

      await tester.pumpWidget(
        MaterialApp(
          theme: buildVimsDarkTheme(),
          home: const VimsMemberProfilePage(
            fullName: 'Sanjay Verma',
            initials: 'SV',
            designation: 'CEO',
            company: 'Horizon AI',
            phone: '+919900011223',
            email: 'sanjay@horizon.ai',
            connectionStatus: 'NONE',
            peerId: 'att_99',
          ),
        ),
      );
      await tester.pump();
      expect(find.text('Horizon AI'), findsWidgets);
      expect(find.text('+919900011223'), findsNothing);
      expect(find.text('Download Contact Card (.vcf)'), findsNothing);
      expect(find.text('Start Private Chat'), findsNothing);

      await tester.pumpWidget(
        MaterialApp(
          theme: buildVimsDarkTheme(),
          home: const VimsMemberProfilePage(
            fullName: 'Sanjay Verma',
            initials: 'SV',
            designation: 'CEO',
            company: 'Horizon AI',
            phone: '+919900011223',
            email: 'sanjay@horizon.ai',
            connectionStatus: 'ACCEPTED',
            peerId: 'att_99',
          ),
        ),
      );
      await tester.pump();
      expect(find.text('+919900011223'), findsOneWidget);
      expect(find.text('sanjay@horizon.ai'), findsOneWidget);
      expect(find.text('Start Private Chat'), findsOneWidget);
      expect(find.text('Download Contact Card (.vcf)'), findsOneWidget);
    });
  });
}
