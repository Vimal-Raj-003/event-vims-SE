import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:vims_events_mobile/data/models/vims_models.dart';
import 'package:vims_events_mobile/ui/core/vims_flash_cards.dart';
import 'package:vims_events_mobile/ui/core/vims_popups.dart';
import 'package:vims_events_mobile/ui/core/vims_sonner.dart';
import 'package:vims_events_mobile/ui/core/vims_theme.dart';

void main() {
  tearDown(() {
    VimsSonner.dismissAll();
  });

  group('VimsSonner & Animated Popups & Flash Cards', () {
    testWidgets('VimsSonner displays stacked floating toasts and dismisses cleanly',
        (tester) async {
      await tester.pumpWidget(
        MaterialApp(
          theme: buildVimsDarkTheme(),
          home: Builder(
            builder: (ctx) => Scaffold(
              body: Column(
                children: [
                  ElevatedButton(
                    onPressed: () => VimsSonner.success(ctx, 'Connected with Priya!'),
                    child: const Text('Show Success'),
                  ),
                  ElevatedButton(
                    onPressed: () => VimsSonner.live(
                      ctx,
                      title: 'Keynote Starting',
                      message: 'Main Hall opens in 5 mins',
                    ),
                    child: const Text('Show Live'),
                  ),
                ],
              ),
            ),
          ),
        ),
      );

      await tester.tap(find.text('Show Success'));
      await tester.pump(const Duration(milliseconds: 120));
      expect(find.text('Connected with Priya!'), findsOneWidget);

      await tester.tap(find.text('Show Live'));
      await tester.pump(const Duration(milliseconds: 120));
      expect(find.text('Keynote Starting'), findsOneWidget);
      expect(find.text('Main Hall opens in 5 mins'), findsOneWidget);

      // Dismiss and flush timers
      VimsSonner.dismissAll();
      await tester.pumpAndSettle();
      expect(find.text('Keynote Starting'), findsNothing);
    });

    testWidgets('showVimsConfirmPopup returns true on confirm', (tester) async {
      bool? result;
      await tester.pumpWidget(
        MaterialApp(
          theme: buildVimsDarkTheme(),
          home: Builder(
            builder: (ctx) => Scaffold(
              body: ElevatedButton(
                onPressed: () async {
                  result = await showVimsConfirmPopup(
                    context: ctx,
                    title: 'Decline Request?',
                    message: 'Your contact details remain private.',
                    confirmLabel: 'Decline',
                    accentColor: VimsColors.rose,
                  );
                },
                child: const Text('Open Popup'),
              ),
            ),
          ),
        ),
      );

      await tester.tap(find.text('Open Popup'));
      await tester.pumpAndSettle();
      expect(find.text('Decline Request?'), findsOneWidget);

      await tester.tap(find.text('Decline'));
      await tester.pumpAndSettle();
      expect(result, isTrue);
    });

    testWidgets('VimsFlipFlashCard flips from front to back on tap', (tester) async {
      await tester.pumpWidget(
        MaterialApp(
          theme: buildVimsDarkTheme(),
          home: const Scaffold(
            body: Center(
              child: VimsFlipFlashCard(
                front: Text('FRONT FACE'),
                back: Text('BACK FACE'),
              ),
            ),
          ),
        ),
      );

      expect(find.text('FRONT FACE'), findsOneWidget);
      expect(find.text('BACK FACE'), findsNothing);

      await tester.tap(find.text('FRONT FACE'));
      await tester.pumpAndSettle();

      expect(find.text('BACK FACE'), findsOneWidget);
      expect(find.text('FRONT FACE'), findsNothing);
    });

    testWidgets('showConnectionFlashCardPopup enforces pre-accept privacy on flip',
        (tester) async {
      const pendingMember = ConnectionSummary(
        id: 'c1',
        peerId: 'p1',
        fullName: 'Arjun Nair',
        designation: 'CTO',
        company: 'Nebula Labs',
        phone: '+91 99999 00000',
        email: 'arjun@nebula.io',
        city: 'Bengaluru',
        industry: 'Software',
        eventName: 'TechSummit 2026',
        status: 'PENDING',
        isIncoming: true,
        isLiveEvent: true,
      );

      await tester.pumpWidget(
        MaterialApp(
          theme: buildVimsDarkTheme(),
          home: Builder(
            builder: (ctx) => Scaffold(
              body: ElevatedButton(
                onPressed: () => showConnectionFlashCardPopup(ctx, pendingMember),
                child: const Text('Pop Card'),
              ),
            ),
          ),
        ),
      );

      await tester.tap(find.text('Pop Card'));
      await tester.pumpAndSettle();
      expect(find.text('Arjun Nair'), findsOneWidget);

      // Flip the card
      await tester.tap(find.text('Arjun Nair'));
      await tester.pumpAndSettle();
      expect(find.text('PRIVACY PROTECTED'), findsOneWidget);
      expect(find.text('+91 99999 00000'), findsNothing);
      expect(find.text('arjun@nebula.io'), findsNothing);
    });
  });
}
