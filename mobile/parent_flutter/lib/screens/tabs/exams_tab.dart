import 'package:flutter/material.dart';

import '../../services/parent_repository.dart';
import '../../widgets/status_widgets.dart';

class ExamsTab extends StatelessWidget {
  final ParentRepository repository;
  const ExamsTab({super.key, required this.repository});

  @override
  Widget build(BuildContext context) {
    final exams = repository.examsData;
    return RefreshIndicator(
      onRefresh: repository.refreshInBackground,
      child: ListView(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 28),
        children: [
          if (exams.isEmpty)
            const EmptySectionCard(
              icon: Icons.school_outlined,
              title: 'No finalized exam results yet',
              subtitle:
                  'Finalized exam marksheets will appear here and trigger an instant notification.',
            )
          else
            ...exams.map((exam) {
              final upperGrade = exam.grade.trim().toUpperCase();
              final pass = upperGrade != 'F';
              final isHonour =
                  upperGrade == 'A++' || upperGrade == 'A+' || upperGrade == 'O';
              final Color gradeBg = !pass
                  ? const Color(0xFFFFEBEE)
                  : isHonour
                      ? const Color(0xFFFFF3CD)
                      : AppColors.emeraldSoft;
              final Color gradeFg = !pass
                  ? const Color(0xFF9E1F28)
                  : isHonour
                      ? const Color(0xFF8A5300)
                      : AppColors.emeraldDark;
              final Color gradeBorder = !pass
                  ? const Color(0xFFF2B8B5)
                  : isHonour
                      ? const Color(0xFFE7BD42)
                      : const Color(0xFFB7DDD3);

              return Padding(
                padding: const EdgeInsets.only(bottom: 14),
                child: SectionCard(
                  title: exam.title,
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Container(
                        padding: const EdgeInsets.all(14),
                        decoration: BoxDecoration(
                          gradient: LinearGradient(
                            colors: pass
                                ? (isHonour
                                    ? const [Color(0xFF0B463C), Color(0xFF136857)]
                                    : const [Color(0xFFF0F7F5), Color(0xFFE4F2EE)])
                                : const [Color(0xFFFFF2F2), Color(0xFFFFE4E6)],
                            begin: Alignment.topLeft,
                            end: Alignment.bottomRight,
                          ),
                          borderRadius: BorderRadius.circular(14),
                          border: Border.all(
                            color: pass
                                ? (isHonour
                                    ? AppColors.emeraldDark
                                    : const Color(0xFFC5E0D9))
                                : const Color(0xFFF2B8B5),
                          ),
                        ),
                        child: Row(
                          children: [
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    'TOTAL SCORE${exam.department != null ? ' • ${exam.department!.toUpperCase()}' : ''}',
                                    style: TextStyle(
                                      fontSize: 10.5,
                                      fontWeight: FontWeight.w800,
                                      letterSpacing: 0.5,
                                      color: (pass && isHonour)
                                          ? const Color(0xFFCFE8E2)
                                          : AppColors.textMuted,
                                    ),
                                  ),
                                  const SizedBox(height: 4),
                                  Row(
                                    crossAxisAlignment:
                                        CrossAxisAlignment.baseline,
                                    textBaseline: TextBaseline.alphabetic,
                                    children: [
                                      Text(
                                        exam.totalObtained.toStringAsFixed(1),
                                        style: TextStyle(
                                          fontSize: 22,
                                          fontWeight: FontWeight.w900,
                                          color: (pass && isHonour)
                                              ? Colors.white
                                              : AppColors.textPrimary,
                                        ),
                                      ),
                                      Text(
                                        ' / ${exam.totalMax.toStringAsFixed(0)}',
                                        style: TextStyle(
                                          fontSize: 14,
                                          fontWeight: FontWeight.w700,
                                          color: (pass && isHonour)
                                              ? const Color(0xFFD5ECE6)
                                              : AppColors.textMuted,
                                        ),
                                      ),
                                      const SizedBox(width: 8),
                                      Container(
                                        padding: const EdgeInsets.symmetric(
                                            horizontal: 8, vertical: 2),
                                        decoration: BoxDecoration(
                                          color: (pass && isHonour)
                                              ? Colors.white.withValues(alpha: 0.16)
                                              : Colors.white,
                                          borderRadius: BorderRadius.circular(8),
                                        ),
                                        child: Text(
                                          '${exam.percentage.toStringAsFixed(1)}%',
                                          style: TextStyle(
                                            fontSize: 12.5,
                                            fontWeight: FontWeight.w800,
                                            color: (pass && isHonour)
                                                ? Colors.white
                                                : AppColors.emeraldDark,
                                          ),
                                        ),
                                      ),
                                    ],
                                  ),
                                ],
                              ),
                            ),
                            const SizedBox(width: 10),
                            Container(
                              padding: const EdgeInsets.symmetric(
                                  horizontal: 14, vertical: 10),
                              decoration: BoxDecoration(
                                color: gradeBg,
                                borderRadius: BorderRadius.circular(12),
                                border: Border.all(color: gradeBorder, width: 1.4),
                              ),
                              child: Column(
                                children: [
                                  Text(
                                    pass ? 'PASS' : 'FAIL',
                                    style: TextStyle(
                                      fontSize: 10,
                                      fontWeight: FontWeight.w800,
                                      letterSpacing: 0.6,
                                      color: gradeFg,
                                    ),
                                  ),
                                  const SizedBox(height: 1),
                                  Text(
                                    exam.grade,
                                    style: TextStyle(
                                      fontSize: 19,
                                      fontWeight: FontWeight.w900,
                                      color: gradeFg,
                                      height: 1.1,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(height: 10),
                      ...exam.subjects.map((sub) {
                        final metMin = sub.marksObtained >= sub.minMarks;
                        return Container(
                          margin: const EdgeInsets.only(bottom: 8),
                          padding: const EdgeInsets.symmetric(
                              horizontal: 12, vertical: 10),
                          decoration: BoxDecoration(
                            color: AppColors.surface,
                            borderRadius: BorderRadius.circular(10),
                            border: Border.all(color: AppColors.border),
                          ),
                          child: Row(
                            children: [
                              Expanded(
                                child: Text(
                                  sub.subject,
                                  style: const TextStyle(
                                    fontWeight: FontWeight.w600,
                                    color: AppColors.textPrimary,
                                  ),
                                ),
                              ),
                              Text(
                                '${sub.marksObtained.toStringAsFixed(1)} / ${sub.maxMarks.toStringAsFixed(0)}',
                                style: TextStyle(
                                  fontWeight: FontWeight.w800,
                                  color: metMin
                                      ? AppColors.emeraldDark
                                      : const Color(0xFF9E1F28),
                                ),
                              ),
                            ],
                          ),
                        );
                      }),
                    ],
                  ),
                ),
              );
            }),
        ],
      ),
    );
  }
}
