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
    final upperGrade = exam.grade.trim().toUpperCase();
    final pass = upperGrade != 'F';
    final isHonour =
        upperGrade == 'A++' || upperGrade == 'A+' || upperGrade == 'O';
    final gradeBg = !pass
        ? const Color(0xFFFFEBEE)
        : isHonour
            ? const Color(0xFFFFF3CD)
            : AppColors.wineSoft;
    final gradeFg = !pass
        ? const Color(0xFF9E1F28)
        : isHonour
            ? const Color(0xFF8A5300)
            : AppColors.wineDeep;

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
    final upperGrade = exam.grade.trim().toUpperCase();
    final pass = upperGrade != 'F';
    final isHonour =
        upperGrade == 'A++' || upperGrade == 'A+' || upperGrade == 'O';
    final Color gradeBg = !pass
        ? const Color(0xFFFFEBEE)
        : isHonour
            ? const Color(0xFFFFF3CD)
            : AppColors.wineSoft;
    final Color gradeFg = !pass
        ? const Color(0xFF9E1F28)
        : isHonour
            ? const Color(0xFF8A5300)
            : AppColors.wineDeep;
    final Color gradeBorder = !pass
        ? const Color(0xFFF2B8B5)
        : isHonour
            ? const Color(0xFFE7BD42)
            : const Color(0xFFE4C5CD);

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Container(
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(
            color: pass && !isHonour ? AppColors.wineSoft : null,
            gradient: pass && isHonour
                ? AppColors.heroGradient
                : !pass
                    ? const LinearGradient(
                        colors: [Color(0xFFFFF2F2), AppColors.dangerSoft],
                        begin: Alignment.topLeft,
                        end: Alignment.bottomRight,
                      )
                    : null,
            borderRadius: BorderRadius.circular(14),
            border: Border.all(
              color: pass
                  ? (isHonour
                      ? AppColors.wineDeep
                      : AppColors.border)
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
                      'TOTAL SCORE${exam.department != null ? ' • ${exam.department!.toUpperCase()}' : ''}${exam.hasAbsent ? ' • ${exam.absentCount} ABSENT' : ''}',
                      style: TextStyle(
                        fontSize: 10.5,
                        fontWeight: FontWeight.w800,
                        letterSpacing: 0.5,
                        color: (pass && isHonour)
                            ? const Color(0xFFF3DCDF)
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
                                  : AppColors.wineDeep,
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
          return Container(
            margin: const EdgeInsets.only(bottom: 8),
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
            decoration: BoxDecoration(
              color: isAbsent ? const Color(0xFFFFF5F5) : AppColors.surface,
              borderRadius: BorderRadius.circular(10),
              border: Border.all(
                color: isAbsent ? const Color(0xFFF2B8B5) : AppColors.border,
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
                      color: const Color(0xFFFFE4E6),
                      borderRadius: BorderRadius.circular(999),
                      border: Border.all(color: const Color(0xFFF2B8B5)),
                    ),
                    child: const Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Icon(
                          Icons.person_off_outlined,
                          size: 13,
                          color: Color(0xFF9E1F28),
                        ),
                        SizedBox(width: 4),
                        Text(
                          'ABSENT',
                          style: TextStyle(
                            fontSize: 11.5,
                            fontWeight: FontWeight.w800,
                            letterSpacing: 0.4,
                            color: Color(0xFF9E1F28),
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
                      color: metMin
                          ? AppColors.wine
                          : const Color(0xFF9E1F28),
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
