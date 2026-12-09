import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ribath_parent/models/parent_models.dart';
import 'package:ribath_parent/screens/discipline_screen.dart';
import 'package:ribath_parent/screens/finance_screen.dart';
import 'package:ribath_parent/screens/more_hub_screen.dart';
import 'package:ribath_parent/screens/parent_shell.dart';
import 'package:ribath_parent/screens/tabs/leaves_tab.dart';
import 'package:ribath_parent/services/api_client.dart';
import 'package:ribath_parent/services/parent_repository.dart';
import 'package:ribath_parent/services/push_notification_service.dart';
import 'package:ribath_parent/services/realtime_service.dart';
import 'package:ribath_parent/storage/local_cache_db.dart';
import 'package:ribath_parent/widgets/status_widgets.dart';

ParentRepository _createRepo() {
  final apiClient = ApiClient();
  final repo = ParentRepository(
    apiClient: apiClient,
    cacheDb: LocalCacheDb(),
    pushService: PushNotificationService(),
  );
  repo.children = [
    ChildSummary(
      admNo: 'R399',
      name: 'MUHAMMED SABEEH',
      standard: '6th',
      hifzStandard: 'Hifz A',
    ),
  ];
  repo.selectedStudentId = 'R399';
  return repo;
}

void main() {
  test('LeaveRecord, FinanceSectionData, DisciplineSectionData, and HomeSectionData parse cleanly', () {
    final onTime = LeaveRecord.fromJson({
      'id': 'l-1',
      'leave_type': 'out-campus',
      'category_kind': 'outside',
      'status': 'returned',
      'return_status': 'normal',
      'reason': 'Function Leave',
      'start_datetime': '2026-08-06T10:30:00Z',
      'end_datetime': '2026-08-07T11:00:00Z',
      'actual_return_datetime': '2026-08-07T10:38:00Z',
    });
    expect(onTime.isReturnedOnTime, isTrue);
    expect(onTime.isLateReturn, isFalse);
    expect(onTime.statusLabel, 'RETURNED');

    final late = LeaveRecord.fromJson({
      'id': 'l-2',
      'leave_type': 'out-campus',
      'category_kind': 'outside',
      'status': 'returned',
      'return_status': 'late',
    });
    expect(late.isReturnedOnTime, isFalse);
    expect(late.isLateReturn, isTrue);
    expect(late.statusLabel, 'RETURNED (LATE)');

    final changesReq = LeaveRecord.fromJson({
      'id': 'l-3',
      'leave_type': 'out-campus',
      'status': 'pending',
      'review_state': 'changes_requested',
      'review_note': 'Return before 5 PM',
      'can_edit': true,
      'can_cancel': true,
    });
    expect(changesReq.isChangesRequested, isTrue);
    expect(changesReq.canEdit, isTrue);
    expect(changesReq.canCancel, isTrue);
    expect(changesReq.statusLabel, 'CHANGES REQUESTED');

    final home = HomeSectionData.fromJson({
      'leave_days': {'total': 2, 'outside': 2, 'on_campus': 0, 'institutional': 0},
      'pending_leaves_count': 1,
      'finance_summary': {
        'total_fees': 12000,
        'total_paid': 9000,
        'total_due': 3000,
        'open_count': 2,
      },
      'discipline_summary': {
        'total_count': 1,
        'unread_count': 1,
        'active_count': 1,
      },
      'exams': [],
    });
    expect(home.pendingLeavesCount, 1);
    expect(home.financeSummary.totalDue, 3000);
    expect(home.disciplineSummary.unreadCount, 1);
  });

  testWidgets('LeavesTab renders on-time RETURNED pill in green (#218A50) and shows Edit/Cancel on pending leaves',
      (WidgetTester tester) async {
    final repo = _createRepo();
    repo.leavesData = LeavesSectionData(
      leaveDays: 2,
      outsideLeaves: 2,
      onCampusLeaves: 0,
      institutionalLeaves: 0,
      leaveStatus: const LeaveStatusInfo(),
      history: [
        LeaveRecord.fromJson({
          'id': 'l-ontime',
          'leave_type': 'out-campus',
          'category_kind': 'outside',
          'status': 'returned',
          'return_status': 'normal',
          'reason': 'Function Leave',
          'actual_return_datetime': '2026-08-07T10:38:00Z',
        }),
        LeaveRecord.fromJson({
          'id': 'l-late',
          'leave_type': 'out-campus',
          'category_kind': 'outside',
          'status': 'returned',
          'return_status': 'late',
          'reason': 'Late Return Leave',
          'actual_return_datetime': '2026-08-16T21:47:00Z',
        }),
        LeaveRecord.fromJson({
          'id': 'l-pending',
          'leave_type': 'out-campus',
          'category_kind': 'outside',
          'status': 'pending',
          'review_state': 'changes_requested',
          'review_note': 'Update expected return to 5 PM',
          'reason': 'Medical Visit',
          'can_edit': true,
          'can_cancel': true,
        }),
      ],
    );

    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: LeavesTab(repository: repo),
        ),
      ),
    );
    await tester.pumpAndSettle();

    final returnedText = tester.widget<Text>(find.text('RETURNED'));
    expect(returnedText.style?.color, const Color(0xFF218A50));

    final lateText = tester.widget<Text>(find.text('RETURNED (LATE)'));
    expect(lateText.style?.color, const Color(0xFFDC2626));

    await tester.scrollUntilVisible(
      find.text('Mentor note: Update expected return to 5 PM'),
      250,
      scrollable: find.byType(Scrollable).first,
    );
    await tester.pumpAndSettle();

    expect(find.text('Mentor note: Update expected return to 5 PM'), findsOneWidget);
    expect(find.text('Update & Resubmit'), findsOneWidget);
    expect(find.text('Cancel'), findsOneWidget);
  });

  testWidgets('MoreHubScreen, FinanceScreen, DisciplineScreen, and Shell More button render cleanly',
      (WidgetTester tester) async {
    final repo = _createRepo();
    repo.homeData = HomeSectionData.fromJson({
      'leave_days': {'total': 1, 'outside': 1, 'on_campus': 0, 'institutional': 0},
      'pending_leaves_count': 1,
      'finance_summary': {
        'total_fees': 8000,
        'total_paid': 5000,
        'total_due': 3000,
        'open_count': 1,
      },
      'discipline_summary': {
        'total_count': 1,
        'unread_count': 1,
        'active_count': 1,
      },
      'exams': [],
    });
    repo.financeData = FinanceSectionData.fromJson({
      'summary': {
        'total_fees': 8000,
        'total_paid': 5000,
        'total_due': 3000,
        'open_count': 1,
      },
      'obligations': [
        {
          'id': 'o1',
          'type': 'monthly_fee',
          'category_name': 'Tuition Fee',
          'description': 'December Tuition',
          'amount': 3000,
          'paid_amount': 0,
          'balance': 3000,
          'status': 'open',
        },
      ],
      'payments': [
        {
          'id': 'p1',
          'amount': 5000,
          'allocated_amount': 5000,
          'unapplied_amount': 0,
          'method': 'upi',
          'receipt_number': 'RCPT-2026-11',
          'date': '2026-11-30T18:30:00.000Z',
          'allocations': [
            {'id': 'a1', 'description': 'November Tuition', 'amount': 5000},
          ],
        },
        {
          'id': 'p2',
          'amount': 80400,
          'allocated_amount': 80400,
          'unapplied_amount': 0,
          'method': 'split',
          'receipt_number': 'RQ-2612-0009',
          'written_receipt_number': '6801/137',
          'fee_receipt_number': 6801,
          'fee_receipt_book_number': 137,
          'date': '2026-12-02',
          'splits': [
            {'id': 's1', 'method': 'bank', 'account_name': 'Trust Bank', 'amount': 50000},
            {'id': 's2', 'method': 'cash', 'amount': 30400},
          ],
          'allocations': [
            {'id': 'a2', 'description': 'Monthly Fee Jun-Oct 2026', 'amount': 80400},
          ],
        },
      ],
    });
    repo.disciplineData = DisciplineSectionData.fromJson({
      'summary': {'total_count': 1, 'unread_count': 1, 'active_count': 1},
      'incidents': [
        {
          'id': 'inc1',
          'reference_no': 'INC-2026-009',
          'severity': 'minor',
          'status': 'action_assigned',
          'category_name': 'Conduct',
          'offence_name': 'Late arrival after break',
          'short_description': 'Returned 15 minutes late to class.',
          'parent_notification_status': 'message_sent',
          'needs_acknowledgement': true,
          'actions': [
            {
              'id': 'act1',
              'action_type': 'Mentor meeting',
              'instructions': 'Evening counselling with mentor',
              'status': 'not_started',
            },
          ],
          'evidence': [],
        },
      ],
    });

    repo.lastSyncedAt = DateTime.now();

    // 1. ParentShell AppBar contains 3-dot More button + hides cache/sync text + shows Pending Fee banner on Home
    await tester.pumpWidget(
      MaterialApp(
        home: ParentShell(
          repository: repo,
          apiClient: repo.apiClient,
          pushService: PushNotificationService(),
          realtimeService: RealtimeService(apiClient: repo.apiClient),
          onSignedOut: () {},
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.byIcon(Icons.more_vert_rounded), findsOneWidget);
    expect(find.textContaining('Instant offline cache ready'), findsNothing);
    expect(find.textContaining('Fee Payment Pending • ₹3,000'), findsOneWidget);
    await tester.scrollUntilVisible(
      find.text('Fees Balance'),
      250,
      scrollable: find.byType(Scrollable).first,
    );
    await tester.pumpAndSettle();
    expect(find.text('Fees Balance'), findsOneWidget);
    expect(find.text('Discipline'), findsOneWidget);

    // 2. MoreHubScreen shows only Finance & Discipline (no Leaves or Profile rows)
    await tester.pumpWidget(
      MaterialApp(
        home: MoreHubScreen(
          repository: repo,
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('Finance & Fees'), findsOneWidget);
    expect(find.text('DUE'), findsOneWidget);
    expect(find.text('Disciplinary Notices'), findsOneWidget);
    expect(find.text('ACTION REQUIRED'), findsOneWidget);
    expect(find.text('Leaves & Approvals'), findsNothing);
    expect(find.text('Student Profile & Settings'), findsNothing);

    // 2b. GradeVisualStyle assigns distinct colors per grade and red for FAIL
    final fStyle = GradeVisualStyle.resolve('F');
    final aPlusPlus = GradeVisualStyle.resolve('A++');
    final aStyle = GradeVisualStyle.resolve('A');
    final bStyle = GradeVisualStyle.resolve('B');
    final cStyle = GradeVisualStyle.resolve('C');
    expect(fStyle.isFail, isTrue);
    expect(fStyle.fg, const Color(0xFFDC2626));
    expect(aPlusPlus.fg, isNot(equals(bStyle.fg)));
    expect(aStyle.fg, isNot(equals(bStyle.fg)));
    expect(bStyle.fg, isNot(equals(cStyle.fg)));

    // 3. FinanceScreen shows read-only fees and receipts
    await tester.pumpWidget(
      MaterialApp(
        home: FinanceScreen(repository: repo),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('December Tuition'), findsOneWidget);
    await tester.tap(find.text('Receipts (2)'));
    await tester.pumpAndSettle();
    expect(find.text('Receipt #RCPT-2026-11'), findsOneWidget);
    expect(find.textContaining('01 Dec 2026'), findsOneWidget);
    expect(find.textContaining('Fee Receipt #6801 • Book #137'), findsOneWidget);
    expect(find.textContaining('Trust Bank'), findsOneWidget);

    await tester.tap(find.textContaining('Fee Receipt #6801'));
    await tester.pumpAndSettle();
    expect(find.text('Official Payment Receipt'), findsOneWidget);
    expect(find.text('#6801 (Book #137)'), findsOneWidget);
    await tester.tap(find.byIcon(Icons.close_rounded));
    await tester.pumpAndSettle();

    // 4. DisciplineScreen renders shared incident + Acknowledge button
    await tester.pumpWidget(
      MaterialApp(
        home: DisciplineScreen(repository: repo),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('Late arrival after break'), findsOneWidget);
    expect(find.text('Mentor meeting'), findsOneWidget);
    expect(find.text('Acknowledge Notice'), findsOneWidget);
  });
}
