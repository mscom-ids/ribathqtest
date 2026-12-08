import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../../models/parent_models.dart';
import '../../services/parent_repository.dart';
import '../../widgets/leave_widgets.dart';
import '../../widgets/status_widgets.dart';

class HomeTab extends StatelessWidget {
  final ParentRepository repository;
  final VoidCallback onOpenExams;
  final VoidCallback onOpenAttendance;
  final VoidCallback onOpenLeaves;
  final VoidCallback onOpenProfile;
  final VoidCallback? onOpenFinance;
  final VoidCallback? onOpenDiscipline;

  const HomeTab({
    super.key,
    required this.repository,
    required this.onOpenExams,
    required this.onOpenAttendance,
    required this.onOpenLeaves,
    required this.onOpenProfile,
    this.onOpenFinance,
    this.onOpenDiscipline,
  });

  @override
  Widget build(BuildContext context) {
    final child = repository.activeChild;
    final profile = repository.profileData;
    final assessment = repository.assessmentData;
    final home = repository.homeData;
    final attendance = repository.attendanceData;
    final hifz = repository.hifzData;

    final isHafiz = profile?.isHafiz ?? child?.isHafiz ?? false;
    final academicClass = profile?.standard ?? child?.standard;
    final hifzClass = profile?.hifzStandard ?? child?.hifzStandard;
    final classLabel = (hifzClass != null &&
            hifzClass.isNotEmpty &&
            academicClass != null &&
            academicClass.isNotEmpty &&
            hifzClass != academicClass)
        ? '$academicClass • Hifz: $hifzClass'
        : (hifzClass?.isNotEmpty == true
            ? hifzClass!
            : (academicClass?.isNotEmpty == true ? academicClass! : '—'));

    final completedJuz =
        isHafiz ? 30 : (child?.completedJuz ?? hifz?.completedJuz);
    final juzLabel = completedJuz != null ? '$completedJuz / 30' : '— / 30';
    final mentorLabel = (profile?.hifzMentor?.trim().isNotEmpty == true)
        ? profile!.hifzMentor!
        : '—';

    final String scoreTitle;
    final String scoreValue;
    final String scoreSub;
    if (assessment?.rank != null) {
      scoreTitle = 'Class Rank';
      scoreValue = '#${assessment!.rank} / ${assessment.totalStudents ?? '-'}';
      scoreSub = assessment.totalPoints != null
          ? '${assessment.totalPoints!.toStringAsFixed(1)} pts'
          : 'Published rank';
    } else {
      scoreTitle = 'Monthly Score';
      scoreValue = assessment?.totalPoints != null
          ? '${assessment!.totalPoints!.toStringAsFixed(1)} pts'
          : (repository.isPrefetchingSecondary ? '—' : '—');
      scoreSub = 'Rank opens 10th, 20th & month-end';
    }

    final gradeValue = assessment == null
        ? '—'
        : (assessment.gradeVisible ? (assessment.grade ?? '-') : 'Pending');
    final gradeSub = assessment == null
        ? 'Checking monthly grade'
        : (assessment.gradeVisible
            ? (assessment.percentage != null
                ? '${assessment.percentage!.toStringAsFixed(1)}% score'
                : 'Visible now')
            : 'Opens ${assessment.gradeAvailableOn ?? 'month-end'}');
    final monthlyGradeStyle = (assessment != null && assessment.gradeVisible)
        ? GradeVisualStyle.resolve(assessment.grade)
        : null;

    final leaveTotal = home?.leaveDays ?? 0;
    final leaveSub = home != null
        ? 'Out: ${home.outsideLeaves} • Campus: ${home.onCampusLeaves} • Off: ${home.institutionalLeaves}'
        : 'Tap for history';
    final leaveStatus = home?.leaveStatus ??
        repository.leavesData?.leaveStatus ??
        const LeaveStatusInfo();
    final photoUrl = profile?.photoUrl ?? child?.photoUrl;

    final attPct = attendance != null
        ? '${attendance.percentage.toStringAsFixed(1)}%'
        : '—';
    final attSub = attendance != null
        ? '${attendance.attendedClasses} / ${attendance.effectiveClasses} attended'
        : 'Tap for sessions';
    final pendingFeeAmount = home?.financeSummary.totalDue ?? 0;
    final overdueFeeAmount = home?.financeSummary.overdue ?? 0;

    return RefreshIndicator(
      onRefresh: repository.refreshInBackground,
      child: ListView(
        padding: const EdgeInsets.fromLTRB(16, 10, 16, 100),
        children: [
          if (pendingFeeAmount > 0 && onOpenFinance != null) ...[
            Material(
              color: Colors.transparent,
              child: InkWell(
                onTap: onOpenFinance,
                borderRadius: BorderRadius.circular(14),
                child: Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 14,
                    vertical: 11,
                  ),
                  decoration: BoxDecoration(
                    gradient: const LinearGradient(
                      colors: [Color(0xFFFEF2F2), Color(0xFFFFF7ED)],
                      begin: Alignment.centerLeft,
                      end: Alignment.centerRight,
                    ),
                    borderRadius: BorderRadius.circular(14),
                    border: Border.all(
                      color: const Color(0xFFFCA5A5),
                      width: 1.3,
                    ),
                    boxShadow: const [
                      BoxShadow(
                        color: Color(0x14DC2626),
                        blurRadius: 10,
                        offset: Offset(0, 3),
                      ),
                    ],
                  ),
                  child: Row(
                    children: [
                      Container(
                        padding: const EdgeInsets.all(7),
                        decoration: BoxDecoration(
                          color: AppColors.dangerSoft,
                          borderRadius: BorderRadius.circular(10),
                        ),
                        child: const Icon(
                          Icons.account_balance_wallet_rounded,
                          size: 18,
                          color: AppColors.danger,
                        ),
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              overdueFeeAmount > 0
                                  ? 'Fee Overdue • ${NumberFormat.currency(locale: 'en_IN', symbol: '₹', decimalDigits: 0).format(pendingFeeAmount)} (${NumberFormat.currency(locale: 'en_IN', symbol: '₹', decimalDigits: 0).format(overdueFeeAmount)} overdue)'
                                  : 'Fee Payment Pending • ${NumberFormat.currency(locale: 'en_IN', symbol: '₹', decimalDigits: 0).format(pendingFeeAmount)}',
                              style: const TextStyle(
                                fontSize: 13.5,
                                fontWeight: FontWeight.w800,
                                color: Color(0xFF991B1B),
                              ),
                            ),
                            const SizedBox(height: 1),
                            const Text(
                              'Tap to view due charges & receipts',
                              style: TextStyle(
                                fontSize: 11.5,
                                fontWeight: FontWeight.w600,
                                color: Color(0xFFB91C1C),
                              ),
                            ),
                          ],
                        ),
                      ),
                      Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 9,
                          vertical: 5,
                        ),
                        decoration: BoxDecoration(
                          color: AppColors.danger,
                          borderRadius: BorderRadius.circular(8),
                        ),
                        child: const Text(
                          'View',
                          style: TextStyle(
                            color: Colors.white,
                            fontSize: 11.5,
                            fontWeight: FontWeight.w800,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
            const SizedBox(height: 10),
          ],
          if (child != null)
            Container(
              padding: const EdgeInsets.all(18),
              decoration: BoxDecoration(
                gradient: AppColors.heroGradient,
                borderRadius: BorderRadius.circular(20),
                boxShadow: const [
                  BoxShadow(
                    color: Color(0x331E3A8A),
                    blurRadius: 18,
                    offset: Offset(0, 8),
                  ),
                ],
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      GestureDetector(
                        onTap: onOpenProfile,
                        child: StudentAvatar(
                          name: profile?.name ?? child.name,
                          photoUrl: photoUrl,
                          apiBaseUrl: repository.apiClient.baseUrl,
                          size: 56,
                          backgroundColor: Colors.white.withValues(alpha: 0.2),
                          foregroundColor: Colors.white,
                          borderColor: Colors.white.withValues(alpha: 0.45),
                          borderWidth: 2,
                        ),
                      ),
                      const SizedBox(width: 14),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              profile?.name ?? child.name,
                              style: const TextStyle(
                                color: Colors.white,
                                fontSize: 17,
                                fontWeight: FontWeight.w800,
                              ),
                            ),
                            const SizedBox(height: 4),
                            Text(
                              'Adm No: ${child.admNo} • ${isHafiz ? '✦ Hafiz' : 'Memorizing'}',
                              style: const TextStyle(
                                color: Color(0xFFDBEAFE),
                                fontSize: 12.5,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 14),
                  Row(
                    children: [
                      Expanded(
                        child: _HeroInfoBox(
                          label: 'Class',
                          value: classLabel,
                        ),
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: _HeroInfoBox(
                          label: 'Total Juz Memorized',
                          value: juzLabel,
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 10),
                  _HeroInfoBox(
                    label: 'Hifz Mentor',
                    value: mentorLabel,
                  ),
                ],
              ),
            ),
          const SizedBox(height: 12),
          CampusPresenceCard(
            status: leaveStatus,
            onViewLeaves: onOpenLeaves,
          ),
          const SizedBox(height: 12),
          GridView(
            gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
              crossAxisCount: 2,
              mainAxisSpacing: 10,
              crossAxisSpacing: 10,
              mainAxisExtent: 136,
            ),
            shrinkWrap: true,
            physics: const NeverScrollableScrollPhysics(),
            children: [
              MetricTile(
                label: scoreTitle,
                value: scoreValue,
                subtitle: scoreSub,
                icon: Icons.emoji_events_outlined,
                accent: AppColors.gold,
              ),
              MetricTile(
                label: 'Monthly Grade',
                value: gradeValue,
                subtitle: gradeSub,
                icon: Icons.workspace_premium_outlined,
                accent: monthlyGradeStyle?.fg ?? AppColors.richBrown,
              ),
              InkWell(
                onTap: onOpenAttendance,
                borderRadius: BorderRadius.circular(16),
                child: MetricTile(
                  label: 'Attendance',
                  value: attPct,
                  subtitle: attSub,
                  icon: Icons.fact_check_outlined,
                  accent: AppColors.wine,
                ),
              ),
              InkWell(
                onTap: onOpenLeaves,
                borderRadius: BorderRadius.circular(16),
                child: MetricTile(
                  label: 'Leaves This Month',
                  value: '$leaveTotal',
                  subtitle: leaveSub,
                  icon: Icons.event_busy_outlined,
                  accent: AppColors.wineMid,
                ),
              ),
            ],
          ),
          if (onOpenFinance != null || onOpenDiscipline != null) ...[
            const SizedBox(height: 10),
            Row(
              children: [
                if (onOpenFinance != null)
                  Expanded(
                    child: _QuickServiceCard(
                      icon: Icons.account_balance_wallet_outlined,
                      title: 'Fees Balance',
                      value: (home?.financeSummary.totalDue ?? 0) > 0
                          ? NumberFormat.currency(
                              locale: 'en_IN',
                              symbol: '₹',
                              decimalDigits: 0,
                            ).format(home!.financeSummary.totalDue)
                          : 'Paid',
                      badge: (home?.financeSummary.totalDue ?? 0) > 0
                          ? 'DUE'
                          : 'CLEAR',
                      accent: (home?.financeSummary.totalDue ?? 0) > 0
                          ? AppColors.danger
                          : AppColors.emerald,
                      badgeBg: (home?.financeSummary.totalDue ?? 0) > 0
                          ? AppColors.dangerSoft
                          : AppColors.emeraldSoft,
                      onTap: onOpenFinance!,
                    ),
                  ),
                if (onOpenFinance != null && onOpenDiscipline != null)
                  const SizedBox(width: 10),
                if (onOpenDiscipline != null)
                  Expanded(
                    child: _QuickServiceCard(
                      icon: Icons.gavel_outlined,
                      title: 'Discipline',
                      value: (home?.disciplineSummary.unreadCount ?? 0) > 0
                          ? '${home!.disciplineSummary.unreadCount} New'
                          : (home?.disciplineSummary.activeCount ?? 0) > 0
                              ? '${home!.disciplineSummary.activeCount} Active'
                              : 'Clear',
                      badge: (home?.disciplineSummary.unreadCount ?? 0) > 0
                          ? 'REPLY'
                          : (home?.disciplineSummary.activeCount ?? 0) > 0
                              ? 'ACTIVE'
                              : null,
                      accent: (home?.disciplineSummary.unreadCount ?? 0) > 0
                          ? AppColors.danger
                          : AppColors.wineDeep,
                      badgeBg: (home?.disciplineSummary.unreadCount ?? 0) > 0
                          ? AppColors.dangerSoft
                          : AppColors.wineSoft,
                      onTap: onOpenDiscipline!,
                    ),
                  ),
              ],
            ),
          ],
          const SizedBox(height: 14),
          FilledButton.icon(
            onPressed: () => openOutCampusLeaveSheet(context, repository),
            style: FilledButton.styleFrom(
              backgroundColor: AppColors.wineDeep,
              foregroundColor: Colors.white,
              padding: const EdgeInsets.symmetric(vertical: 14),
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(14),
              ),
            ),
            icon: const Icon(Icons.flight_takeoff_rounded),
            label: const Text(
              'Request Out-Campus Leave',
              style: TextStyle(fontWeight: FontWeight.w700, fontSize: 14.5),
            ),
          ),
          const SizedBox(height: 16),
          SectionCard(
            title: 'Recent Exam Results',
            trailing: TextButton(
              onPressed: onOpenExams,
              child: const Text('See All'),
            ),
            child: (home?.recentExams ?? const []).isEmpty
                ? const Text(
                    'No finalized exam records posted yet.',
                    style: TextStyle(color: AppColors.textMuted, fontSize: 13),
                  )
                : Column(
                    children: home!.recentExams.take(3).map((exam) {
                      final gradeStyle = GradeVisualStyle.resolve(exam.grade);
                      return Padding(
                        padding: const EdgeInsets.only(bottom: 10),
                        child: Container(
                          padding: const EdgeInsets.all(12),
                          decoration: BoxDecoration(
                            color: gradeStyle.isFail
                                ? const Color(0xFFFEF2F2)
                                : AppColors.surface,
                            borderRadius: BorderRadius.circular(12),
                            border: Border.all(
                              color: gradeStyle.isFail
                                  ? const Color(0xFFFCA5A5)
                                  : AppColors.border,
                            ),
                          ),
                          child: Row(
                            children: [
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      exam.title,
                                      style: const TextStyle(
                                        fontWeight: FontWeight.w700,
                                        color: AppColors.textPrimary,
                                      ),
                                    ),
                                    const SizedBox(height: 3),
                                    Text(
                                      '${exam.totalObtained.toStringAsFixed(1)} / ${exam.totalMax.toStringAsFixed(0)} (${exam.percentage.toStringAsFixed(1)}%)${exam.hasAbsent ? ' • ${exam.absentCount} Absent' : ''}',
                                      style: const TextStyle(
                                        fontSize: 12.5,
                                        color: AppColors.textMuted,
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                              Container(
                                padding: const EdgeInsets.symmetric(
                                    horizontal: 10, vertical: 6),
                                decoration: BoxDecoration(
                                  color: gradeStyle.bg,
                                  borderRadius: BorderRadius.circular(10),
                                  border: Border.all(
                                    color: gradeStyle.border.withValues(alpha: 0.7),
                                  ),
                                ),
                                child: Text(
                                  exam.grade,
                                  style: TextStyle(
                                    fontWeight: FontWeight.w800,
                                    color: gradeStyle.fg,
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ),
                      );
                    }).toList(),
                  ),
          ),
        ],
      ),
    );
  }
}

class _HeroInfoBox extends StatelessWidget {
  final String label;
  final String value;

  const _HeroInfoBox({required this.label, required this.value});

  @override
  Widget build(BuildContext context) {
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
      decoration: BoxDecoration(
        color: Colors.white.withValues(alpha: 0.13),
        borderRadius: BorderRadius.circular(12),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            label,
            style: const TextStyle(
              color: Color(0xFFDBEAFE),
              fontSize: 11,
              fontWeight: FontWeight.w600,
            ),
          ),
          const SizedBox(height: 2),
          Text(
            value,
            style: const TextStyle(
              color: Colors.white,
              fontSize: 13.5,
              fontWeight: FontWeight.w800,
            ),
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
          ),
        ],
      ),
    );
  }
}

class _QuickServiceCard extends StatelessWidget {
  final IconData icon;
  final String title;
  final String value;
  final String? badge;
  final Color accent;
  final Color badgeBg;
  final VoidCallback onTap;

  const _QuickServiceCard({
    required this.icon,
    required this.title,
    required this.value,
    this.badge,
    required this.accent,
    required this.badgeBg,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: AppColors.border),
      ),
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(16),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 13, vertical: 12),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Icon(icon, size: 17, color: accent),
                  const SizedBox(width: 6),
                  Expanded(
                    child: Text(
                      title,
                      style: const TextStyle(
                        fontSize: 11.5,
                        fontWeight: FontWeight.w700,
                        color: AppColors.textMuted,
                      ),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                  ),
                  if (badge != null)
                    Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 6,
                        vertical: 2,
                      ),
                      decoration: BoxDecoration(
                        color: badgeBg,
                        borderRadius: BorderRadius.circular(6),
                      ),
                      child: Text(
                        badge!,
                        style: TextStyle(
                          fontSize: 9.5,
                          fontWeight: FontWeight.w800,
                          color: accent,
                        ),
                      ),
                    ),
                ],
              ),
              const SizedBox(height: 6),
              Row(
                children: [
                  Expanded(
                    child: Text(
                      value,
                      style: TextStyle(
                        fontSize: 16,
                        fontWeight: FontWeight.w800,
                        color: accent,
                      ),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                  ),
                  const Icon(
                    Icons.chevron_right_rounded,
                    size: 18,
                    color: AppColors.textMuted,
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}
