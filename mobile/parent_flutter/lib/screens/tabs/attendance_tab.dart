import 'package:flutter/material.dart';

import '../../services/parent_repository.dart';
import '../../widgets/status_widgets.dart';

class AttendanceTab extends StatelessWidget {
  final ParentRepository repository;
  const AttendanceTab({super.key, required this.repository});

  @override
  Widget build(BuildContext context) {
    final att = repository.attendanceData;
    return RefreshIndicator(
      onRefresh: repository.refreshInBackground,
      child: ListView(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 28),
        children: [
          if (att == null)
            const EmptySectionCard(
              icon: Icons.fact_check_outlined,
              title: 'No attendance data cached yet',
              subtitle:
                  'Pull down when online to download attendance for this month.',
            )
          else ...[
            SectionCard(
              title: 'Monthly Attendance Summary',
              trailing: Container(
                padding:
                    const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                decoration: BoxDecoration(
                  color: AppColors.emeraldSoft,
                  borderRadius: BorderRadius.circular(999),
                ),
                child: Text(
                  '${att.percentage.toStringAsFixed(1)}%',
                  style: const TextStyle(
                    fontWeight: FontWeight.w800,
                    color: AppColors.emeraldDark,
                  ),
                ),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  ClipRRect(
                    borderRadius: BorderRadius.circular(8),
                    child: LinearProgressIndicator(
                      value: (att.percentage / 100).clamp(0.0, 1.0),
                      minHeight: 10,
                      backgroundColor: AppColors.surface,
                      color: AppColors.emerald,
                    ),
                  ),
                  const SizedBox(height: 12),
                  Text(
                    'Attended ${att.attendedClasses} / ${att.effectiveClasses} classes'
                    '${att.cancelledClasses > 0 ? ' (${att.cancelledClasses} cancelled)' : ''}',
                    style: const TextStyle(
                      fontSize: 12.5,
                      color: AppColors.textMuted,
                    ),
                  ),
                  const SizedBox(height: 12),
                  Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: [
                      _PillStat('Attended', att.attendedClasses, AppColors.emerald),
                      _PillStat('Not Attended', att.notAttendedClasses,
                          const Color(0xFFB3261E)),
                      _PillStat('Late', att.lateClasses, AppColors.gold),
                      if (att.pendingClasses > 0)
                        _PillStat('Pending', att.pendingClasses,
                            const Color(0xFF1E6FB8)),
                      if (att.leaveClasses > 0)
                        _PillStat('Leave', att.leaveClasses,
                            const Color(0xFF5D706A)),
                    ],
                  ),
                ],
              ),
            ),
            const SizedBox(height: 14),
            SectionCard(
              title: 'Class & Session Breakdown',
              child: att.sessions.isEmpty
                  ? const Text(
                      'No session-level records for this month.',
                      style: TextStyle(color: AppColors.textMuted),
                    )
                  : Column(
                      children: att.sessions.map((row) {
                        final pct = row.effectiveTotal > 0
                            ? ((row.attended / row.effectiveTotal) * 100)
                                .toStringAsFixed(0)
                            : '0';
                        return Container(
                          margin: const EdgeInsets.only(bottom: 10),
                          padding: const EdgeInsets.all(12),
                          decoration: BoxDecoration(
                            color: AppColors.surface,
                            borderRadius: BorderRadius.circular(12),
                            border: Border.all(color: AppColors.border),
                          ),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Row(
                                children: [
                                  Expanded(
                                    child: Text(
                                      row.session,
                                      style: const TextStyle(
                                        fontWeight: FontWeight.w800,
                                        color: AppColors.textPrimary,
                                      ),
                                    ),
                                  ),
                                  Text(
                                    '${row.attended}/${row.effectiveTotal} ($pct%)',
                                    style: const TextStyle(
                                      fontWeight: FontWeight.w700,
                                      color: AppColors.emeraldDark,
                                    ),
                                  ),
                                ],
                              ),
                              const SizedBox(height: 6),
                              Text(
                                'Attended: ${row.attended}  •  Not attended: ${row.notAttended}  •  Late: ${row.late}'
                                '${row.pending > 0 ? '  •  Pending: ${row.pending}' : ''}',
                                style: const TextStyle(
                                  fontSize: 12,
                                  color: AppColors.textMuted,
                                ),
                              ),
                            ],
                          ),
                        );
                      }).toList(),
                    ),
            ),
          ],
        ],
      ),
    );
  }
}

class _PillStat extends StatelessWidget {
  final String label;
  final int count;
  final Color color;

  const _PillStat(this.label, this.count, this.color);

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 7),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.1),
        borderRadius: BorderRadius.circular(10),
      ),
      child: Text(
        '$label: $count',
        style: TextStyle(
          color: color,
          fontWeight: FontWeight.w700,
          fontSize: 12,
        ),
      ),
    );
  }
}
