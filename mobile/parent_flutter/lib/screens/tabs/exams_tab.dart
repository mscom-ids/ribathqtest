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
              final pass = exam.grade.toUpperCase() != 'F';
              return Padding(
                padding: const EdgeInsets.only(bottom: 14),
                child: SectionCard(
                  title: exam.title,
                  trailing: Container(
                    padding: const EdgeInsets.symmetric(
                        horizontal: 10, vertical: 5),
                    decoration: BoxDecoration(
                      color: pass
                          ? AppColors.emeraldSoft
                          : const Color(0xFFFFEBEE),
                      borderRadius: BorderRadius.circular(10),
                    ),
                    child: Text(
                      '${pass ? 'PASS' : 'FAIL'} • ${exam.grade}',
                      style: TextStyle(
                        fontWeight: FontWeight.w800,
                        fontSize: 12,
                        color: pass
                            ? AppColors.emeraldDark
                            : const Color(0xFF9E1F28),
                      ),
                    ),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'Total: ${exam.totalObtained.toStringAsFixed(2)} / ${exam.totalMax.toStringAsFixed(0)} (${exam.percentage.toStringAsFixed(1)}%)'
                        '${exam.department != null ? ' • ${exam.department}' : ''}',
                        style: const TextStyle(
                          fontWeight: FontWeight.w700,
                          color: AppColors.textPrimary,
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
