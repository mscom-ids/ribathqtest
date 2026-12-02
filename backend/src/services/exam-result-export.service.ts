import ExcelJS from 'exceljs';
import { buildFinalResultReport, evaluateStudentResult, type ResultSubject, type ResultValuation } from './exam-result.service';

type ExportRow = ResultValuation & {
    center: string;
    serial_no: number;
    student_name: string;
    standard: string;
    subject: string | null;
    max_marks: number | string;
    min_marks: number | string;
    question_count: number | null;
    result_group?: string | null;
    result_group_min_marks?: number | string | null;
    result_component_min_marks?: number | string | null;
    marks?: (number | null)[];
    juz?: string;
    remarks?: string;
    examiner_name?: string;
    submitted_at?: string | Date | null;
};

/** Keep original question rows and add the actual grouped and overall decisions. */
export function createResultExportRows(rows: ExportRow[], finalizeRounding = false) {
    const rowsByStudent = new Map<string, ExportRow[]>();
    for (const row of rows) {
        const list = rowsByStudent.get(row.student_id);
        if (list) list.push(row);
        else rowsByStudent.set(row.student_id, [row]);
    }
    const results = new Map<string, ReturnType<typeof evaluateStudentResult>>();
    for (const [studentId, studentRows] of rowsByStudent) {
        const subjects: ResultSubject[] = studentRows.filter(value => value.subject_id).map(value => ({
            id: value.subject_id, name: value.subject || '', standard: value.standard,
            max_marks: value.max_marks, min_marks: value.min_marks, question_count: value.question_count,
            result_group: value.result_group, result_group_min_marks: value.result_group_min_marks,
            result_component_min_marks: value.result_component_min_marks,
        }));
        results.set(studentId, evaluateStudentResult(studentRows[0], subjects, studentRows, { finalizeRounding }));
    }
    return rows.map(row => {
        const overall = results.get(row.student_id)!;
        const group = overall.groups.find(value => value.subject_ids.includes(row.subject_id));
        return {
            Center: row.center, 'SL NO': row.serial_no, 'AD. NO': row.student_id,
            Name: row.student_name, Standard: row.standard, Subject: row.subject || '', Juz: row.juz || '',
            ...Object.fromEntries(Array.from({ length: row.question_count || 0 }, (_, index) => [`Q${index + 1}`, row.marks?.[index] ?? ''])),
            Total: row.total == null ? '' : Number(row.total), Maximum: row.max_marks ?? '', Status: row.status,
            Result: group?.complete ? (group.passed ? 'Pass' : 'Fail') : 'Pending',
            'Result Group': group?.label || '',
            'Group Total': group?.complete ? group.total : '', 'Group Maximum': group?.max ?? '',
            'Round Off': group?.rounded ? `+${group.roundDelta} (from ${group.rawTotal})` : '',
            'Group Pass Mark': group?.min ?? '',
            'Component Minimum': row.result_component_min_marks ?? '',
            'Group Grade': group?.grade ?? '',
            'Overall Total': overall.complete ? overall.total : '', 'Overall Maximum': overall.max,
            'Overall Minimum': overall.minTotal, 'Overall Result': overall.complete ? (overall.passed ? 'Pass' : 'Fail') : 'Pending',
            'Overall Grade': overall.grade ?? '',
            Remarks: row.remarks || '', Examiner: row.examiner_name || '',
            Submitted: row.submitted_at ? new Date(row.submitted_at).toISOString() : '',
        };
    });
}

/** Generate a consolidated, print-ready Excel workbook matching the Total Final Report layout. */
export async function createFinalResultWorkbook(
    rows: ExportRow[],
    examTitle: string,
    finalizeRounding = false,
    filterNote?: string,
) {
    const byStudent = new Map<string, ExportRow[]>();
    for (const row of rows) {
        const list = byStudent.get(row.student_id);
        if (list) list.push(row);
        else byStudent.set(row.student_id, [row]);
    }

    const students = Array.from(byStudent.values()).map(studentRows => ({
        student_id: studentRows[0].student_id,
        student_name: studentRows[0].student_name,
        standard: studentRows[0].standard,
        center_code: studentRows[0].center,
    }));

    const subjectsMap = new Map<string, ResultSubject>();
    const valuations: ResultValuation[] = [];
    for (const row of rows) {
        if (row.subject_id && !subjectsMap.has(row.subject_id)) {
            subjectsMap.set(row.subject_id, {
                id: row.subject_id,
                name: row.subject || '',
                standard: row.standard,
                max_marks: row.max_marks,
                min_marks: row.min_marks,
                question_count: row.question_count,
                result_group: row.result_group,
                result_group_min_marks: row.result_group_min_marks,
                result_component_min_marks: row.result_component_min_marks,
            });
        }
        if (row.subject_id) {
            valuations.push({
                student_id: row.student_id,
                subject_id: row.subject_id,
                total: row.total,
                status: row.status,
            });
        }
    }

    const report = buildFinalResultReport(students, Array.from(subjectsMap.values()), valuations, finalizeRounding);
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'Ribathul Quran';
    const sheet = workbook.addWorksheet('Total Final Report', {
        views: [{ state: 'frozen', ySplit: filterNote ? 3 : 2 }],
        pageSetup: {
            paperSize: 9,
            orientation: 'landscape',
            fitToPage: true,
            fitToWidth: 1,
            fitToHeight: 0,
            margins: { left: 0.3, right: 0.3, top: 0.35, bottom: 0.35, header: 0.15, footer: 0.15 },
        },
    });

    const totalCols = 6 + report.columns.length;
    sheet.columns = [
        { width: 8 },
        { width: 17 },
        { width: 32 },
        ...report.columns.map(() => ({ width: 22 })),
        { width: 16 },
        { width: 12 },
        { width: 11 },
    ];

    sheet.mergeCells(1, 1, 1, totalCols);
    const titleCell = sheet.getCell(1, 1);
    titleCell.value = examTitle.toUpperCase();
    titleCell.font = { bold: true, size: 13, color: { argb: 'FF1B365D' } };
    titleCell.alignment = { vertical: 'middle', horizontal: 'left' };
    sheet.getRow(1).height = 24;

    let headerRowIndex = 2;
    if (filterNote) {
        sheet.mergeCells(2, 1, 2, totalCols);
        const subCell = sheet.getCell(2, 1);
        subCell.value = filterNote;
        subCell.font = { size: 10, color: { argb: 'FF475569' } };
        subCell.alignment = { vertical: 'middle', horizontal: 'left' };
        sheet.getRow(2).height = 18;
        headerRowIndex = 3;
    }

    const headerRow = sheet.getRow(headerRowIndex);
    headerRow.values = [
        'Sl. No.',
        'Roll / Admission No.',
        'Student Name',
        ...report.columns.map(col => `${col.label}\n(out of ${col.max})`),
        `Total\n(out of ${report.overallMax})`,
        'Result',
        'Grade',
    ];
    headerRow.height = 34;

    const thinBorder: Partial<ExcelJS.Borders> = {
        top: { style: 'thin', color: { argb: 'FF334155' } },
        bottom: { style: 'thin', color: { argb: 'FF334155' } },
        left: { style: 'thin', color: { argb: 'FF334155' } },
        right: { style: 'thin', color: { argb: 'FF334155' } },
    };

    headerRow.eachCell((cell) => {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1B365D' } };
        cell.font = { bold: true, size: 10, color: { argb: 'FFFFFFFF' } };
        cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
        cell.border = thinBorder;
    });

    report.rows.forEach((item, index) => {
        const row = sheet.getRow(headerRowIndex + 1 + index);
        row.values = [
            item.slNo,
            item.student_id,
            item.student_name,
            ...report.columns.map(col => item.groupScores[col.key]?.total ?? ''),
            item.total ?? '',
            item.statusLabel,
            item.grade,
        ];
        row.height = 21;

        const isTopPass = item.statusLabel === 'Pass' && item.grade === 'A++';
        const isFail = item.statusLabel === 'Fail';
        const isPending = item.statusLabel === 'Pending';

        for (let colIdx = 1; colIdx <= totalCols; colIdx++) {
            const cell = row.getCell(colIdx);
            cell.border = thinBorder;
            cell.font = { size: 10, color: { argb: 'FF0F172A' } };

            if (colIdx === 1 || colIdx === 2 || colIdx >= totalCols - 1) {
                cell.alignment = { horizontal: 'center', vertical: 'middle' };
            } else if (colIdx === 3) {
                cell.alignment = { horizontal: 'left', vertical: 'middle' };
            } else {
                cell.alignment = { horizontal: 'right', vertical: 'middle' };
                if (typeof cell.value === 'number') {
                    cell.numFmt = '0.00';
                }
            }

            if (isTopPass) {
                cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD9EAD3' } };
            } else if (isFail && colIdx >= totalCols - 1) {
                cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFDE8E8' } };
                cell.font = { bold: true, size: 10, color: { argb: 'FF991B1B' } };
            } else if (isPending && colIdx >= totalCols - 1) {
                cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF3C7' } };
                cell.font = { bold: true, size: 10, color: { argb: 'FF92400E' } };
            }
        }
    });

    const footerRow = sheet.getRow(headerRowIndex + 2 + report.rows.length);
    footerRow.values = [
        `Total: ${report.summary.total}`,
        `Pass: ${report.summary.passed}`,
        `Fail: ${report.summary.failed}`,
        `Not Submitted: ${report.summary.pending}`,
        ...(finalizeRounding ? ['Finalized (with round-off)'] : ['Unfinalized']),
    ];
    footerRow.font = { bold: true, size: 10, color: { argb: 'FF334155' } };

    return workbook.xlsx.writeBuffer();
}
