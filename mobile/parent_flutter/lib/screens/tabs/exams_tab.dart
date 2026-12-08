import 'package:flutter/material.dart';

import '../../models/parent_models.dart';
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
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 100),
        children: [
          if (exams.isEmpty)
            const EmptySectionCard(
              icon: Icons.school_outlined,
              title: 'No finalized exam results yet',
              subtitle:
                  'Finalized exam marksheets will appear here and trigger an instant notification.',
            )
          else ...[
            _ExamExpandedCard(exam: exams.first),
            if (exams.length > 1) ...[
              const SizedBox(height: 6),
              Padding(
                padding: const EdgeInsets.only(left: 4, bottom: 10),
                child: Text(
                  'PREVIOUS EXAMS (${exams.length - 1})',
                  style: const TextStyle(
                    fontSize: 11.5,
                    fontWeight: FontWeight.w800,
                    letterSpacing: 0.6,
                    color: AppColors.textMuted,
                  ),
                ),
              ),
              ...exams.skip(1).map((exam) => _CollapsibleExamCard(exam: exam)),
            ],
          ],
        ],
      ),
    );
  }
}

class _ExamExpandedCard extends StatelessWidget {
  final ExamRecord exam;
  const _ExamExpandedCard({required this.exam});

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 14),
      child: SectionCard(
        title: exam.title,
        child: _ExamDetailsBody(exam: exam),
      ),
    );
  }
}

class _CollapsibleExamCard extends StatefulWidget {
  final ExamRecord exam;
  const _CollapsibleExamCard({required this.exam});

  @override
  State<_CollapsibleExamCard> createState() => _CollapsibleExamCardState();
}

class _CollapsibleExamCardState extends State<_CollapsibleExamCard> {
  bool _expanded = false;

  @override
  Widget build(BuildContext context) {
    final exam = widget.exam;
    final gradeStyle = GradeVisualStyle.resolve(exam.grade);
    final pass = !gradeStyle.isFail;
    final gradeBg = gradeStyle.bg;
    final gradeFg = gradeStyle.fg;

    return Container(
      margin: const EdgeInsets.only(bottom: 12),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(18),
        border: Border.all(color: AppColors.border),
      ),
      child: Column(
        children: [
          InkWell(
            onTap: () => setState(() => _expanded = !_expanded),
            borderRadius: BorderRadius.circular(18),
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          exam.title,
                          style: const TextStyle(
                            fontSize: 15,
                            fontWeight: FontWeight.w800,
                            color: AppColors.textPrimary,
                          ),
                        ),
                        const SizedBox(height: 4),
                        Text(
                          'Total: ${exam.totalObtained.toStringAsFixed(1)} / ${exam.totalMax.toStringAsFixed(0)} (${exam.percentage.toStringAsFixed(1)}%)${exam.hasAbsent ? ' • ${exam.absentCount} Absent' : ''}',
                          style: const TextStyle(
                            fontSize: 12.5,
                            fontWeight: FontWeight.w600,
                            color: AppColors.textMuted,
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(width: 10),
                  Container(
                    padding:
                        const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                    decoration: BoxDecoration(
                      color: gradeBg,
                      borderRadius: BorderRadius.circular(999),
                      border: Border.all(color: gradeStyle.border.withValues(alpha: 0.65)),
                    ),
                    child: Text(
                      '${pass ? 'PASS' : 'FAIL'} • ${exam.grade}',
                      style: TextStyle(
                        fontSize: 11.5,
                        fontWeight: FontWeight.w800,
                        color: gradeFg,
                      ),
                    ),
                  ),
                  const SizedBox(width: 6),
                  Icon(
                    _expanded
                        ? Icons.keyboard_arrow_up_rounded
                        : Icons.keyboard_arrow_down_rounded,
                    color: AppColors.textMuted,
                  ),
                ],
              ),
            ),
          ),
          if (_expanded)
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
              child: _ExamDetailsBody(exam: exam),
            ),
        ],
      ),
    );
  }
}

class _ExamDetailsBody extends StatelessWidget {
  final ExamRecord exam;
  const _ExamDetailsBody({required this.exam});

  @override
  Widget build(BuildContext context) {
    final gradeStyle = GradeVisualStyle.resolve(exam.grade);
    final pass = !gradeStyle.isFail;
    final isHonour = gradeStyle.isHonour;
    final Color gradeBg = gradeStyle.bg;
    final Color gradeFg = gradeStyle.fg;
    final Color gradeBorder = gradeStyle.border;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Container(
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(
            color: pass && !isHonour ? gradeStyle.bg.withValues(alpha: 0.45) : null,
            gradient: pass && isHonour
                ? AppColors.heroGradient
                : !pass
                    ? const LinearGradient(
                        colors: [Color(0xFFFEF2F2), Color(0xFFFEE2E2)],
                        begin: Alignment.topLeft,
                        end: Alignment.bottomRight,
                      )
                    : null,
            borderRadius: BorderRadius.circular(14),
            border: Border.all(
              color: pass
                  ? (isHonour ? AppColors.wineDeep : gradeStyle.border)
                  : const Color(0xFFFCA5A5),
            ),
          ),
          child: Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'TOTAL SCORE${exam.department != null ? ' • ${exam.department!.toUpperCase()}' : ''}${exam.hasAbsent ? ' • ${exam.absentCount} ABSENT' : ''}',
                      style: TextStyle(
                        fontSize: 10.5,
                        fontWeight: FontWeight.w800,
                        letterSpacing: 0.5,
                        color: (pass && isHonour)
                            ? const Color(0xFFDBEAFE)
                            : !pass
                                ? const Color(0xFFB91C1C)
                                : AppColors.textMuted,
                      ),
                    ),
                    const SizedBox(height: 4),
                    Row(
                      crossAxisAlignment: CrossAxisAlignment.baseline,
                      textBaseline: TextBaseline.alphabetic,
                      children: [
                        Text(
                          exam.totalObtained.toStringAsFixed(1),
                          style: TextStyle(
                            fontSize: 22,
                            fontWeight: FontWeight.w900,
                            color: (pass && isHonour)
                                ? Colors.white
                                : !pass
                                    ? const Color(0xFF991B1B)
                                    : AppColors.textPrimary,
                          ),
                        ),
                        Text(
                          ' / ${exam.totalMax.toStringAsFixed(0)}',
                          style: TextStyle(
                            fontSize: 14,
                            fontWeight: FontWeight.w700,
                            color: (pass && isHonour)
                                ? const Color(0xFFDBEAFE)
                                : !pass
                                    ? const Color(0xFFB91C1C)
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
                                  : !pass
                                      ? AppColors.danger
                                      : gradeStyle.fg,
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
                padding:
                    const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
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
          final isAbsent = sub.isAbsent;
          final metMin = !isAbsent && sub.marksObtained >= sub.minMarks;
          final isFailedSub = !isAbsent && !metMin;
          return Container(
            margin: const EdgeInsets.only(bottom: 8),
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
            decoration: BoxDecoration(
              color: isAbsent || isFailedSub
                  ? const Color(0xFFFEF2F2)
                  : AppColors.surface,
              borderRadius: BorderRadius.circular(10),
              border: Border.all(
                color: isAbsent || isFailedSub
                    ? const Color(0xFFFCA5A5)
                    : AppColors.border,
              ),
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
                if (isAbsent)
                  Container(
                    padding:
                        const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                    decoration: BoxDecoration(
                      color: AppColors.dangerSoft,
                      borderRadius: BorderRadius.circular(999),
                      border: Border.all(color: const Color(0xFFFCA5A5)),
                    ),
                    child: const Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Icon(
                          Icons.person_off_outlined,
                          size: 13,
                          color: AppColors.danger,
                        ),
                        SizedBox(width: 4),
                        Text(
                          'ABSENT',
                          style: TextStyle(
                            fontSize: 11.5,
                            fontWeight: FontWeight.w800,
                            letterSpacing: 0.4,
                            color: AppColors.danger,
                          ),
                        ),
                      ],
                    ),
                  )
                else
                  Text(
                    '${sub.marksObtained.toStringAsFixed(1)} / ${sub.maxMarks.toStringAsFixed(0)}',
                    style: TextStyle(
                      fontWeight: FontWeight.w800,
                      color: metMin ? AppColors.wine : AppColors.danger,
                    ),
                  ),
              ],
            ),
          );
        }),
      ],
    );
  }
}
