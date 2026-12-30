import 'package:flutter_test/flutter_test.dart';
import 'package:vims_events_mobile/main.dart';

void main() {
  testWidgets('VIMS Events Flutter app mounts cleanly', (WidgetTester tester) async {
    await tester.pumpWidget(const VimsEventsFlutterApp());
    await tester.pump();
    expect(find.textContaining('VIMS'), findsWidgets);
  });
}
