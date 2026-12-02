/** Pure result calculation shared by reports and exports. Never changes saved marks. */
export type ResultSubject = {
    id: string;
    name: string;
    standard: string | null;
    max_marks: number | string;
    min_marks: number | string;
    question_count: number | null;
    result_group?: string | null;
    result_group_min_marks?: number | string | null;
    result_component_min_marks?: number | string | null;
};
export type ResultValuation = {
    student_id: string;
    subject_id: string;
    total: number | string | null;
    status: string;
};

function numeric(value: unknown): number | null {
    if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
}
const sum = (values: number[]) => Number(values.reduce((total, value) => total + value, 0).toFixed(10));

export function hifzGrade(percentage: number | null) {
    if (percentage === null || !Number.isFinite(percentage) || percentage < 0 || percentage > 100) return null;
    if (percentage >= 95) return 'A++';
    if (percentage >= 90) return 'A+';
    if (percentage >= 80) return 'A';
    if (percentage >= 70) return 'B+';
    if (percentage >= 60) return 'B';
    if (percentage >= 50) return 'C+';
    if (percentage >= 40) return 'C';
    if (percentage >= 35) return 'D+';
    return 'F';
}

export type EvaluateResultOptions = {
    finalizeRounding?: boolean;
};

export function evaluateStudentResult(
    student: { student_id: string; standard: string },
    subjects: ResultSubject[],
    valuations: ResultValuation[],
    options?: EvaluateResultOptions,
) {
    const finalizeRounding = options?.finalizeRounding === true;
    const configured = subjects.filter(subject => subject.standard === student.standard && subject.question_count);
    const members = new Map<string, ResultSubject[]>();
    for (const subject of configured) {
        const group = subject.result_group?.trim();
        const key = group ? `group:${group}` : `subject:${subject.id}`;
        members.set(key, [...(members.get(key) || []), subject]);
    }
    const groups = [...members].map(([key, groupSubjects]) => {
        const grouped = key.startsWith('group:');
        const minima = groupSubjects.map(subject => numeric(grouped ? subject.result_group_min_marks : subject.min_marks));
        const maxima = groupSubjects.map(subject => numeric(subject.max_marks));
        const max = sum(maxima.map(value => value ?? 0));
        const min = minima[0] ?? 0;
        const validPolicy = minima.every(value => value !== null && value === min && value >= 0)
            && maxima.every(value => value !== null && value > 0) && min <= max;
        const values = groupSubjects.map(subject => {
            const saved = valuations.filter(value => value.student_id === student.student_id && value.subject_id === subject.id);
            if (saved.length !== 1 || saved[0].status !== 'submitted') return null;
            const total = numeric(saved[0].total);
            return total !== null && total >= 0 && total <= Number(subject.max_marks) ? total : null;
        });
        const complete = validPolicy && values.every(value => value !== null);
        const rawTotal = sum(values.map(value => value ?? 0));
        const components = groupSubjects.map((subject, index) => ({
            subject_id: subject.id, label: subject.name, total: values[index], max: Number(subject.max_marks),
            min: grouped && subject.result_component_min_marks != null ? numeric(subject.result_component_min_marks) : null,
        }));
        const componentPolicyValid = groupSubjects.every(subject => subject.result_component_min_marks == null
            || (numeric(subject.result_component_min_marks) !== null && Number(subject.result_component_min_marks) >= 0 && Number(subject.result_component_min_marks) <= Number(subject.max_marks)));
        const groupComplete = complete && componentPolicyValid;
        const componentsPassed = components.every(component => component.min === null || (component.total !== null && component.total >= component.min));
        // Only round borderline scores (e.g. 34.5 or 34.75 -> 35) up to the pass mark when explicitly finalized and all component minimums are met.
        const total = groupComplete && componentsPassed && finalizeRounding && rawTotal < min && Math.round(rawTotal) >= min
            ? Math.min(max, Math.round(rawTotal))
            : rawTotal;
        const rounded = total !== rawTotal;
        const passed = groupComplete && componentsPassed && total >= min;
        return {
            key,
            label: grouped ? groupSubjects[0].result_group!.trim() : groupSubjects[0].name,
            subject_ids: groupSubjects.map(subject => subject.id),
            complete: groupComplete,
            total,
            rawTotal,
            rounded,
            roundDelta: rounded ? Number((total - rawTotal).toFixed(10)) : 0,
            max,
            min,
            components,
            passed,
            grade: grouped && groupComplete ? (passed ? hifzGrade(total / max * 100) : 'F') : null,
        };
    });
    const complete = !!configured.length && groups.every(group => group.complete);
    const total = sum(groups.map(group => group.total));
    const rawTotal = sum(groups.map(group => group.rawTotal));
    const rounded = groups.some(group => group.rounded);
    const max = sum(groups.map(group => group.max));
    const minTotal = sum(groups.map(group => group.min));
    const passed = complete && total >= minTotal && groups.every(group => group.passed);
    const percentage = complete && max ? total / max * 100 : null;
    return {
        complete,
        total,
        rawTotal,
        rounded,
        max,
        minTotal,
        percentage,
        passed,
        grade: complete && configured.some(subject => subject.result_group) ? (passed ? hifzGrade(percentage) : 'F') : null,
        groups,
    };
}

export type FinalizationStudentInput = {
    student_id: string;
    student_name: string;
    standard: string;
    center_id?: string;
};

export type RoundedStudentSummary = {
    student_id: string;
    student_name: string;
    standard: string;
    center_id?: string;
    raw_overall: number;
    final_overall: number;
    overall_max: number;
    overall_passed: boolean;
    was_overall_fail: boolean;
    groups: Array<{
        label: string;
        raw_total: number;
        final_total: number;
        max: number;
        min: number;
    }>;
};

export type FinalizationSummary = {
    totalStudents: number;
    submittedStudents: number;
    pendingCount: number;
    draftCount: number;
    notSubmittedCount: number;
    passedCount: number;
    failedCount: number;
    roundedCount: number;
    roundedPassOverallCount: number;
    roundedStudents: RoundedStudentSummary[];
};

/** Compute pass/fail/not-submitted counts and all students who qualify for finalization rounding. */
export function summarizeExamFinalization(
    students: FinalizationStudentInput[],
    subjects: ResultSubject[],
    valuations: ResultValuation[],
): FinalizationSummary {
    let submittedStudents = 0;
    let pendingCount = 0;
    let draftCount = 0;
    let passedCount = 0;
    let failedCount = 0;
    let roundedPassOverallCount = 0;
    const roundedStudents: RoundedStudentSummary[] = [];

    for (const student of students) {
        const configured = subjects.filter(subject => subject.standard === student.standard && subject.question_count);
        const saved = valuations.filter(value => value.student_id === student.student_id && configured.some(subject => subject.id === value.subject_id));
        const rawResult = evaluateStudentResult(student, subjects, valuations, { finalizeRounding: false });
        const finalResult = evaluateStudentResult(student, subjects, valuations, { finalizeRounding: true });

        if (!finalResult.complete) {
            if (saved.length > 0) draftCount++;
            else pendingCount++;
        } else {
            submittedStudents++;
            if (finalResult.passed) passedCount++;
            else failedCount++;
        }

        if (finalResult.rounded) {
            const flippedOverallPass = !rawResult.passed && finalResult.passed;
            if (flippedOverallPass) roundedPassOverallCount++;
            roundedStudents.push({
                student_id: student.student_id,
                student_name: student.student_name,
                standard: student.standard,
                center_id: student.center_id,
                raw_overall: finalResult.rawTotal,
                final_overall: finalResult.total,
                overall_max: finalResult.max,
                overall_passed: finalResult.passed,
                was_overall_fail: !rawResult.passed,
                groups: finalResult.groups
                    .filter(group => group.rounded)
                    .map(group => ({
                        label: group.label,
                        raw_total: group.rawTotal,
                        final_total: group.total,
                        max: group.max,
                        min: group.min,
                    })),
            });
        }
    }

    return {
        totalStudents: students.length,
        submittedStudents,
        pendingCount,
        draftCount,
        notSubmittedCount: pendingCount + draftCount,
        passedCount,
        failedCount,
        roundedCount: roundedStudents.length,
        roundedPassOverallCount,
        roundedStudents,
    };
}

export type FinalReportStudentInput = {
    student_id: string;
    student_name: string;
    standard: string;
    center_id?: string;
    center_code?: string;
};

export type FinalReportColumn = {
    key: string;
    label: string;
    max: number;
};

export type FinalReportRow = {
    slNo: number;
    student_id: string;
    student_name: string;
    standard: string;
    center_code?: string;
    groupScores: Record<string, { total: number | null; max: number; rawTotal: number; rounded: boolean }>;
    total: number | null;
    rawTotal: number;
    max: number;
    percentage: number | null;
    complete: boolean;
    passed: boolean;
    rounded: boolean;
    statusLabel: 'Pass' | 'Fail' | 'Pending';
    grade: string;
};

export type FinalResultReport = {
    columns: FinalReportColumn[];
    overallMax: number;
    rows: FinalReportRow[];
    summary: {
        total: number;
        passed: number;
        failed: number;
        pending: number;
    };
};

/** Consolidate per-student group totals sorted Pass -> Fail -> Pending by Total descending. */
export function buildFinalResultReport(
    students: FinalReportStudentInput[],
    subjects: ResultSubject[],
    valuations: ResultValuation[],
    finalizeRounding = false,
): FinalResultReport {
    const columnsMap = new Map<string, FinalReportColumn>();
    let overallMax = 0;

    type UnsortedRow = Omit<FinalReportRow, 'slNo'> & { bucket: number; sortTotal: number };
    const entries: UnsortedRow[] = [];
    let passed = 0;
    let failed = 0;
    let pending = 0;

    for (const student of students) {
        const res = evaluateStudentResult(student, subjects, valuations, { finalizeRounding });
        const groupScores: FinalReportRow['groupScores'] = {};

        for (const group of res.groups) {
            const colKey = `${group.label}::${group.max}`;
            if (!columnsMap.has(colKey)) {
                columnsMap.set(colKey, { key: colKey, label: group.label, max: group.max });
            }
            groupScores[colKey] = {
                total: group.complete ? group.total : null,
                max: group.max,
                rawTotal: group.rawTotal,
                rounded: group.rounded,
            };
        }

        if (res.max > overallMax) overallMax = res.max;

        let statusLabel: FinalReportRow['statusLabel'] = 'Pending';
        let bucket = 2;
        if (res.complete) {
            if (res.passed) {
                statusLabel = 'Pass';
                bucket = 0;
                passed++;
            } else {
                statusLabel = 'Fail';
                bucket = 1;
                failed++;
            }
        } else {
            pending++;
        }

        entries.push({
            student_id: student.student_id,
            student_name: student.student_name,
            standard: student.standard,
            center_code: student.center_code,
            groupScores,
            total: res.complete ? res.total : null,
            rawTotal: res.rawTotal,
            max: res.max,
            percentage: res.percentage,
            complete: res.complete,
            passed: res.passed,
            rounded: res.rounded,
            statusLabel,
            grade: res.complete ? (res.grade || hifzGrade(res.percentage) || (res.passed ? 'Pass' : 'F')) : '—',
            bucket,
            sortTotal: res.complete ? res.total : -1,
        });
    }

    entries.sort((a, b) =>
        a.bucket - b.bucket ||
        b.sortTotal - a.sortTotal ||
        a.student_name.localeCompare(b.student_name) ||
        a.student_id.localeCompare(b.student_id),
    );

    const rows: FinalReportRow[] = entries.map(({ bucket: _b, sortTotal: _s, ...row }, index) => ({
        ...row,
        slNo: index + 1,
    }));

    return {
        columns: Array.from(columnsMap.values()),
        overallMax,
        rows,
        summary: {
            total: rows.length,
            passed,
            failed,
            pending,
        },
    };
}
