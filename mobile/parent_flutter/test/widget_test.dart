import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ribath_parent/models/parent_models.dart';
import 'package:ribath_parent/screens/login_screen.dart';
import 'package:ribath_parent/utils/hifz_formatter.dart';
import 'package:ribath_parent/widgets/badge_widgets.dart';
import 'package:ribath_parent/widgets/leave_widgets.dart';
import 'package:ribath_parent/widgets/status_widgets.dart';

void main() {
  test('ChildSummary, Profile DOB, Attendance, and Hifz JSON parsing', () {
    final child = ChildSummary.fromJson({
      'adm_no': 'R263',
      'name': 'AADIL ABDUL AZEEZ',
      'standard': '10th',
      'is_hafiz': true,
      'completed_juz': 30,
    });
    expect(child.admNo, 'R263');
    expect(child.isHafiz, true);

    final profile = StudentProfileData.fromJson({
      'adm_no': 'R263',
      'name': 'AADIL ABDUL AZEEZ',
      'standard': '10th',
      'dob': '2011-07-15T18:30:00.000Z',
      'is_hafiz': true,
      'hifz_mentor': 'Hafiz Naeem Adany Kuttur',
    });
    expect(profile.formattedDob, '16 Jul 2011');

    final hifz = HifzSectionData.fromJson({
      'hifz_report': {
        'month': '2026-12',
        'is_hafiz': true,
        'summary': {
          'new_pages': 0,
          'recent_pages': 0,
          'recent_days': 0,
          'juz_revision': 0,
          'new_revision': 3.5,
          'old_revision': 6.0,
          'total_recited': 9.5,
          'completed_juz': 30,
        },
        'weekly': [
          {
            'week': 1,
            'summary': {'new_revision': 2.0, 'old_revision': 4.0},
            'days': [
              {
                'date': '2026-12-01',
                'day': 'Tue',
                'new_verses': [],
                'recent_revision': [],
                'juz_revision': [],
                'new_revision': ['Juz 5 Full'],
                'old_revision': ['Juz 2 1st Half'],
                'recorded_by': ['Usthad'],
              }
            ],
          }
        ],
      },
      'reports': const [],
    });
    expect(hifz.isHafiz, true);
    expect(hifz.newRevision, 3.5);
    expect(hifz.oldRevision, 6.0);
    expect(hifz.hafizRevisionDays, 1);
    expect(hifz.weekly.first.newRevision, 2.0);
  });

  test('Arabic Hifz entry formatter converts Surahs, Juz, and Pages', () {
    expect(formatWeeklyHifzEntry('Al-Hijr 1-15'), 'الحجر ١ - ١٥');
    expect(formatWeeklyHifzEntry('Juz 3 Half 1'), 'جزء ٣ نصف ١');
    expect(formatWeeklyHifzEntry('Juz 3 1st Half'), 'جزء ٣ نصف ١');
    expect(formatWeeklyHifzEntry('Juz 5 Full'), 'جزء ٥ كامل');
    expect(formatWeeklyHifzEntry('Pages 10-12'), 'ص ١٠ - ١٢');
  });

  test('LeavesSectionData, LeaveStatusInfo and resolveMediaUrl parse accurately', () {
    final section = LeavesSectionData.fromJson({
      'leave_days': {'outside': 1, 'on_campus': 2, 'institutional': 0},
      'leave_status': {
        'campus_status': 'outside',
        'is_outside': true,
        'is_on_campus_leave': false,
        'active_leave': {
          'id': 'lv-1',
          'leave_type': 'out-campus',
          'category_kind': 'outside',
          'status': 'outside',
          'reason': 'Function Leave',
          'reason_category': 'Function Leave',
          'companion_name': 'FATHER',
          'companion_relationship': 'Father',
          'start_datetime': '2026-12-05T06:11:00.000Z',
          'end_datetime': '2026-12-06T06:11:00.000Z',
        },
      },
      'leaves': [
        {
          'id': 'lv-1',
          'leave_type': 'out-campus',
          'status': 'outside',
          'reason_category': 'Function Leave',
          'start_datetime': '2026-12-05T06:11:00.000Z',
        },
        {
          'id': 'lv-2',
          'leave_type': 'on-campus',
          'status': 'approved',
          'reason_category': 'Medical Leave',
          'start_datetime': '2026-12-04T04:30:00.000Z',
        },
      ],
    });

    expect(section.leaveDays, 3);
    expect(section.leaveStatus.isOutside, true);
    expect(section.leaveStatus.activeLeave?.displayTitle, 'Function Leave');
    expect(section.leaveStatus.activeLeave?.formattedStart, '05 Dec 2026, 11:41 AM');
    expect(section.history.length, 2);
    expect(section.history[1].isOnCampusLeaveActive, true);
    expect(section.history[1].statusLabel, 'ACTIVE ON-CAMPUS');

    expect(
      resolveMediaUrl('https://pub.r2.dev/students/r263.jpg', 'http://127.0.0.1:5000/api'),
      'https://pub.r2.dev/students/r263.jpg',
    );
    expect(
      resolveMediaUrl('/uploads/r263.jpg', 'http://127.0.0.1:5000/api'),
      'http://127.0.0.1:5000/uploads/r263.jpg',
    );

    final badge = StudentBadge.fromJson({
      'id': 'top10-2026-11',
      'category': 'top_10',
      'style': 'navy_gold',
      'ribbon': 'TOP 10',
      'short_label': 'Top 10\nNov 2026',
      'title': 'Top 10 Performer — November 2026',
      'subtitle': '4th Place • 102.50 pts',
      'description': 'Ranked 4th on Top Performers leaderboard.',
      'awarded_on': '2026-12-05',
      'awarded_label': '05 Dec 2026',
      'icon': 'trophy',
    });
    expect(badge.ribbon, 'TOP 10');
    expect(badge.awardedLabel, '05 Dec 2026');
    expect(badge.category, 'top_10');

    final lateLeave = LeaveRecord.fromJson({
      'id': 'lv-late',
      'leave_type': 'institutional',
      'status': 'returned',
      'return_status': 'late',
      'actual_return_datetime': '2026-11-30T12:16:00.000Z',
    });
    expect(lateLeave.statusLabel, 'RETURNED (LATE)');
    expect(lateLeave.returnStatus, 'late');
  });

  testWidgets('StudentBadgesSection keeps compact height on tablet width',
      (WidgetTester tester) async {
    final badges = List.generate(
      4,
      (i) => StudentBadge(
        id: 'top10-2026-0${9 - i}',
        category: 'top_10',
        style: i == 0 ? 'emerald_gold' : 'navy_gold',
        ribbon: i == 0 ? 'A++' : 'TOP 10',
        shortLabel: 'Top 10\nMonth $i',
        title: 'Badge $i',
        subtitle: null,
        description: 'Description $i',
        awardedOn: '2026-10-05',
        awardedLabel: '05 Oct 2026',
        icon: 'trophy',
      ),
    );

    tester.view.physicalSize = const Size(1200, 800);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(() {
      tester.view.resetPhysicalSize();
      tester.view.resetDevicePixelRatio();
    });

    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: Padding(
            padding: const EdgeInsets.all(16),
            child: StudentBadgesSection(badges: badges),
          ),
        ),
      ),
    );

    final box = tester.renderObject<RenderBox>(find.byType(StudentBadgesSection));
    expect(box.size.height, lessThan(240));
  });

  test('DobTextInputFormatter inserts slashes automatically and supports manual slashes', () {
    final formatter = DobTextInputFormatter();
    TextEditingValue step(String oldText, String newText) {
      return formatter.formatEditUpdate(
        TextEditingValue(
          text: oldText,
          selection: TextSelection.collapsed(offset: oldText.length),
        ),
        TextEditingValue(
          text: newText,
          selection: TextSelection.collapsed(offset: newText.length),
        ),
      );
    }

    expect(step('02', '021').text, '02/1');
    expect(step('02/11', '02/112').text, '02/11/2');
    expect(step('02', '02/').text, '02/');
    expect(step('02/', '02//').text, '02/');
    expect(step('2', '2/').text, '02/');
    expect(step('', '10102015').text, '10/10/2015');
    expect(step('02/1', '02/').text, '02/');
    expect(step('02/', '02').text, '02');
    expect(normalizeDobInput('10102015'), '10/10/2015');
    expect(normalizeDobInput('2/5/2015'), '02/05/2015');
  });

  test('AttendanceSectionData parses daily logs and hifz/school splits', () {
    final parsed = AttendanceSectionData.fromJson({
      'attendance': {
        'plannedClasses': 2,
        'effectiveClasses': 2,
        'attendedClasses': 2,
        'notAttendedClasses': 0,
        'lateClasses': 1,
        'sessions': [
          {
            'session': 'Hifz Class 1',
            'class_type': 'hifz',
            'effective_total': 2,
            'attended': 2,
            'not_attended': 0,
            'late': 1,
          }
        ],
        'daily': [
          {
            'date': '2026-12-05',
            'effective_total': 2,
            'attended': 2,
            'not_attended': 0,
            'late': 1,
            'sessions': [
              {
                'session': 'Hifz Class 1',
                'class_type': 'hifz',
                'status': 'present',
              },
              {
                'session': 'Hifz Class 2',
                'class_type': 'hifz',
                'status': 'late',
              },
            ],
          }
        ],
      },
      'hifz_attendance': {
        'plannedClasses': 2,
        'effectiveClasses': 2,
        'attendedClasses': 2,
        'sessions': [],
        'daily': [],
      },
      'school_attendance': {
        'plannedClasses': 0,
        'effectiveClasses': 0,
        'attendedClasses': 0,
        'sessions': [],
        'daily': [],
      },
      'today': '2026-12-05',
      'month_start_date': '2026-12-01',
      'month_end_date': '2026-12-05',
      'overview_start_date': '2026-11-22',
      'overview_end_date': '2026-12-05',
      'recent_attendance': {
        'plannedClasses': 4,
        'effectiveClasses': 4,
        'attendedClasses': 4,
        'sessions': [],
        'daily': [
          {
            'date': '2026-11-30',
            'effective_total': 2,
            'attended': 2,
            'not_attended': 0,
            'sessions': [
              {'session': 'Hifz Class 1', 'class_type': 'hifz', 'status': 'present'},
            ],
          },
          {
            'date': '2026-12-05',
            'effective_total': 2,
            'attended': 2,
            'not_attended': 0,
            'late': 1,
            'sessions': [
              {'session': 'Hifz Class 1', 'class_type': 'hifz', 'status': 'present'},
              {'session': 'Hifz Class 2', 'class_type': 'hifz', 'status': 'late'},
            ],
          },
        ],
      },
    });

    expect(parsed.daily.length, 1);
    expect(parsed.daily.first.sessions.length, 2);
    expect(parsed.daily.first.sessions[1].statusLabel, 'Late');
    expect(parsed.hifzAttendance?.effectiveClasses, 2);
    expect(parsed.schoolAttendance?.hasAnyActivity, false);

    final stats7 = parsed.buildWindowStats(
      startYmd: '2026-11-29',
      endYmd: '2026-12-05',
      useMonthSummaryTotals: false,
    );
    expect(stats7.slots.length, 7);
    expect(stats7.present, 4);
    expect(stats7.total, 4);
    expect(stats7.slots.first.dayData, isNull);

    final richProfile = StudentProfileData.fromJson({
      'adm_no': 'R399',
      'name': 'MUHAMMED SABEEH',
      'admission_date': '2026-06-02T18:30:00.000Z',
      'address': 'MANKARATHODI HOUSE',
      'place': 'MYLAPPURAM',
      'post': 'Downhill',
      'local_body': 'MALAPPURAM',
      'district': 'Malappuram',
      'state': 'Kerala',
      'pincode': '676519',
    });
    expect(richProfile.formattedAdmissionDate, '03 Jun 2026');
    expect(richProfile.formattedCity, 'MYLAPPURAM, Downhill, MALAPPURAM');
    expect(richProfile.district, 'Malappuram');
    expect(richProfile.state, 'Kerala');
    expect(richProfile.pincode, '676519');
  });

  testWidgets('showColumnTimePicker selects hour, minute and AM/PM',
      (WidgetTester tester) async {
    TimeOfDay? picked;
    await tester.pumpWidget(
      MaterialApp(
        home: Builder(
          builder: (context) => Scaffold(
            body: Center(
              child: ElevatedButton(
                onPressed: () async {
                  picked = await showColumnTimePicker(
                    context: context,
                    initialTime: const TimeOfDay(hour: 9, minute: 0),
                  );
                },
                child: const Text('Open'),
              ),
            ),
          ),
        ),
      ),
    );

    await tester.tap(find.text('Open'));
    await tester.pumpAndSettle();

    expect(find.text('Select Time'), findsOneWidget);
    await tester.tap(find.text('PM'));
    await tester.tap(find.text('05').last);
    await tester.pumpAndSettle();
    await tester.tap(find.text('OK'));
    await tester.pumpAndSettle();

    expect(picked, isNotNull);
    expect(picked!.hour, 21);
    expect(picked!.minute, 5);
  });

  test('ExamSubjectItem and ExamRecord parse is_absent cleanly', () {
    final absentExam = ExamRecord.fromJson({
      'id': 'exam-absent-1',
      'title': 'Half Yearly',
      'department': 'School',
      'total_obtained': 80,
      'total_max': 150,
      'percentage': 53.3,
      'grade': 'F',
      'subjects': [
        {
          'subject_id': 'sub-1',
          'subject': 'Mathematics',
          'marks_obtained': 0,
          'max_marks': 50,
          'min_marks': 18,
          'is_absent': true,
          'percentage': 0,
        },
        {
          'subject_id': 'sub-2',
          'subject': 'English',
          'marks_obtained': 42,
          'max_marks': 50,
          'min_marks': 18,
          'is_absent': false,
          'percentage': 84,
        },
        {
          'subject_id': 'sub-3',
          'subject': 'Science',
          'marks_obtained': 38,
          'max_marks': 50,
          'min_marks': 18,
          'is_absent': 1,
          'percentage': 76,
        },
      ],
    });

    expect(absentExam.hasAbsent, true);
    expect(absentExam.absentCount, 2);
    expect(absentExam.subjects[0].isAbsent, true);
    expect(absentExam.subjects[1].isAbsent, false);
    expect(absentExam.subjects[2].isAbsent, true);

    final presentExam = ExamRecord.fromJson({
      'id': 'exam-present-1',
      'title': 'Monthly Test',
      'total_obtained': 45,
      'total_max': 50,
      'percentage': 90,
      'grade': 'A+',
      'subjects': [
        {
          'subject_id': 'sub-1',
          'subject': 'Quran',
          'marks_obtained': 45,
          'max_marks': 50,
          'min_marks': 18,
          'percentage': 90,
        },
      ],
    });
    expect(presentExam.hasAbsent, false);
    expect(presentExam.absentCount, 0);
  });
}
