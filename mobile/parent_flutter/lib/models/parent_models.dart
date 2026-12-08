import 'package:intl/intl.dart';

class ChildSummary {
  final String admNo;
  final String name;
  final String? photoUrl;
  final String? standard;
  final String? hifzStandard;
  final bool isHafiz;
  final int? completedJuz;
  final double? totalPages;

  ChildSummary({
    required this.admNo,
    required this.name,
    this.photoUrl,
    this.standard,
    this.hifzStandard,
    this.isHafiz = false,
    this.completedJuz,
    this.totalPages,
  });

  factory ChildSummary.fromJson(Map<String, dynamic> json) {
    return ChildSummary(
      admNo: (json['adm_no'] ?? '').toString(),
      name: (json['name'] ?? '').toString(),
      photoUrl: _cleanString(json['photo_url']),
      standard: _cleanString(json['standard']),
      hifzStandard: _cleanString(json['hifz_standard']),
      isHafiz: json['is_hafiz'] == true,
      completedJuz: _asInt(json['completed_juz']),
      totalPages: _asDouble(json['total_pages']),
    );
  }

  Map<String, dynamic> toJson() => {
        'adm_no': admNo,
        'name': name,
        'photo_url': photoUrl,
        'standard': standard,
        'hifz_standard': hifzStandard,
        'is_hafiz': isHafiz,
        'completed_juz': completedJuz,
        'total_pages': totalPages,
      };
}

class StudentProfileData {
  final String admNo;
  final String name;
  final String? photoUrl;
  final String? batchYear;
  final String? standard;
  final String? hifzStandard;
  final String? hifzStage;
  final bool isHafiz;
  final String? dob;
  final String? admissionDate;
  final String? address;
  final String? place;
  final String? post;
  final String? localBody;
  final String? district;
  final String? state;
  final String? pincode;
  final String? hifzMentor;
  final String? schoolMentor;
  final String? madrasaMentor;

  StudentProfileData({
    required this.admNo,
    required this.name,
    this.photoUrl,
    this.batchYear,
    this.standard,
    this.hifzStandard,
    this.hifzStage,
    this.isHafiz = false,
    this.dob,
    this.admissionDate,
    this.address,
    this.place,
    this.post,
    this.localBody,
    this.district,
    this.state,
    this.pincode,
    this.hifzMentor,
    this.schoolMentor,
    this.madrasaMentor,
  });

  static String _formatIstDateLabel(String? rawValue) {
    if (rawValue == null || rawValue.trim().isEmpty) return '—';
    final raw = rawValue.trim();
    if (RegExp(r'^\d{4}-\d{2}-\d{2}$').hasMatch(raw)) {
      final parsed = DateTime.tryParse(raw);
      if (parsed != null) return DateFormat('dd MMM yyyy').format(parsed);
    }
    final parsed = DateTime.tryParse(raw);
    if (parsed != null) {
      // Shift UTC timestamp to IST (+05:30) so DB midnight IST date matches calendar day.
      final ist = parsed.toUtc().add(const Duration(hours: 5, minutes: 30));
      return DateFormat('dd MMM yyyy').format(ist);
    }
    return raw;
  }

  String get formattedDob => _formatIstDateLabel(dob);

  String get formattedAdmissionDate => _formatIstDateLabel(admissionDate);

  String get formattedCity {
    final seen = <String>{};
    final parts = <String>[];
    for (final raw in [place, post, localBody]) {
      final clean = raw?.trim() ?? '';
      if (clean.isEmpty) continue;
      if (seen.add(clean.toLowerCase())) {
        parts.add(clean);
      }
    }
    return parts.isEmpty ? '—' : parts.join(', ');
  }

  bool get hasAnyAddress =>
      (address != null && address!.trim().isNotEmpty) ||
      formattedCity != '—' ||
      (district != null && district!.trim().isNotEmpty) ||
      (state != null && state!.trim().isNotEmpty) ||
      (pincode != null && pincode!.trim().isNotEmpty);

  factory StudentProfileData.fromJson(Map<String, dynamic> json) {
    return StudentProfileData(
      admNo: (json['adm_no'] ?? '').toString(),
      name: (json['name'] ?? '').toString(),
      photoUrl: _cleanString(json['photo_url']),
      batchYear: _cleanString(json['batch_year']),
      standard: _cleanString(json['standard']),
      hifzStandard: _cleanString(json['hifz_standard']),
      hifzStage: _cleanString(json['hifz_stage']),
      isHafiz: json['is_hafiz'] == true,
      dob: _cleanString(json['dob']),
      admissionDate: _cleanString(json['admission_date']),
      address: _cleanString(json['address']),
      place: _cleanString(json['place']),
      post: _cleanString(json['post']),
      localBody: _cleanString(json['local_body']),
      district: _cleanString(json['district']),
      state: _cleanString(json['state']),
      pincode: _cleanString(json['pincode']),
      hifzMentor: _cleanString(json['hifz_mentor']),
      schoolMentor: _cleanString(json['school_mentor']),
      madrasaMentor: _cleanString(json['madrasa_mentor']),
    );
  }
}

class ExamSubjectItem {
  final String subjectId;
  final String subject;
  final double marksObtained;
  final double maxMarks;
  final double minMarks;
  final int percentage;
  final bool isAbsent;

  ExamSubjectItem({
    required this.subjectId,
    required this.subject,
    required this.marksObtained,
    required this.maxMarks,
    required this.minMarks,
    required this.percentage,
    this.isAbsent = false,
  });

  factory ExamSubjectItem.fromJson(Map<String, dynamic> json) {
    final rawAbsent = json['is_absent'];
    return ExamSubjectItem(
      subjectId: (json['subject_id'] ?? '').toString(),
      subject: (json['subject'] ?? '').toString(),
      marksObtained: _asDouble(json['marks_obtained']) ?? 0,
      maxMarks: _asDouble(json['max_marks']) ?? 0,
      minMarks: _asDouble(json['min_marks']) ?? 0,
      percentage: _asInt(json['percentage']) ?? 0,
      isAbsent: rawAbsent == true ||
          rawAbsent == 1 ||
          rawAbsent?.toString().toLowerCase() == 'true',
    );
  }
}

class ExamRecord {
  final String id;
  final String title;
  final String? department;
  final String? startDate;
  final double totalObtained;
  final double totalMax;
  final double percentage;
  final String grade;
  final List<ExamSubjectItem> subjects;

  ExamRecord({
    required this.id,
    required this.title,
    this.department,
    this.startDate,
    required this.totalObtained,
    required this.totalMax,
    required this.percentage,
    required this.grade,
    required this.subjects,
  });

  int get absentCount => subjects.where((s) => s.isAbsent).length;
  bool get hasAbsent => subjects.any((s) => s.isAbsent);

  factory ExamRecord.fromJson(Map<String, dynamic> json) {
    final rawSubjects = (json['subjects'] as List<dynamic>?) ?? const [];
    return ExamRecord(
      id: (json['id'] ?? '').toString(),
      title: (json['title'] ?? '').toString(),
      department: json['department']?.toString(),
      startDate: json['start_date']?.toString(),
      totalObtained: _asDouble(json['total_obtained']) ?? 0,
      totalMax: _asDouble(json['total_max']) ?? 0,
      percentage: _asDouble(json['percentage']) ?? 0,
      grade: (json['grade'] ?? '-').toString(),
      subjects: rawSubjects
          .whereType<Map<String, dynamic>>()
          .map(ExamSubjectItem.fromJson)
          .toList(),
    );
  }
}

class AssessmentData {
  final String month;
  final bool isHafiz;
  final String? grade;
  final double? percentage;
  final bool gradeVisible;
  final String? gradeAvailableOn;
  final double? totalPoints;
  final double? bonusPoints;
  final int? rank;
  final int? totalStudents;

  AssessmentData({
    required this.month,
    required this.isHafiz,
    this.grade,
    this.percentage,
    required this.gradeVisible,
    this.gradeAvailableOn,
    this.totalPoints,
    this.bonusPoints,
    this.rank,
    this.totalStudents,
  });

  factory AssessmentData.fromJson(Map<String, dynamic> json) {
    final points = json['points'] as Map<String, dynamic>?;
    final classRank = json['class_rank'] as Map<String, dynamic>?;
    return AssessmentData(
      month: (json['month'] ?? '').toString(),
      isHafiz: json['is_hafiz'] == true,
      grade: json['grade']?.toString(),
      percentage: _asDouble(json['percentage']),
      gradeVisible: json['grade_visible'] == true,
      gradeAvailableOn: json['grade_available_on']?.toString(),
      totalPoints: _asDouble(points?['totalPoints']),
      bonusPoints: _asDouble(points?['bonusPoints']),
      rank: _asInt(classRank?['rank']),
      totalStudents: _asInt(classRank?['total_students']),
    );
  }
}

class AttendanceDailySession {
  final String session;
  final String classType;
  final String? startTime;
  final String status;

  AttendanceDailySession({
    required this.session,
    required this.classType,
    this.startTime,
    required this.status,
  });

  String get statusLabel {
    switch (status.toLowerCase()) {
      case 'present':
        return 'Present';
      case 'late':
        return 'Late';
      case 'absent':
        return 'Absent';
      case 'outside':
        return 'Outside';
      case 'leave':
        return 'Leave';
      case 'cancelled':
        return 'Cancelled';
      default:
        return 'Pending';
    }
  }

  factory AttendanceDailySession.fromJson(Map<String, dynamic> json) {
    return AttendanceDailySession(
      session: (json['session'] ?? 'Session').toString(),
      classType: (json['class_type'] ?? 'hifz').toString(),
      startTime: json['start_time']?.toString(),
      status: (json['status'] ?? 'pending').toString().toLowerCase(),
    );
  }
}

class AttendanceDailyDay {
  final String date;
  final int effectiveTotal;
  final int attended;
  final int notAttended;
  final int pending;
  final int present;
  final int late;
  final int absent;
  final int leave;
  final int cancelled;
  final List<AttendanceDailySession> sessions;

  AttendanceDailyDay({
    required this.date,
    required this.effectiveTotal,
    required this.attended,
    required this.notAttended,
    required this.pending,
    required this.present,
    required this.late,
    required this.absent,
    required this.leave,
    required this.cancelled,
    required this.sessions,
  });

  String get formattedDate {
    final parsed = DateTime.tryParse(date);
    if (parsed == null) return date;
    return DateFormat('dd MMM yyyy • Eee').format(parsed);
  }

  factory AttendanceDailyDay.fromJson(Map<String, dynamic> json) {
    final rawSessions = (json['sessions'] as List<dynamic>?) ?? const [];
    return AttendanceDailyDay(
      date: (json['date'] ?? '').toString(),
      effectiveTotal: _asInt(json['effective_total']) ?? 0,
      attended: _asInt(json['attended']) ?? 0,
      notAttended: _asInt(json['not_attended']) ?? 0,
      pending: _asInt(json['pending']) ?? 0,
      present: _asInt(json['present']) ?? 0,
      late: _asInt(json['late']) ?? 0,
      absent: _asInt(json['absent']) ?? 0,
      leave: _asInt(json['leave']) ?? 0,
      cancelled: _asInt(json['cancelled']) ?? 0,
      sessions: rawSessions
          .whereType<Map<String, dynamic>>()
          .map(AttendanceDailySession.fromJson)
          .toList(),
    );
  }
}

class AttendanceSessionRow {
  final String session;
  final String classType;
  final int effectiveTotal;
  final int attended;
  final int notAttended;
  final int pending;
  final int present;
  final int late;
  final int absent;
  final int leave;

  AttendanceSessionRow({
    required this.session,
    this.classType = 'hifz',
    required this.effectiveTotal,
    required this.attended,
    required this.notAttended,
    required this.pending,
    required this.present,
    required this.late,
    required this.absent,
    required this.leave,
  });

  factory AttendanceSessionRow.fromJson(Map<String, dynamic> json) {
    return AttendanceSessionRow(
      session: (json['session'] ?? 'Session').toString(),
      classType: (json['class_type'] ?? 'hifz').toString(),
      effectiveTotal: _asInt(json['effective_total']) ?? 0,
      attended: _asInt(json['attended']) ?? 0,
      notAttended: _asInt(json['not_attended']) ?? 0,
      pending: _asInt(json['pending']) ?? 0,
      present: _asInt(json['present']) ?? 0,
      late: _asInt(json['late']) ?? 0,
      absent: _asInt(json['absent']) ?? 0,
      leave: _asInt(json['leave']) ?? 0,
    );
  }
}

class AttendanceWindowSlot {
  final String date;
  final String weekdayShort;
  final String dayNumber;
  final AttendanceDailyDay? dayData;

  const AttendanceWindowSlot({
    required this.date,
    required this.weekdayShort,
    required this.dayNumber,
    this.dayData,
  });
}

class AttendanceWindowStats {
  final String startDate;
  final String endDate;
  final int present;
  final int late;
  final int absent;
  final int cancelled;
  final int total;
  final int pending;
  final double percentage;
  final List<AttendanceWindowSlot> slots;

  const AttendanceWindowStats({
    required this.startDate,
    required this.endDate,
    required this.present,
    required this.late,
    required this.absent,
    required this.cancelled,
    required this.total,
    required this.pending,
    required this.percentage,
    required this.slots,
  });
}

class AttendanceSectionData {
  final int plannedClasses;
  final int cancelledClasses;
  final int effectiveClasses;
  final int attendedClasses;
  final int notAttendedClasses;
  final int pendingClasses;
  final int presentClasses;
  final int lateClasses;
  final int absentClasses;
  final int leaveClasses;
  final String attendanceLabel;
  final List<AttendanceSessionRow> sessions;
  final List<AttendanceDailyDay> daily;
  final AttendanceSectionData? hifzAttendance;
  final AttendanceSectionData? schoolAttendance;
  final AttendanceSectionData? recentSummary;
  final String? todayDate;
  final String? monthStartDate;
  final String? monthEndDate;
  final String? overviewStartDate;
  final String? overviewEndDate;

  AttendanceSectionData({
    required this.plannedClasses,
    required this.cancelledClasses,
    required this.effectiveClasses,
    required this.attendedClasses,
    required this.notAttendedClasses,
    required this.pendingClasses,
    required this.presentClasses,
    required this.lateClasses,
    required this.absentClasses,
    required this.leaveClasses,
    required this.attendanceLabel,
    required this.sessions,
    this.daily = const [],
    this.hifzAttendance,
    this.schoolAttendance,
    this.recentSummary,
    this.todayDate,
    this.monthStartDate,
    this.monthEndDate,
    this.overviewStartDate,
    this.overviewEndDate,
  });

  double get percentage =>
      effectiveClasses > 0 ? (attendedClasses / effectiveClasses) * 100 : 0;

  bool get hasAnyActivity =>
      plannedClasses > 0 || sessions.isNotEmpty || daily.isNotEmpty;

  AttendanceDailyDay? dayFor(String ymd) {
    for (final d in daily) {
      if (d.date == ymd) return d;
    }
    if (recentSummary != null) {
      for (final d in recentSummary!.daily) {
        if (d.date == ymd) return d;
      }
    }
    return null;
  }

  AttendanceWindowStats buildWindowStats({
    required String startYmd,
    required String endYmd,
    required bool useMonthSummaryTotals,
  }) {
    final map = <String, AttendanceDailyDay>{};
    if (recentSummary != null) {
      for (final d in recentSummary!.daily) {
        map[d.date] = d;
      }
    }
    for (final d in daily) {
      map[d.date] = d;
    }

    final start = DateTime.tryParse('${startYmd}T00:00:00Z');
    final end = DateTime.tryParse('${endYmd}T00:00:00Z');
    final slots = <AttendanceWindowSlot>[];
    var presentSum = 0;
    var lateSum = 0;
    var absentSum = 0;
    var cancelledSum = 0;
    var totalSum = 0;
    var pendingSum = 0;

    if (start != null && end != null && !start.isAfter(end)) {
      var cursor = start;
      while (!cursor.isAfter(end)) {
        final key = DateFormat('yyyy-MM-dd').format(cursor);
        final dayData = map[key];
        slots.add(
          AttendanceWindowSlot(
            date: key,
            weekdayShort: DateFormat('E').format(cursor),
            dayNumber: cursor.day.toString(),
            dayData: dayData,
          ),
        );
        if (dayData != null) {
          presentSum += dayData.attended;
          lateSum += dayData.late;
          absentSum += dayData.notAttended;
          cancelledSum += dayData.cancelled;
          totalSum += dayData.effectiveTotal;
          pendingSum += dayData.pending;
        }
        cursor = cursor.add(const Duration(days: 1));
      }
    }

    if (useMonthSummaryTotals) {
      return AttendanceWindowStats(
        startDate: startYmd,
        endDate: endYmd,
        present: attendedClasses,
        late: lateClasses,
        absent: notAttendedClasses,
        cancelled: cancelledClasses,
        total: effectiveClasses,
        pending: pendingClasses,
        percentage: percentage,
        slots: slots,
      );
    }

    final pct = totalSum > 0 ? (presentSum / totalSum) * 100.0 : 0.0;
    return AttendanceWindowStats(
      startDate: startYmd,
      endDate: endYmd,
      present: presentSum,
      late: lateSum,
      absent: absentSum,
      cancelled: cancelledSum,
      total: totalSum,
      pending: pendingSum,
      percentage: pct,
      slots: slots,
    );
  }

  factory AttendanceSectionData.fromSummaryJson(
    Map<String, dynamic> att, {
    AttendanceSectionData? hifzAttendance,
    AttendanceSectionData? schoolAttendance,
    AttendanceSectionData? recentSummary,
    String? todayDate,
    String? monthStartDate,
    String? monthEndDate,
    String? overviewStartDate,
    String? overviewEndDate,
  }) {
    final rawSessions = (att['sessions'] as List<dynamic>?) ?? const [];
    final rawDaily = (att['daily'] as List<dynamic>?) ?? const [];
    return AttendanceSectionData(
      plannedClasses: _asInt(att['plannedClasses']) ?? 0,
      cancelledClasses: _asInt(att['cancelledClasses']) ?? 0,
      effectiveClasses: _asInt(att['effectiveClasses']) ??
          _asInt(att['totalClasses']) ??
          0,
      attendedClasses: _asInt(att['attendedClasses']) ?? 0,
      notAttendedClasses: _asInt(att['notAttendedClasses']) ?? 0,
      pendingClasses: _asInt(att['pendingClasses']) ?? 0,
      presentClasses: _asInt(att['presentClasses']) ?? 0,
      lateClasses: _asInt(att['lateClasses']) ?? 0,
      absentClasses: _asInt(att['absentClasses']) ?? 0,
      leaveClasses: _asInt(att['leaveClasses']) ?? 0,
      attendanceLabel: (att['attendanceLabel'] ?? '-').toString(),
      sessions: rawSessions
          .whereType<Map<String, dynamic>>()
          .map(AttendanceSessionRow.fromJson)
          .toList(),
      daily: rawDaily
          .whereType<Map<String, dynamic>>()
          .map(AttendanceDailyDay.fromJson)
          .toList(),
      hifzAttendance: hifzAttendance,
      schoolAttendance: schoolAttendance,
      recentSummary: recentSummary,
      todayDate: todayDate,
      monthStartDate: monthStartDate,
      monthEndDate: monthEndDate,
      overviewStartDate: overviewStartDate,
      overviewEndDate: overviewEndDate,
    );
  }

  factory AttendanceSectionData.fromJson(Map<String, dynamic> json) {
    final att = (json['attendance'] as Map<String, dynamic>?) ?? const {};
    final hifzRaw = json['hifz_attendance'];
    final schoolRaw = json['school_attendance'];
    final recentAllRaw = json['recent_attendance'];
    final recentHifzRaw = json['recent_hifz_attendance'];
    final recentSchoolRaw = json['recent_school_attendance'];

    final todayDate = _cleanString(json['today']);
    final monthStartDate = _cleanString(json['month_start_date']);
    final monthEndDate = _cleanString(json['month_end_date']);
    final overviewStartDate = _cleanString(json['overview_start_date']);
    final overviewEndDate = _cleanString(json['overview_end_date']);

    final recentAll = recentAllRaw is Map<String, dynamic>
        ? AttendanceSectionData.fromSummaryJson(recentAllRaw)
        : null;
    final recentHifz = recentHifzRaw is Map<String, dynamic>
        ? AttendanceSectionData.fromSummaryJson(recentHifzRaw)
        : null;
    final recentSchool = recentSchoolRaw is Map<String, dynamic>
        ? AttendanceSectionData.fromSummaryJson(recentSchoolRaw)
        : null;

    return AttendanceSectionData.fromSummaryJson(
      att,
      recentSummary: recentAll,
      todayDate: todayDate,
      monthStartDate: monthStartDate,
      monthEndDate: monthEndDate,
      overviewStartDate: overviewStartDate,
      overviewEndDate: overviewEndDate,
      hifzAttendance: hifzRaw is Map<String, dynamic>
          ? AttendanceSectionData.fromSummaryJson(
              hifzRaw,
              recentSummary: recentHifz,
              todayDate: todayDate,
              monthStartDate: monthStartDate,
              monthEndDate: monthEndDate,
              overviewStartDate: overviewStartDate,
              overviewEndDate: overviewEndDate,
            )
          : null,
      schoolAttendance: schoolRaw is Map<String, dynamic>
          ? AttendanceSectionData.fromSummaryJson(
              schoolRaw,
              recentSummary: recentSchool,
              todayDate: todayDate,
              monthStartDate: monthStartDate,
              monthEndDate: monthEndDate,
              overviewStartDate: overviewStartDate,
              overviewEndDate: overviewEndDate,
            )
          : null,
    );
  }
}

class HifzDayEntry {
  final String date;
  final String day;
  final List<String> newVerses;
  final List<String> recentRevision;
  final List<String> juzRevision;
  final List<String> newRevision;
  final List<String> oldRevision;
  final List<String> recordedBy;

  HifzDayEntry({
    required this.date,
    required this.day,
    required this.newVerses,
    required this.recentRevision,
    required this.juzRevision,
    required this.newRevision,
    required this.oldRevision,
    required this.recordedBy,
  });

  bool get hasAny =>
      newVerses.isNotEmpty ||
      recentRevision.isNotEmpty ||
      juzRevision.isNotEmpty ||
      newRevision.isNotEmpty ||
      oldRevision.isNotEmpty;

  factory HifzDayEntry.fromJson(Map<String, dynamic> json) {
    List<String> strList(dynamic v) =>
        (v as List<dynamic>?)?.map((e) => e.toString()).toList() ?? const [];
    return HifzDayEntry(
      date: (json['date'] ?? '').toString(),
      day: (json['day'] ?? '').toString(),
      newVerses: strList(json['new_verses']),
      recentRevision: strList(json['recent_revision']),
      juzRevision: strList(json['juz_revision']),
      newRevision: strList(json['new_revision']),
      oldRevision: strList(json['old_revision']),
      recordedBy: strList(json['recorded_by']),
    );
  }
}

class HifzWeekEntry {
  final int week;
  final double newPages;
  final double recentPages;
  final int recentDays;
  final double juzRevision;
  final double newRevision;
  final double oldRevision;
  final List<HifzDayEntry> days;

  HifzWeekEntry({
    required this.week,
    required this.newPages,
    required this.recentPages,
    required this.recentDays,
    required this.juzRevision,
    required this.newRevision,
    required this.oldRevision,
    required this.days,
  });

  factory HifzWeekEntry.fromJson(Map<String, dynamic> json) {
    final summary = (json['summary'] as Map<String, dynamic>?) ?? const {};
    final daysRaw = (json['days'] as List<dynamic>?) ?? const [];
    return HifzWeekEntry(
      week: _asInt(json['week']) ?? 0,
      newPages: _asDouble(summary['new_pages']) ?? 0,
      recentPages: _asDouble(summary['recent_pages']) ?? 0,
      recentDays: _asInt(summary['recent_days']) ?? 0,
      juzRevision: _asDouble(summary['juz_revision']) ?? 0,
      newRevision: _asDouble(summary['new_revision']) ?? 0,
      oldRevision: _asDouble(summary['old_revision']) ?? 0,
      days: daysRaw
          .whereType<Map<String, dynamic>>()
          .map(HifzDayEntry.fromJson)
          .toList(),
    );
  }
}

class HifzSectionData {
  final String month;
  final bool isHafiz;
  final double newPages;
  final double recentPages;
  final int recentDays;
  final double juzRevision;
  final double newRevision;
  final double oldRevision;
  final double totalRecited;
  final int? completedJuz;
  final List<HifzWeekEntry> weekly;
  final List<Map<String, dynamic>> pastReports;

  HifzSectionData({
    required this.month,
    required this.isHafiz,
    required this.newPages,
    required this.recentPages,
    required this.recentDays,
    required this.juzRevision,
    required this.newRevision,
    required this.oldRevision,
    required this.totalRecited,
    this.completedJuz,
    required this.weekly,
    required this.pastReports,
  });

  int get hafizRevisionDays {
    var count = 0;
    for (final w in weekly) {
      for (final d in w.days) {
        if (d.newRevision.isNotEmpty || d.oldRevision.isNotEmpty) {
          count += 1;
        }
      }
    }
    return count;
  }

  double get totalHafizRevised =>
      double.parse((newRevision + oldRevision).toStringAsFixed(2));

  factory HifzSectionData.fromJson(Map<String, dynamic> json) {
    final report = (json['hifz_report'] as Map<String, dynamic>?) ?? const {};
    final summary = (report['summary'] as Map<String, dynamic>?) ?? const {};
    final weeklyRaw = (report['weekly'] as List<dynamic>?) ?? const [];
    final reportsRaw = (json['reports'] as List<dynamic>?) ?? const [];
    return HifzSectionData(
      month: (report['month'] ?? '').toString(),
      isHafiz: report['is_hafiz'] == true,
      newPages: _asDouble(summary['new_pages']) ?? 0,
      recentPages: _asDouble(summary['recent_pages']) ?? 0,
      recentDays: _asInt(summary['recent_days']) ?? 0,
      juzRevision: _asDouble(summary['juz_revision']) ?? 0,
      newRevision: _asDouble(summary['new_revision']) ?? 0,
      oldRevision: _asDouble(summary['old_revision']) ?? 0,
      totalRecited: _asDouble(summary['total_recited']) ?? 0,
      completedJuz: _asInt(summary['completed_juz']),
      weekly: weeklyRaw
          .whereType<Map<String, dynamic>>()
          .map(HifzWeekEntry.fromJson)
          .toList(),
      pastReports: reportsRaw.whereType<Map<String, dynamic>>().toList(),
    );
  }
}

class LeaveRecord {
  final String id;
  final String leaveType;
  final String categoryKind;
  final String status;
  final String? reviewState;
  final String? reviewNote;
  final bool canCancel;
  final bool canEdit;
  final bool isActive;
  final String? reason;
  final String? reasonCategory;
  final String? remarks;
  final String? companionName;
  final String? companionRelationship;
  final String? startDatetime;
  final String? endDatetime;
  final String? actualExitDatetime;
  final String? actualReturnDatetime;
  final String? returnStatus;
  final String? institutionalLeaveName;
  final String? campusLocation;

  LeaveRecord({
    required this.id,
    required this.leaveType,
    required this.categoryKind,
    required this.status,
    this.reviewState,
    this.reviewNote,
    this.canCancel = false,
    this.canEdit = false,
    required this.isActive,
    this.reason,
    this.reasonCategory,
    this.remarks,
    this.companionName,
    this.companionRelationship,
    this.startDatetime,
    this.endDatetime,
    this.actualExitDatetime,
    this.actualReturnDatetime,
    this.returnStatus,
    this.institutionalLeaveName,
    this.campusLocation,
  });

  bool get isOnCampusLeave =>
      categoryKind == 'on_campus' ||
      leaveType == 'on-campus' ||
      leaveType == 'internal';

  bool get isInstitutional =>
      categoryKind == 'institutional' || leaveType == 'institutional';

  bool get isOutsideNow => status.toLowerCase() == 'outside';

  bool get isReturnedOnTime =>
      (status.toLowerCase() == 'returned' ||
          status.toLowerCase() == 'completed') &&
      returnStatus?.toLowerCase() != 'late';

  bool get isLateReturn =>
      status.toLowerCase() == 'returned' &&
      returnStatus?.toLowerCase() == 'late';

  bool get isChangesRequested =>
      status.toLowerCase() == 'pending' && reviewState == 'changes_requested';

  bool get isTimesAdjusted => reviewState == 'times_adjusted';

  bool get isOnCampusLeaveActive =>
      isOnCampusLeave && status.toLowerCase() == 'approved';

  String get displayTitle {
    if (reasonCategory != null && reasonCategory!.isNotEmpty) {
      return reasonCategory!;
    }
    if (reason != null && reason!.isNotEmpty) return reason!;
    if (institutionalLeaveName != null && institutionalLeaveName!.isNotEmpty) {
      return institutionalLeaveName!;
    }
    return typeLabel;
  }

  String get typeLabel {
    if (isOnCampusLeave) return 'On-Campus Leave';
    if (isInstitutional) return 'Institutional Leave';
    return 'Out-Campus Leave';
  }

  String get statusLabel {
    switch (status.toLowerCase()) {
      case 'outside':
        return 'OUTSIDE';
      case 'approved':
        return isOnCampusLeave ? 'ACTIVE ON-CAMPUS' : 'APPROVED';
      case 'returned':
        return returnStatus?.toLowerCase() == 'late'
            ? 'RETURNED (LATE)'
            : 'RETURNED';
      case 'completed':
        return 'COMPLETED';
      case 'pending':
        return isChangesRequested ? 'CHANGES REQUESTED' : 'PENDING APPROVAL';
      case 'cancelled':
        return 'CANCELLED';
      case 'rejected':
        return 'REJECTED';
      default:
        return status.toUpperCase();
    }
  }

  static String? formatIstDateTime(String? raw) {
    if (raw == null || raw.trim().isEmpty) return null;
    final parsed = DateTime.tryParse(raw.trim());
    if (parsed == null) return raw;
    final ist = parsed.toUtc().add(const Duration(hours: 5, minutes: 30));
    return DateFormat('dd MMM yyyy, hh:mm a').format(ist);
  }

  String? get formattedStart =>
      formatIstDateTime(actualExitDatetime ?? startDatetime);
  String? get formattedEnd => formatIstDateTime(endDatetime);
  String? get formattedReturn => formatIstDateTime(actualReturnDatetime);

  factory LeaveRecord.fromJson(Map<String, dynamic> json) {
    final leaveType =
        (_cleanString(json['leave_type']) ?? 'out-campus').toLowerCase();
    final rawKind = _cleanString(json['category_kind'])?.toLowerCase();
    final kind = rawKind ??
        (leaveType == 'on-campus' || leaveType == 'internal'
            ? 'on_campus'
            : leaveType == 'institutional'
                ? 'institutional'
                : 'outside');
    final status = (_cleanString(json['status']) ?? 'pending').toLowerCase();
    final reviewState = _cleanString(json['review_state'])?.toLowerCase();
    return LeaveRecord(
      id: (json['id'] ?? '').toString(),
      leaveType: leaveType,
      categoryKind: kind,
      status: status,
      reviewState: reviewState,
      reviewNote: _cleanString(json['review_note']),
      canCancel: json['can_cancel'] == true ||
          (status == 'pending' && kind != 'institutional'),
      canEdit: json['can_edit'] == true ||
          (status == 'pending' && kind != 'institutional'),
      isActive: json['is_active'] == true ||
          status == 'outside' ||
          (status == 'approved' && kind == 'on_campus'),
      reason: _cleanString(json['reason']),
      reasonCategory: _cleanString(json['reason_category']),
      remarks: _cleanString(json['remarks']),
      companionName: _cleanString(json['companion_name']),
      companionRelationship: _cleanString(json['companion_relationship']),
      startDatetime: _cleanString(json['start_datetime']),
      endDatetime: _cleanString(json['end_datetime']),
      actualExitDatetime: _cleanString(json['actual_exit_datetime']),
      actualReturnDatetime: _cleanString(json['actual_return_datetime']),
      returnStatus: _cleanString(json['return_status']),
      institutionalLeaveName: _cleanString(json['institutional_leave_name']),
      campusLocation: _cleanString(json['campus_location']),
    );
  }
}

class LeaveStatusInfo {
  final String campusStatus; // 'outside' | 'on_campus_leave' | 'on_campus'
  final bool isOutside;
  final bool isOnCampusLeave;
  final LeaveRecord? activeLeave;
  final List<LeaveRecord> activeLeaves;

  const LeaveStatusInfo({
    this.campusStatus = 'on_campus',
    this.isOutside = false,
    this.isOnCampusLeave = false,
    this.activeLeave,
    this.activeLeaves = const [],
  });

  factory LeaveStatusInfo.fromJson(Map<String, dynamic>? json) {
    if (json == null || json.isEmpty) return const LeaveStatusInfo();
    final rawList = (json['active_leaves'] as List<dynamic>?) ?? const [];
    final parsedList = rawList
        .whereType<Map<String, dynamic>>()
        .map(LeaveRecord.fromJson)
        .toList();
    final activeMap = json['active_leave'] as Map<String, dynamic>?;
    final primary = activeMap != null
        ? LeaveRecord.fromJson(activeMap)
        : (parsedList.isNotEmpty ? parsedList.first : null);
    final isOutside = json['is_outside'] == true ||
        (primary?.isOutsideNow ?? false) ||
        parsedList.any((l) => l.isOutsideNow);
    final isOnCampus = json['is_on_campus_leave'] == true ||
        (primary?.isOnCampusLeaveActive ?? false) ||
        parsedList.any((l) => l.isOnCampusLeaveActive);
    final status = _cleanString(json['campus_status']) ??
        (isOutside
            ? 'outside'
            : isOnCampus
                ? 'on_campus_leave'
                : 'on_campus');
    return LeaveStatusInfo(
      campusStatus: status,
      isOutside: isOutside,
      isOnCampusLeave: isOnCampus,
      activeLeave: primary,
      activeLeaves: parsedList,
    );
  }
}

class LeavesSectionData {
  final int leaveDays;
  final int outsideLeaves;
  final int onCampusLeaves;
  final int institutionalLeaves;
  final LeaveStatusInfo leaveStatus;
  final List<LeaveRecord> history;

  LeavesSectionData({
    required this.leaveDays,
    required this.outsideLeaves,
    required this.onCampusLeaves,
    required this.institutionalLeaves,
    this.leaveStatus = const LeaveStatusInfo(),
    this.history = const [],
  });

  factory LeavesSectionData.fromJson(Map<String, dynamic> json) {
    final leaves = (json['leave_days'] as Map<String, dynamic>?) ?? const {};
    final outside = _asInt(leaves['outside'] ?? leaves['personal']) ?? 0;
    final onCampus = _asInt(leaves['on_campus']) ?? 0;
    final institutional = _asInt(leaves['institutional']) ?? 0;
    final total = _asInt(leaves['total'] ?? leaves['leave_days']) ??
        (outside + onCampus + institutional);
    final rawHistory = (json['leaves'] as List<dynamic>?) ?? const [];
    return LeavesSectionData(
      leaveDays: total,
      outsideLeaves: outside,
      onCampusLeaves: onCampus,
      institutionalLeaves: institutional,
      leaveStatus: LeaveStatusInfo.fromJson(
        json['leave_status'] as Map<String, dynamic>?,
      ),
      history: rawHistory
          .whereType<Map<String, dynamic>>()
          .map(LeaveRecord.fromJson)
          .toList(),
    );
  }
}

String? _formatFeeReceiptLabel(
  int? receiptNo,
  int? bookNo,
  String? legacyWritten,
) {
  if (receiptNo != null && bookNo != null) {
    return 'Fee Receipt #$receiptNo • Book #$bookNo';
  }
  final raw = legacyWritten?.trim();
  if (raw == null || raw.isEmpty) return null;
  final match = RegExp(r'^([0-9]+)\s*/\s*([0-9]+)$').firstMatch(raw);
  if (match != null) {
    return 'Fee Receipt #${match.group(1)} • Book #${match.group(2)}';
  }
  return 'Book #$raw';
}

class FinanceLastPayment {
  final double amount;
  final String? date;
  final String? method;
  final String? receiptNumber;
  final String? writtenReceiptNumber;
  final int? feeReceiptNumber;
  final int? feeReceiptBookNumber;

  const FinanceLastPayment({
    required this.amount,
    this.date,
    this.method,
    this.receiptNumber,
    this.writtenReceiptNumber,
    this.feeReceiptNumber,
    this.feeReceiptBookNumber,
  });

  String? get formattedFeeReceiptLabel => _formatFeeReceiptLabel(
        feeReceiptNumber,
        feeReceiptBookNumber,
        writtenReceiptNumber,
      );

  factory FinanceLastPayment.fromJson(Map<String, dynamic> json) {
    return FinanceLastPayment(
      amount: _asDouble(json['amount']) ?? 0,
      date: _cleanString(json['date']),
      method: _cleanString(json['method']),
      receiptNumber: _cleanString(json['receipt_number']),
      writtenReceiptNumber: _cleanString(json['written_receipt_number']),
      feeReceiptNumber: _asInt(json['fee_receipt_number']),
      feeReceiptBookNumber: _asInt(json['fee_receipt_book_number']),
    );
  }
}

class FinanceSummary {
  final double totalFees;
  final double totalPaid;
  final double totalDue;
  final double overdue;
  final double creditBalance;
  final int openCount;
  final int overdueCount;
  final FinanceLastPayment? lastPayment;

  const FinanceSummary({
    this.totalFees = 0,
    this.totalPaid = 0,
    this.totalDue = 0,
    this.overdue = 0,
    this.creditBalance = 0,
    this.openCount = 0,
    this.overdueCount = 0,
    this.lastPayment,
  });

  factory FinanceSummary.fromJson(Map<String, dynamic>? json) {
    if (json == null || json.isEmpty) return const FinanceSummary();
    final last = json['last_payment'] as Map<String, dynamic>?;
    return FinanceSummary(
      totalFees: _asDouble(json['total_fees']) ?? 0,
      totalPaid: _asDouble(json['total_paid']) ?? 0,
      totalDue: _asDouble(json['total_due']) ?? 0,
      overdue: _asDouble(json['overdue']) ?? 0,
      creditBalance: _asDouble(json['credit_balance']) ?? 0,
      openCount: _asInt(json['open_count']) ?? 0,
      overdueCount: _asInt(json['overdue_count']) ?? 0,
      lastPayment: last != null ? FinanceLastPayment.fromJson(last) : null,
    );
  }
}

class FinanceObligationItem {
  final String id;
  final String type;
  final String? categoryName;
  final String description;
  final double amount;
  final double paidAmount;
  final double balance;
  final String? dueDate;
  final String? month;
  final String status;
  final bool isOverdue;
  final bool isWaived;

  const FinanceObligationItem({
    required this.id,
    required this.type,
    this.categoryName,
    required this.description,
    required this.amount,
    required this.paidAmount,
    required this.balance,
    this.dueDate,
    this.month,
    required this.status,
    this.isOverdue = false,
    this.isWaived = false,
  });

  factory FinanceObligationItem.fromJson(Map<String, dynamic> json) {
    return FinanceObligationItem(
      id: (json['id'] ?? '').toString(),
      type: (json['type'] ?? 'charge').toString(),
      categoryName: _cleanString(json['category_name']),
      description: _cleanString(json['description']) ?? 'Fee Charge',
      amount: _asDouble(json['amount']) ?? 0,
      paidAmount: _asDouble(json['paid_amount']) ?? 0,
      balance: _asDouble(json['balance']) ?? 0,
      dueDate: _cleanString(json['due_date']),
      month: _cleanString(json['month']),
      status: (_cleanString(json['status']) ?? 'open').toLowerCase(),
      isOverdue: json['is_overdue'] == true,
      isWaived: json['is_waived'] == true,
    );
  }
}

class FinancePaymentAllocation {
  final String id;
  final String description;
  final double amount;

  const FinancePaymentAllocation({
    required this.id,
    required this.description,
    required this.amount,
  });

  factory FinancePaymentAllocation.fromJson(Map<String, dynamic> json) {
    return FinancePaymentAllocation(
      id: (json['id'] ?? '').toString(),
      description: _cleanString(json['description']) ?? 'Fee allocation',
      amount: _asDouble(json['amount']) ?? 0,
    );
  }
}

class FinancePaymentSplit {
  final String id;
  final String method;
  final String? accountName;
  final double amount;
  final String? referenceNumber;

  const FinancePaymentSplit({
    required this.id,
    required this.method,
    this.accountName,
    required this.amount,
    this.referenceNumber,
  });

  factory FinancePaymentSplit.fromJson(Map<String, dynamic> json) {
    return FinancePaymentSplit(
      id: (json['id'] ?? '').toString(),
      method: (_cleanString(json['method']) ?? 'cash').toLowerCase(),
      accountName: _cleanString(json['account_name']),
      amount: _asDouble(json['amount']) ?? 0,
      referenceNumber: _cleanString(json['reference_number']),
    );
  }
}

class FinancePaymentItem {
  final String id;
  final double amount;
  final double allocatedAmount;
  final double unappliedAmount;
  final double refundedAmount;
  final String method;
  final String? receiptNumber;
  final String? writtenReceiptNumber;
  final int? feeReceiptNumber;
  final int? feeReceiptBookNumber;
  final String? date;
  final String? notes;
  final String? accountName;
  final List<FinancePaymentSplit> splits;
  final List<FinancePaymentAllocation> allocations;

  const FinancePaymentItem({
    required this.id,
    required this.amount,
    required this.allocatedAmount,
    required this.unappliedAmount,
    this.refundedAmount = 0,
    required this.method,
    this.receiptNumber,
    this.writtenReceiptNumber,
    this.feeReceiptNumber,
    this.feeReceiptBookNumber,
    this.date,
    this.notes,
    this.accountName,
    this.splits = const [],
    this.allocations = const [],
  });

  String? get formattedFeeReceiptLabel => _formatFeeReceiptLabel(
        feeReceiptNumber,
        feeReceiptBookNumber,
        writtenReceiptNumber,
      );

  factory FinancePaymentItem.fromJson(Map<String, dynamic> json) {
    final allocRaw = (json['allocations'] as List<dynamic>?) ?? const [];
    final splitRaw = (json['splits'] as List<dynamic>?) ?? const [];
    return FinancePaymentItem(
      id: (json['id'] ?? '').toString(),
      amount: _asDouble(json['amount']) ?? 0,
      allocatedAmount: _asDouble(json['allocated_amount']) ?? 0,
      unappliedAmount: _asDouble(json['unapplied_amount']) ?? 0,
      refundedAmount: _asDouble(json['refunded_amount']) ?? 0,
      method: (_cleanString(json['method']) ?? 'cash').toLowerCase(),
      receiptNumber: _cleanString(json['receipt_number']),
      writtenReceiptNumber: _cleanString(json['written_receipt_number']),
      feeReceiptNumber: _asInt(json['fee_receipt_number']),
      feeReceiptBookNumber: _asInt(json['fee_receipt_book_number']),
      date: _cleanString(json['date']),
      notes: _cleanString(json['notes']),
      accountName: _cleanString(json['account_name']),
      splits: splitRaw
          .whereType<Map<String, dynamic>>()
          .map(FinancePaymentSplit.fromJson)
          .toList(),
      allocations: allocRaw
          .whereType<Map<String, dynamic>>()
          .map(FinancePaymentAllocation.fromJson)
          .toList(),
    );
  }
}

class FinancePaymentAccount {
  final String id;
  final String accountHolder;
  final String accountType;
  final String? details;

  const FinancePaymentAccount({
    required this.id,
    required this.accountHolder,
    required this.accountType,
    this.details,
  });

  factory FinancePaymentAccount.fromJson(Map<String, dynamic> json) {
    return FinancePaymentAccount(
      id: (json['id'] ?? '').toString(),
      accountHolder: _cleanString(json['account_holder']) ?? 'School Account',
      accountType: (_cleanString(json['account_type']) ?? 'upi').toLowerCase(),
      details: _cleanString(json['details']),
    );
  }
}

class FinanceSectionData {
  final FinanceSummary summary;
  final List<FinanceObligationItem> obligations;
  final List<FinancePaymentItem> payments;
  final List<FinancePaymentAccount> paymentAccounts;

  const FinanceSectionData({
    this.summary = const FinanceSummary(),
    this.obligations = const [],
    this.payments = const [],
    this.paymentAccounts = const [],
  });

  factory FinanceSectionData.fromJson(Map<String, dynamic> json) {
    final root = (json['finance'] is Map<String, dynamic>)
        ? json['finance'] as Map<String, dynamic>
        : json;
    final oblRaw = (root['obligations'] as List<dynamic>?) ?? const [];
    final payRaw = (root['payments'] as List<dynamic>?) ?? const [];
    final accRaw = (root['payment_accounts'] as List<dynamic>?) ?? const [];
    return FinanceSectionData(
      summary: FinanceSummary.fromJson(
        root['summary'] as Map<String, dynamic>?,
      ),
      obligations: oblRaw
          .whereType<Map<String, dynamic>>()
          .map(FinanceObligationItem.fromJson)
          .toList(),
      payments: payRaw
          .whereType<Map<String, dynamic>>()
          .map(FinancePaymentItem.fromJson)
          .toList(),
      paymentAccounts: accRaw
          .whereType<Map<String, dynamic>>()
          .map(FinancePaymentAccount.fromJson)
          .toList(),
    );
  }
}

class DisciplineSummary {
  final int totalCount;
  final int unreadCount;
  final int activeCount;
  final String? latestReportedAt;

  const DisciplineSummary({
    this.totalCount = 0,
    this.unreadCount = 0,
    this.activeCount = 0,
    this.latestReportedAt,
  });

  factory DisciplineSummary.fromJson(Map<String, dynamic>? json) {
    if (json == null || json.isEmpty) return const DisciplineSummary();
    return DisciplineSummary(
      totalCount: _asInt(json['total_count']) ?? 0,
      unreadCount: _asInt(json['unread_count']) ?? 0,
      activeCount: _asInt(json['active_count']) ?? 0,
      latestReportedAt: _cleanString(json['latest_reported_at']),
    );
  }
}

class DisciplineActionItem {
  final String id;
  final String actionType;
  final String? instructions;
  final String? dueDate;
  final String status;
  final String? completedAt;

  const DisciplineActionItem({
    required this.id,
    required this.actionType,
    this.instructions,
    this.dueDate,
    required this.status,
    this.completedAt,
  });

  factory DisciplineActionItem.fromJson(Map<String, dynamic> json) {
    return DisciplineActionItem(
      id: (json['id'] ?? '').toString(),
      actionType: _cleanString(json['action_type']) ?? 'Corrective Action',
      instructions: _cleanString(json['instructions']),
      dueDate: _cleanString(json['due_date']),
      status: (_cleanString(json['status']) ?? 'not_started').toLowerCase(),
      completedAt: _cleanString(json['completed_at']),
    );
  }
}

class DisciplineEvidenceItem {
  final String id;
  final String? fileName;
  final String? fileUrl;
  final String? mimeType;
  final String? createdAt;

  const DisciplineEvidenceItem({
    required this.id,
    this.fileName,
    this.fileUrl,
    this.mimeType,
    this.createdAt,
  });

  factory DisciplineEvidenceItem.fromJson(Map<String, dynamic> json) {
    return DisciplineEvidenceItem(
      id: (json['id'] ?? '').toString(),
      fileName: _cleanString(json['file_name']),
      fileUrl: _cleanString(json['file_url']),
      mimeType: _cleanString(json['mime_type']),
      createdAt: _cleanString(json['created_at']),
    );
  }
}

class DisciplineIncidentItem {
  final String id;
  final String referenceNo;
  final String severity;
  final String status;
  final String? reportedAt;
  final String? location;
  final String shortDescription;
  final String? immediateAction;
  final String? studentPosition;
  final String parentNotificationStatus;
  final String categoryName;
  final String offenceName;
  final bool needsAcknowledgement;
  final List<DisciplineActionItem> actions;
  final List<DisciplineEvidenceItem> evidence;

  const DisciplineIncidentItem({
    required this.id,
    required this.referenceNo,
    required this.severity,
    required this.status,
    this.reportedAt,
    this.location,
    required this.shortDescription,
    this.immediateAction,
    this.studentPosition,
    required this.parentNotificationStatus,
    required this.categoryName,
    required this.offenceName,
    required this.needsAcknowledgement,
    this.actions = const [],
    this.evidence = const [],
  });

  factory DisciplineIncidentItem.fromJson(Map<String, dynamic> json) {
    final actionsRaw = (json['actions'] as List<dynamic>?) ?? const [];
    final evidenceRaw = (json['evidence'] as List<dynamic>?) ?? const [];
    final notifStatus =
        (_cleanString(json['parent_notification_status']) ?? 'message_sent')
            .toLowerCase();
    return DisciplineIncidentItem(
      id: (json['id'] ?? '').toString(),
      referenceNo: _cleanString(json['reference_no']) ?? '',
      severity: (_cleanString(json['severity']) ?? 'minor').toLowerCase(),
      status: (_cleanString(json['status']) ?? 'submitted').toLowerCase(),
      reportedAt: _cleanString(json['reported_at']),
      location: _cleanString(json['location']),
      shortDescription: _cleanString(json['short_description']) ?? '',
      immediateAction: _cleanString(json['immediate_action']),
      studentPosition: _cleanString(json['student_position']),
      parentNotificationStatus: notifStatus,
      categoryName: _cleanString(json['category_name']) ?? 'Disciplinary',
      offenceName: _cleanString(json['offence_name']) ?? 'Notice',
      needsAcknowledgement: json['needs_acknowledgement'] == true ||
          notifStatus != 'acknowledged',
      actions: actionsRaw
          .whereType<Map<String, dynamic>>()
          .map(DisciplineActionItem.fromJson)
          .toList(),
      evidence: evidenceRaw
          .whereType<Map<String, dynamic>>()
          .map(DisciplineEvidenceItem.fromJson)
          .toList(),
    );
  }
}

class DisciplineSectionData {
  final DisciplineSummary summary;
  final List<DisciplineIncidentItem> incidents;

  const DisciplineSectionData({
    this.summary = const DisciplineSummary(),
    this.incidents = const [],
  });

  factory DisciplineSectionData.fromJson(Map<String, dynamic> json) {
    final root = (json['discipline'] is Map<String, dynamic>)
        ? json['discipline'] as Map<String, dynamic>
        : json;
    final raw = (root['incidents'] as List<dynamic>?) ?? const [];
    return DisciplineSectionData(
      summary: DisciplineSummary.fromJson(
        root['summary'] as Map<String, dynamic>?,
      ),
      incidents: raw
          .whereType<Map<String, dynamic>>()
          .map(DisciplineIncidentItem.fromJson)
          .toList(),
    );
  }
}

class HomeSectionData {
  final int leaveDays;
  final int outsideLeaves;
  final int onCampusLeaves;
  final int institutionalLeaves;
  final int pendingLeavesCount;
  final LeaveStatusInfo leaveStatus;
  final FinanceSummary financeSummary;
  final DisciplineSummary disciplineSummary;
  final List<ExamRecord> recentExams;

  HomeSectionData({
    required this.leaveDays,
    required this.outsideLeaves,
    required this.onCampusLeaves,
    required this.institutionalLeaves,
    this.pendingLeavesCount = 0,
    this.leaveStatus = const LeaveStatusInfo(),
    this.financeSummary = const FinanceSummary(),
    this.disciplineSummary = const DisciplineSummary(),
    required this.recentExams,
  });

  factory HomeSectionData.fromJson(Map<String, dynamic> json) {
    final leaves = (json['leave_days'] as Map<String, dynamic>?) ?? const {};
    final examsRaw = (json['exams'] as List<dynamic>?) ?? const [];
    final outside = _asInt(leaves['outside'] ?? leaves['personal']) ?? 0;
    final onCampus = _asInt(leaves['on_campus']) ?? 0;
    final institutional = _asInt(leaves['institutional']) ?? 0;
    final total = _asInt(leaves['total'] ?? leaves['leave_days']) ??
        (outside + onCampus + institutional);
    return HomeSectionData(
      leaveDays: total,
      outsideLeaves: outside,
      onCampusLeaves: onCampus,
      institutionalLeaves: institutional,
      pendingLeavesCount: _asInt(json['pending_leaves_count']) ?? 0,
      leaveStatus: LeaveStatusInfo.fromJson(
        json['leave_status'] as Map<String, dynamic>?,
      ),
      financeSummary: FinanceSummary.fromJson(
        json['finance_summary'] as Map<String, dynamic>?,
      ),
      disciplineSummary: DisciplineSummary.fromJson(
        json['discipline_summary'] as Map<String, dynamic>?,
      ),
      recentExams: examsRaw
          .whereType<Map<String, dynamic>>()
          .map(ExamRecord.fromJson)
          .toList(),
    );
  }
}

class StudentBadge {
  final String id;
  final String category;
  final String style;
  final String? ribbon;
  final String shortLabel;
  final String title;
  final String? subtitle;
  final String description;
  final String? awardedOn;
  final String awardedLabel;
  final String icon;

  const StudentBadge({
    required this.id,
    required this.category,
    required this.style,
    this.ribbon,
    required this.shortLabel,
    required this.title,
    this.subtitle,
    required this.description,
    this.awardedOn,
    required this.awardedLabel,
    required this.icon,
  });

  factory StudentBadge.fromJson(Map<String, dynamic> json) {
    return StudentBadge(
      id: (json['id'] ?? '').toString(),
      category: (json['category'] ?? 'juz_milestone').toString(),
      style: (json['style'] ?? 'navy_gold').toString(),
      ribbon: _cleanString(json['ribbon']),
      shortLabel: (json['short_label'] ?? json['title'] ?? 'Badge').toString(),
      title: (json['title'] ?? 'Achievement Badge').toString(),
      subtitle: _cleanString(json['subtitle']),
      description: (json['description'] ?? '').toString(),
      awardedOn: _cleanString(json['awarded_on']),
      awardedLabel:
          (_cleanString(json['awarded_label']) ?? 'Achieved').toString(),
      icon: (json['icon'] ?? 'trophy').toString(),
    );
  }
}

String? _cleanString(dynamic value) {
  if (value == null) return null;
  final s = value.toString().trim();
  return s.isEmpty || s.toLowerCase() == 'null' ? null : s;
}

int? _asInt(dynamic value) {
  if (value == null) return null;
  if (value is int) return value;
  if (value is num) return value.toInt();
  return int.tryParse(value.toString());
}

double? _asDouble(dynamic value) {
  if (value == null) return null;
  if (value is double) return value;
  if (value is num) return value.toDouble();
  return double.tryParse(value.toString());
}
