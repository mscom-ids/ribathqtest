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
      photoUrl: json['photo_url']?.toString(),
      standard: json['standard']?.toString(),
      hifzStandard: json['hifz_standard']?.toString(),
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
  final bool isHafiz;
  final String? dob;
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
    this.isHafiz = false,
    this.dob,
    this.hifzMentor,
    this.schoolMentor,
    this.madrasaMentor,
  });

  factory StudentProfileData.fromJson(Map<String, dynamic> json) {
    return StudentProfileData(
      admNo: (json['adm_no'] ?? '').toString(),
      name: (json['name'] ?? '').toString(),
      photoUrl: json['photo_url']?.toString(),
      batchYear: json['batch_year']?.toString(),
      standard: json['standard']?.toString(),
      hifzStandard: json['hifz_standard']?.toString(),
      isHafiz: json['is_hafiz'] == true,
      dob: json['dob']?.toString(),
      hifzMentor: json['hifz_mentor']?.toString(),
      schoolMentor: json['school_mentor']?.toString(),
      madrasaMentor: json['madrasa_mentor']?.toString(),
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

  ExamSubjectItem({
    required this.subjectId,
    required this.subject,
    required this.marksObtained,
    required this.maxMarks,
    required this.minMarks,
    required this.percentage,
  });

  factory ExamSubjectItem.fromJson(Map<String, dynamic> json) {
    return ExamSubjectItem(
      subjectId: (json['subject_id'] ?? '').toString(),
      subject: (json['subject'] ?? '').toString(),
      marksObtained: _asDouble(json['marks_obtained']) ?? 0,
      maxMarks: _asDouble(json['max_marks']) ?? 0,
      minMarks: _asDouble(json['min_marks']) ?? 0,
      percentage: _asInt(json['percentage']) ?? 0,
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

class AttendanceSessionRow {
  final String session;
  final int effectiveTotal;
  final int attended;
  final int present;
  final int late;
  final int absent;
  final int leave;

  AttendanceSessionRow({
    required this.session,
    required this.effectiveTotal,
    required this.attended,
    required this.present,
    required this.late,
    required this.absent,
    required this.leave,
  });

  factory AttendanceSessionRow.fromJson(Map<String, dynamic> json) {
    return AttendanceSessionRow(
      session: (json['session'] ?? 'Session').toString(),
      effectiveTotal: _asInt(json['effective_total']) ?? 0,
      attended: _asInt(json['attended']) ?? 0,
      present: _asInt(json['present']) ?? 0,
      late: _asInt(json['late']) ?? 0,
      absent: _asInt(json['absent']) ?? 0,
      leave: _asInt(json['leave']) ?? 0,
    );
  }
}

class AttendanceSectionData {
  final int plannedClasses;
  final int cancelledClasses;
  final int effectiveClasses;
  final int attendedClasses;
  final int presentClasses;
  final int lateClasses;
  final int absentClasses;
  final int leaveClasses;
  final String attendanceLabel;
  final List<AttendanceSessionRow> sessions;

  AttendanceSectionData({
    required this.plannedClasses,
    required this.cancelledClasses,
    required this.effectiveClasses,
    required this.attendedClasses,
    required this.presentClasses,
    required this.lateClasses,
    required this.absentClasses,
    required this.leaveClasses,
    required this.attendanceLabel,
    required this.sessions,
  });

  double get percentage =>
      effectiveClasses > 0 ? (attendedClasses / effectiveClasses) * 100 : 0;

  factory AttendanceSectionData.fromJson(Map<String, dynamic> json) {
    final att = (json['attendance'] as Map<String, dynamic>?) ?? const {};
    final rawSessions = (att['sessions'] as List<dynamic>?) ?? const [];
    return AttendanceSectionData(
      plannedClasses: _asInt(att['plannedClasses']) ?? 0,
      cancelledClasses: _asInt(att['cancelledClasses']) ?? 0,
      effectiveClasses: _asInt(att['effectiveClasses']) ?? 0,
      attendedClasses: _asInt(att['attendedClasses']) ?? 0,
      presentClasses: _asInt(att['presentClasses']) ?? 0,
      lateClasses: _asInt(att['lateClasses']) ?? 0,
      absentClasses: _asInt(att['absentClasses']) ?? 0,
      leaveClasses: _asInt(att['leaveClasses']) ?? 0,
      attendanceLabel: (att['attendanceLabel'] ?? '0 / 0').toString(),
      sessions: rawSessions
          .whereType<Map<String, dynamic>>()
          .map(AttendanceSessionRow.fromJson)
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
  final List<Map<String, dynamic>> weekly;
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
      weekly: weeklyRaw.whereType<Map<String, dynamic>>().toList(),
      pastReports: reportsRaw.whereType<Map<String, dynamic>>().toList(),
    );
  }
}

class HomeSectionData {
  final int leaveDays;
  final int personalLeaves;
  final int institutionalLeaves;
  final List<ExamRecord> recentExams;

  HomeSectionData({
    required this.leaveDays,
    required this.personalLeaves,
    required this.institutionalLeaves,
    required this.recentExams,
  });

  factory HomeSectionData.fromJson(Map<String, dynamic> json) {
    final leaves = (json['leave_days'] as Map<String, dynamic>?) ?? const {};
    final examsRaw = (json['exams'] as List<dynamic>?) ?? const [];
    return HomeSectionData(
      leaveDays: _asInt(leaves['total'] ?? leaves['leave_days']) ?? 0,
      personalLeaves: _asInt(leaves['personal']) ?? 0,
      institutionalLeaves: _asInt(leaves['institutional']) ?? 0,
      recentExams: examsRaw
          .whereType<Map<String, dynamic>>()
          .map(ExamRecord.fromJson)
          .toList(),
    );
  }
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
