import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ribath_parent/models/parent_models.dart';
import 'package:ribath_parent/screens/parent_shell.dart';
import 'package:ribath_parent/services/api_client.dart';
import 'package:ribath_parent/services/parent_repository.dart';
import 'package:ribath_parent/services/push_notification_service.dart';
import 'package:ribath_parent/services/realtime_service.dart';
import 'package:ribath_parent/storage/local_cache_db.dart';

void main() {
  testWidgets(
      'ParentBottomNavigation stays compact pill bar and animates tabs without overflow',
      (WidgetTester tester) async {
    tester.view.physicalSize = const Size(360, 800);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(() {
      tester.view.resetPhysicalSize();
      tester.view.resetDevicePixelRatio();
    });

    int selectedIndex = 0;
    await tester.pumpWidget(
      MaterialApp(
        home: StatefulBuilder(
          builder: (context, setState) {
            return Scaffold(
              body: const SizedBox.expand(
                key: ValueKey('page-body'),
                child: Center(child: Text('Body Content')),
              ),
              bottomNavigationBar: ParentBottomNavigation(
                selectedIndex: selectedIndex,
                onSelected: (idx) => setState(() => selectedIndex = idx),
              ),
            );
          },
        ),
      ),
    );

    final navBox = tester.renderObject<RenderBox>(
      find.byType(ParentBottomNavigation),
    );
    final bodyBox = tester.renderObject<RenderBox>(
      find.byKey(const ValueKey('page-body')),
    );

    // Must remain a compact bottom bar, never filling the screen height.
    expect(navBox.size.height, lessThan(100));
    expect(navBox.size.height, greaterThanOrEqualTo(62));
    expect(bodyBox.size.height, greaterThan(680));

    // Only active tab shows its text label.
    expect(find.text('Home'), findsOneWidget);
    expect(find.text('Attendance'), findsNothing);
    expect(find.text('Hifz'), findsNothing);
    expect(find.text('Exams'), findsNothing);
    expect(find.text('Leaves'), findsNothing);

    // Tap through all tabs including longest label ("Attendance") and pump mid-animation frames.
    const labels = ['Home', 'Attendance', 'Hifz', 'Exams', 'Leaves'];
    const icons = [
      Icons.home_outlined,
      Icons.fact_check_outlined,
      Icons.auto_stories_outlined,
      Icons.school_outlined,
      Icons.event_note_outlined,
    ];

    for (var i = 1; i < labels.length; i++) {
      await tester.tap(find.byIcon(icons[i]));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 60));
      await tester.pump(const Duration(milliseconds: 120));
      await tester.pumpAndSettle();

      expect(tester.takeException(), isNull);
      expect(selectedIndex, i);
      expect(find.text(labels[i]), findsOneWidget);
      for (var j = 0; j < labels.length; j++) {
        if (j != i) {
          expect(find.text(labels[j]), findsNothing);
        }
      }
    }

    // Switching back from Home after Attendance ensures shrinking works smoothly too.
    await tester.tap(find.byIcon(Icons.fact_check_outlined));
    await tester.pumpAndSettle();
    await tester.tap(find.byIcon(Icons.home_outlined));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 50));
    await tester.pumpAndSettle();
    expect(tester.takeException(), isNull);
    expect(find.text('Home'), findsOneWidget);
  });

  testWidgets('ParentBottomNavigation stays compact floating pill on tablet width',
      (WidgetTester tester) async {
    tester.view.physicalSize = const Size(1024, 768);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(() {
      tester.view.resetPhysicalSize();
      tester.view.resetDevicePixelRatio();
    });

    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: const SizedBox.expand(
            key: ValueKey('tablet-body'),
          ),
          bottomNavigationBar: ParentBottomNavigation(
            selectedIndex: 1,
            onSelected: (_) {},
          ),
        ),
      ),
    );

    final navBox = tester.renderObject<RenderBox>(
      find.byType(ParentBottomNavigation),
    );
    expect(navBox.size.height, lessThan(100));
    expect(find.text('Attendance'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets('ParentBottomNavigation fits small 320px phone width cleanly',
      (WidgetTester tester) async {
    tester.view.physicalSize = const Size(320, 640);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(() {
      tester.view.resetPhysicalSize();
      tester.view.resetDevicePixelRatio();
    });

    int idx = 1;
    await tester.pumpWidget(
      MaterialApp(
        home: StatefulBuilder(
          builder: (context, setState) => Scaffold(
            body: const SizedBox.expand(),
            bottomNavigationBar: ParentBottomNavigation(
              selectedIndex: idx,
              onSelected: (next) => setState(() => idx = next),
            ),
          ),
        ),
      ),
    );

    expect(find.text('Attendance'), findsOneWidget);
    await tester.tap(find.byIcon(Icons.home_outlined));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 16));
    await tester.pump(const Duration(milliseconds: 80));
    await tester.pumpAndSettle();
    expect(tester.takeException(), isNull);
    expect(find.text('Home'), findsOneWidget);
  });

  testWidgets(
      'ParentShell shows full Ribathul Quran logo header and extends body behind floating nav bar',
      (WidgetTester tester) async {
    tester.view.physicalSize = const Size(360, 800);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(() {
      tester.view.resetPhysicalSize();
      tester.view.resetDevicePixelRatio();
    });

    final apiClient = ApiClient();
    final repo = ParentRepository(
      apiClient: apiClient,
      cacheDb: LocalCacheDb(),
      pushService: PushNotificationService(),
    );
    repo.children = [
      ChildSummary(
        admNo: 'R399',
        name: 'MUHAMMED SABEEH VERY LONG NAME',
      ),
    ];
    repo.selectedStudentId = 'R399';

    await tester.pumpWidget(
      MaterialApp(
        home: ParentShell(
          repository: repo,
          apiClient: apiClient,
          pushService: PushNotificationService(),
          realtimeService: RealtimeService(apiClient: apiClient),
          onSignedOut: () {},
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(tester.takeException(), isNull);
    // AppBar shows full brand text and logo rather than truncated student name.
    expect(find.text('Ribathul Quran'), findsOneWidget);
    expect(
      find.descendant(
        of: find.byType(AppBar),
        matching: find.byType(Image),
      ),
      findsOneWidget,
    );
    expect(
      find.descendant(
        of: find.byType(AppBar),
        matching: find.textContaining('MUHAMMED SABEEH'),
      ),
      findsNothing,
    );

    // Body extends behind floating bottom nav bar so side & under edges show scrolling content.
    final scaffold = tester.widget<Scaffold>(find.byType(Scaffold));
    expect(scaffold.extendBody, isTrue);

    final navBox = tester.renderObject<RenderBox>(
      find.byType(ParentBottomNavigation),
    );
    expect(navBox.size.height, lessThan(80));
  });
}
