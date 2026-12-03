import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../../services/parent_repository.dart';
import '../../widgets/status_widgets.dart';

class HomeTab extends StatelessWidget {
  final ParentRepository repository;
  final VoidCallback onOpenExams;
  final VoidCallback onOpenAttendance;

  const HomeTab({
    super.key,
    required this.repository,
    required this.onOpenExams,
    required this.onOpenAttendance,
  });

  @override
  Widget build(BuildContext context) {
    final child = repository.activeChild;
    final assessment = repository.assessmentData;
    final home = repository.homeData;
    final attendance = repository.attendanceData;

    final rankLabel = assessment?.rank != null
        ? '#${assessment!.rank} / ${assessment.totalStudents ?? '-'}'
        : '—';
    final pointsSub = assessment?.totalPoints != null
        ? '${assessment!.totalPoints!.toStringAsFixed(1)} pts'
        : 'Monthly evaluation';

    final gradeValue = assessment == null
        ? '—'
        : (assessment.gradeVisible
            ? (assessment.grade ?? '-')
            : 'Locked');
    final gradeSub = assessment == null
        ? 'Syncing...'
        : (assessment.gradeVisible
            ? (assessment.percentage != null
                ? '${assessment.percentage!.toStringAsFixed(1)}% score'
                : 'Visible now')
            : 'Opens ${assessment.gradeAvailableOn ?? 'month-end'}');

    final leaveTotal = home?.leaveDays ?? 0;
    final leaveSub = home != null
        ? 'Personal: ${home.personalLeaves} • Official: ${home.institutionalLeaves}'
        : 'Current month';

    final attPct = attendance != null
        ? '${attendance.percentage.toStringAsFixed(1)}%'
        : '—';
    final attSub = attendance?.attendanceLabel ?? 'Tap to view sessions';

    return RefreshIndicator(
      onRefresh: repository.refreshInBackground,
      child: ListView(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 28),
        children: [
          if (child != null)
            Container(
              padding: const EdgeInsets.all(18),
              decoration: BoxDecoration(
                gradient: const LinearGradient(
                  colors: [AppColors.emeraldDark, AppColors.emerald],
                  begin: Alignment.topLeft,
                  end: Alignment.bottomRight,
                ),
                borderRadius: BorderRadius.circular(20),
              ),
              child: Row(
                children: [
                  CircleAvatar(
                    radius: 26,
                    backgroundColor: Colors.white.withValues(alpha: 0.2),
                    child: Text(
                      child.name.isNotEmpty ? child.name[0].toUpperCase() : 'S',
                      style: const TextStyle(
                        color: Colors.white,
                        fontSize: 22,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                  ),
                  const SizedBox(width: 14),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          child.name,
                          style: const TextStyle(
                            color: Colors.white,
                            fontSize: 17,
                            fontWeight: FontWeight.w800,
                          ),
                        ),
                        const SizedBox(height: 4),
                        Text(
                          '${child.admNo} • ${child.standard ?? child.hifzStandard ?? 'Student'}'
                          '${child.isHafiz ? ' • Hafiz' : ''}',
                          style: const TextStyle(
                            color: Color(0xFFD6EDE7),
                            fontSize: 12.5,
                          ),
                        ),
                        if (child.completedJuz != null ||
                            child.totalPages != null) ...[
                          const SizedBox(height: 4),
                          Text(
                            'Juz Completed: ${child.completedJuz ?? 0}'
                            '${child.totalPages != null ? ' • Total Pages: ${child.totalPages!.toStringAsFixed(0)}' : ''}',
                            style: const TextStyle(
                              color: Color(0xFFF6E7B4),
                              fontSize: 11.5,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                        ],
                      ],
                    ),
                  ),
                ],
              ),
            ),
          const SizedBox(height: 14),
          GridView.count(
            crossAxisCount: 2,
            mainAxisSpacing: 10,
            crossAxisSpacing: 10,
            childAspectRatio: 1.38,
            shrinkWrap: true,
            physics: const NeverScrollableScrollPhysics(),
            children: [
              MetricTile(
                label: 'Class Rank',
                value: rankLabel,
                subtitle: pointsSub,
                icon: Icons.emoji_events_outlined,
                accent: AppColors.gold,
              ),
              MetricTile(
                label: 'Monthly Grade',
                value: gradeValue,
                subtitle: gradeSub,
                icon: Icons.workspace_premium_outlined,
                accent: AppColors.emerald,
              ),
              InkWell(
                onTap: onOpenAttendance,
                borderRadius: BorderRadius.circular(16),
                child: MetricTile(
                  label: 'Attendance',
                  value: attPct,
                  subtitle: attSub,
                  icon: Icons.fact_check_outlined,
                  accent: const Color(0xFF1E6FB8),
                ),
              ),
              MetricTile(
                label: 'Leaves This Month',
                value: '$leaveTotal',
                subtitle: leaveSub,
                icon: Icons.event_busy_outlined,
                accent: const Color(0xFFB55D1B),
              ),
            ],
          ),
          const SizedBox(height: 14),
          FilledButton.icon(
            onPressed: () => _openLeaveSheet(context),
            style: FilledButton.styleFrom(
              backgroundColor: AppColors.emeraldDark,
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
                      final pass = exam.grade.toUpperCase() != 'F';
                      return Padding(
                        padding: const EdgeInsets.only(bottom: 10),
                        child: Container(
                          padding: const EdgeInsets.all(12),
                          decoration: BoxDecoration(
                            color: AppColors.surface,
                            borderRadius: BorderRadius.circular(12),
                            border: Border.all(color: AppColors.border),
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
                                      '${exam.totalObtained.toStringAsFixed(1)} / ${exam.totalMax.toStringAsFixed(0)} (${exam.percentage.toStringAsFixed(1)}%)',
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
                                  color: pass
                                      ? AppColors.emeraldSoft
                                      : const Color(0xFFFFEBEE),
                                  borderRadius: BorderRadius.circular(10),
                                ),
                                child: Text(
                                  exam.grade,
                                  style: TextStyle(
                                    fontWeight: FontWeight.w800,
                                    color: pass
                                        ? AppColors.emeraldDark
                                        : const Color(0xFF9E1F28),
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

  Future<void> _openLeaveSheet(BuildContext context) async {
    var start = DateTime.now().add(const Duration(hours: 2));
    var end = start.add(const Duration(days: 1));
    final reasonCtrl = TextEditingController();
    var submitting = false;

    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(22)),
      ),
      builder: (ctx) {
        return StatefulBuilder(
          builder: (ctx, setModalState) {
            Future<void> pickStart() async {
              final d = await showDatePicker(
                context: ctx,
                initialDate: start,
                firstDate: DateTime.now().subtract(const Duration(days: 1)),
                lastDate: DateTime.now().add(const Duration(days: 90)),
              );
              if (d == null) return;
              if (!ctx.mounted) return;
              final t = await showTimePicker(
                context: ctx,
                initialTime: TimeOfDay.fromDateTime(start),
              );
              setModalState(() {
                start = DateTime(
                  d.year,
                  d.month,
                  d.day,
                  t?.hour ?? start.hour,
                  t?.minute ?? start.minute,
                );
                if (!end.isAfter(start)) {
                  end = start.add(const Duration(hours: 12));
                }
              });
            }

            Future<void> pickEnd() async {
              final d = await showDatePicker(
                context: ctx,
                initialDate: end.isAfter(start) ? end : start,
                firstDate: start,
                lastDate: DateTime.now().add(const Duration(days: 120)),
              );
              if (d == null) return;
              if (!ctx.mounted) return;
              final t = await showTimePicker(
                context: ctx,
                initialTime: TimeOfDay.fromDateTime(end),
              );
              setModalState(() {
                end = DateTime(
                  d.year,
                  d.month,
                  d.day,
                  t?.hour ?? end.hour,
                  t?.minute ?? end.minute,
                );
              });
            }

            return Padding(
              padding: EdgeInsets.fromLTRB(
                18,
                18,
                18,
                MediaQuery.of(ctx).viewInsets.bottom + 20,
              ),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  const Text(
                    'Out-Campus Leave Request',
                    style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800),
                  ),
                  const SizedBox(height: 12),
                  ListTile(
                    contentPadding: EdgeInsets.zero,
                    leading: const Icon(Icons.schedule_rounded),
                    title: const Text('Exit Date & Time'),
                    subtitle: Text(DateFormat('dd MMM yyyy, hh:mm a').format(start)),
                    trailing: TextButton(
                      onPressed: pickStart,
                      child: const Text('Change'),
                    ),
                  ),
                  ListTile(
                    contentPadding: EdgeInsets.zero,
                    leading: const Icon(Icons.event_available_rounded),
                    title: const Text('Expected Return'),
                    subtitle: Text(DateFormat('dd MMM yyyy, hh:mm a').format(end)),
                    trailing: TextButton(
                      onPressed: pickEnd,
                      child: const Text('Change'),
                    ),
                  ),
                  TextField(
                    controller: reasonCtrl,
                    maxLines: 2,
                    decoration: const InputDecoration(
                      labelText: 'Reason (optional)',
                      border: OutlineInputBorder(),
                    ),
                  ),
                  const SizedBox(height: 14),
                  FilledButton(
                    onPressed: submitting
                        ? null
                        : () async {
                            setModalState(() => submitting = true);
                            try {
                              final msg = await repository.submitLeaveRequest(
                                start: start,
                                end: end,
                                reason: reasonCtrl.text,
                              );
                              if (!ctx.mounted) return;
                              Navigator.of(ctx).pop();
                              ScaffoldMessenger.of(context).showSnackBar(
                                SnackBar(content: Text(msg)),
                              );
                            } catch (e) {
                              setModalState(() => submitting = false);
                              if (!ctx.mounted) return;
                              ScaffoldMessenger.of(context).showSnackBar(
                                SnackBar(content: Text(e.toString())),
                              );
                            }
                          },
                    style: FilledButton.styleFrom(
                      backgroundColor: AppColors.emeraldDark,
                      padding: const EdgeInsets.symmetric(vertical: 14),
                    ),
                    child: submitting
                        ? const SizedBox(
                            height: 18,
                            width: 18,
                            child: CircularProgressIndicator(
                              strokeWidth: 2,
                              color: Colors.white,
                            ),
                          )
                        : const Text('Submit Leave Request'),
                  ),
                ],
              ),
            );
          },
        );
      },
    );
  }
}
