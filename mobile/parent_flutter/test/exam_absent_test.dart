import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ribath_parent/models/parent_models.dart';
import 'package:ribath_parent/screens/tabs/exams_tab.dart';
import 'package:ribath_parent/services/api_client.dart';
import 'package:ribath_parent/services/parent_repository.dart';
import 'package:ribath_parent/services/push_notification_service.dart';
import 'package:ribath_parent/storage/local_cache_db.dart';

void main() {
  testWidgets('ExamsTab renders ABSENT badge instead of 0.0 / max for absent subjects',
      (WidgetTester tester) async {
    final repo = ParentRepository(
      apiClient: ApiClient(),
      cacheDb: LocalCacheDb(),
      pushService: PushNotificationService(),
    );

    repo.examsData = [
      ExamRecord.fromJson({
        'id': 'exam-1',
        'title': 'Annual Exam',
        'department': 'School',
        'total_obtained': 26,
        'total_max': 60,
        'percentage': 43.3,
        'grade': 'F',
        'subjects': [
          {
            'subject_id': 'sub-math',
            'subject': 'Mathematics',
            'marks_obtained': 0,
            'max_marks': 30,
            'min_marks': 10,
            'is_absent': true,
            'percentage': 0,
          },
          {
            'subject_id': 'sub-eng',
            'subject': 'English',
            'marks_obtained': 26,
            'max_marks': 30,
            'min_marks': 10,
            'is_absent': false,
            'percentage': 87,
          },
        ],
      }),
    ];

    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: ExamsTab(repository: repo),
        ),
      ),
    );

    await tester.pumpAndSettle();

    expect(find.text('Annual Exam'), findsOneWidget);
    expect(find.text('Mathematics'), findsOneWidget);
    expect(find.text('ABSENT'), findsOneWidget);
    expect(find.text('0.0 / 30'), findsNothing);
    expect(find.text('26.0 / 30'), findsOneWidget);
    expect(find.textContaining('1 ABSENT'), findsOneWidget);
  });
}
