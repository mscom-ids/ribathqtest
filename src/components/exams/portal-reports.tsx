"use client"
import { buildFinalResultReport, studentResult, type PortalData } from '@/lib/exam-portal'
export default function PortalReports({ data, center, standard, search, mode }: { data: PortalData; center: string; standard: string; search: string; mode: string }) {
    const finalized = Boolean(data.exam.results_finalized)
    const students = data.students.filter(s => (!center || s.center_id === center) && (!standard || s.standard === standard) && `${s.student_name} ${s.student_id}`.toLowerCase().includes(search.toLowerCase()))
    if (mode === 'final') {
        const finalReport = buildFinalResultReport(
            students.map(s => ({
                ...s,
                center_code: data.centers.find(c => c.id === s.center_id)?.code,
            })),
            data.subjects,
            data.valuations,
            finalized,
        )
        return (
            <div className="overflow-x-auto rounded-xl border border-slate-300 bg-white print:rounded-none print:border-0">
                <table className="w-full border-collapse text-left text-xs print:text-[10px]">
                    <thead>
                        <tr className="bg-[#1B365D] text-white print:bg-[#1B365D] print:text-white">
                            <th className="border border-slate-600 px-3 py-2.5 text-center font-bold">Sl. No.</th>
                            <th className="border border-slate-600 px-3 py-2.5 text-center font-bold">Roll / Admission No.</th>
                            <th className="border border-slate-600 px-3 py-2.5 font-bold">Student Name</th>
                            {finalReport.columns.map(col => (
                                <th key={col.key} className="border border-slate-600 px-3 py-2.5 text-center font-bold whitespace-normal">
                                    {col.label}
                                    <span className="block text-[11px] font-semibold text-slate-200">(out of {col.max})</span>
                                </th>
                            ))}
                            <th className="border border-slate-600 px-3 py-2.5 text-center font-bold">
                                Total
                                <span className="block text-[11px] font-semibold text-slate-200">(out of {finalReport.overallMax})</span>
                            </th>
                            <th className="border border-slate-600 px-3 py-2.5 text-center font-bold">Result</th>
                            <th className="border border-slate-600 px-3 py-2.5 text-center font-bold">Grade</th>
                        </tr>
                    </thead>
                    <tbody>
                        {finalReport.rows.map(row => {
                            const isTopPass = row.statusLabel === 'Pass' && row.grade === 'A++'
                            const isFail = row.statusLabel === 'Fail'
                            const isPending = row.statusLabel === 'Pending'
                            return (
                                <tr
                                    key={row.student_id}
                                    className={isTopPass ? 'bg-[#D9EAD3] print:bg-[#D9EAD3]' : 'bg-white'}
                                >
                                    <td className="border border-slate-300 px-3 py-2 text-center">{row.slNo}</td>
                                    <td className="border border-slate-300 px-3 py-2 text-center font-medium">{row.student_id}</td>
                                    <td className="border border-slate-300 px-3 py-2 font-medium uppercase">{row.student_name}</td>
                                    {finalReport.columns.map(col => {
                                        const score = row.groupScores[col.key]
                                        return (
                                            <td key={col.key} className="border border-slate-300 px-3 py-2 text-right tabular-nums">
                                                {score?.total != null ? score.total.toFixed(2) : '—'}
                                                {score?.rounded && (
                                                    <span className="ml-1 text-[10px] font-semibold text-indigo-700" title={`Rounded from ${score.rawTotal}`}>
                                                        *
                                                    </span>
                                                )}
                                            </td>
                                        )
                                    })}
                                    <td className="border border-slate-300 px-3 py-2 text-right font-semibold tabular-nums">
                                        {row.total != null ? row.total.toFixed(2) : '—'}
                                    </td>
                                    <td
                                        className={`border border-slate-300 px-3 py-2 text-center font-bold ${
                                            isFail
                                                ? 'bg-[#FDE8E8] text-[#991B1B] print:bg-[#FDE8E8] print:text-[#991B1B]'
                                                : isPending
                                                    ? 'bg-amber-50 text-amber-800'
                                                    : ''
                                        }`}
                                    >
                                        {row.statusLabel}
                                    </td>
                                    <td
                                        className={`border border-slate-300 px-3 py-2 text-center font-bold ${
                                            isFail
                                                ? 'bg-[#FDE8E8] text-[#991B1B] print:bg-[#FDE8E8] print:text-[#991B1B]'
                                                : isPending
                                                    ? 'bg-amber-50 text-amber-800'
                                                    : ''
                                        }`}
                                    >
                                        {row.grade}
                                    </td>
                                </tr>
                            )
                        })}
                    </tbody>
                </table>
                {finalReport.rows.length === 0 && <p className="p-6 text-sm text-slate-500">No matching students.</p>}
                <div className="border-t bg-slate-50 p-3 text-xs text-slate-700 print:bg-white">
                    Total: <strong>{finalReport.summary.total}</strong> · Pass: <strong>{finalReport.summary.passed}</strong> · Fail: <strong>{finalReport.summary.failed}</strong> · Pending: <strong>{finalReport.summary.pending}</strong>
                    {finalized ? ' · Finalized (borderline round-off applied; * marks rounded groups).' : ' · Unfinalized preview.'}
                </div>
            </div>
        )
    }
    if (mode === 'individual') return <div className="space-y-5">{students.map(s => {
        const result = studentResult(s, data.subjects, data.valuations, finalized)
        return <article key={s.student_id} className="break-inside-avoid rounded-xl border bg-white p-5">
            <h3 className="text-lg font-bold">{s.student_name}</h3><p className="mt-1 text-sm text-slate-500">{s.student_id} · {s.standard} · {data.centers.find(c => c.id === s.center_id)?.name}</p>
            <div className="mt-4 overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr className="border-b"><th className="pb-2">Subject</th><th>Marks</th><th>Minimum</th><th>Result</th><th>Grade</th></tr></thead><tbody>{result.groups.map(group => (
                <tr key={group.key} className="border-b align-top">
                    <td className="py-3 pr-3"><p className="font-semibold">{group.label}</p>{group.subject_ids.length > 1 && <p className="mt-1 text-xs text-slate-500">{group.components.map(component => `${component.label}: ${component.total ?? 'Pending'} / ${component.max}`).join(' + ')}</p>}</td>
                    <td className="py-3 pr-3 whitespace-nowrap font-semibold"><p>{group.complete ? `${group.total} / ${group.max}` : 'Pending'}</p>{group.rounded && <p className="mt-0.5 text-[11px] font-normal text-indigo-700">Rounded from {group.rawTotal}</p>}</td>
                    <td className="py-3 pr-3"><p>{group.min} / {group.max}</p>{group.components.filter(component => component.min !== null).map(component => <p key={component.subject_id} className="mt-1 text-xs text-slate-600">{component.label} minimum: {component.min} / {component.max}</p>)}</td>
                    <td className="py-3 pr-3 font-semibold">{group.complete ? group.passed ? 'Pass' : 'Fail' : 'Pending'}</td>
                    <td className="py-3 font-bold">{group.grade || '—'}</td>
                </tr>
            ))}</tbody></table></div>
            {data.subjects.some(subject => subject.standard === s.standard && subject.result_group) && <p className="mt-3 text-xs text-slate-600">Pass requirements — every group must pass. Minimum total: {result.minTotal} / {result.max}. Higher marks in one group cannot make up for marks below the minimum in another.</p>}
            {result.grade && <p className="mt-4 font-bold">Overall grade: {result.grade}</p>}
            <p className="mt-4 font-bold">{result.complete ? `Total: ${result.total} / ${result.max} · ${result.percentage?.toFixed(1)}% · ${result.passed ? 'Pass' : 'Fail'}` : 'Result pending — all subjects must be submitted.'}</p>
        </article>
    })}</div>
    if (mode === 'allocations') return <div className="grid gap-5 lg:grid-cols-2 print:grid-cols-2">{data.centers.filter(c => !center || c.id === center).map(c => <section className="break-inside-avoid rounded-xl border bg-white p-4" key={c.id}><h3 className="mb-3 font-bold">{c.name}</h3><table className="w-full text-left text-xs"><thead><tr className="border-b"><th className="py-2">SL NO</th><th>AD. NO</th><th>NAME</th></tr></thead><tbody>{students.filter(s => s.center_id === c.id).sort((a, b) => a.serial_no - b.serial_no).map(s => <tr className="border-b" key={s.student_id}><td className="py-2">{s.serial_no}</td><td>{s.student_id}</td><td>{s.student_name}</td></tr>)}</tbody></table></section>)}</div>
    if (mode === 'blank' || mode === 'completed') return <div className="space-y-6">{students.flatMap(s => data.subjects.filter(subject => subject.standard === s.standard && subject.question_count).map(subject => {
        const value = data.valuations.find(v => v.student_id === s.student_id && v.subject_id === subject.id)
        if (mode === 'completed' && value?.status !== 'submitted') return null
        return <article key={`${s.student_id}:${subject.id}`} className="break-inside-avoid rounded-xl border bg-white p-5"><h3 className="font-bold">{data.exam.title}</h3><p className="mt-1 text-sm">{data.centers.find(c => c.id === s.center_id)?.name} · {subject.name} · SL {s.serial_no}</p><p className="mt-3 text-sm font-semibold">{s.student_id} · {s.student_name} · {s.standard}</p><p className="my-3 text-sm">Juz: {mode === 'completed' ? value?.juz : '____________________'}</p><div className="grid grid-cols-5 gap-2 text-center text-xs">{Array.from({ length: subject.question_count || 0 }, (_, i) => <div key={i} className="border"><p className="border-b bg-slate-50 py-2">Q{i + 1} / {subject.question_max}</p><p className="h-10 py-2 text-base">{mode === 'completed' ? value?.marks[i] ?? '' : ''}</p></div>)}</div><p className="mt-4 text-right font-bold">Total: {mode === 'completed' ? value?.total : '________'} / {subject.max_marks}</p><p className="mt-4 text-sm">Remarks: {mode === 'completed' ? value?.remarks || '—' : '________________________________________________'}</p><div className="mt-7 flex flex-wrap justify-between gap-4 text-xs"><p>Examiner: {mode === 'completed' ? value?.examiner_name : '____________________'}</p><p>{mode === 'completed' && value?.submitted_at ? `Confirmed: ${new Date(value.submitted_at).toLocaleString()}` : 'Signature: ____________________'}</p></div></article>
    }))}</div>
    return <div className="overflow-x-auto rounded-xl border bg-white"><table className="w-full text-left text-xs"><thead className="bg-slate-50"><tr>{['Center', 'SL', 'AD. NO', 'Name', 'Class', 'Subject', 'Juz', 'Marks', 'Status', 'Group Result', 'Overall Result', 'Grade', 'Examiner'].map(h => <th className="whitespace-nowrap px-3 py-3" key={h}>{h}</th>)}</tr></thead><tbody>{students.flatMap(s => {
        const subjects = data.subjects.filter(subject => subject.standard === s.standard && subject.question_count)
        const result = studentResult(s, data.subjects, data.valuations, finalized)
        return subjects.map(subject => {
            const v = data.valuations.find(v => v.student_id === s.student_id && v.subject_id === subject.id)
            const group = result.groups.find(g => g.subject_ids.includes(subject.id))
            return <tr key={`${s.student_id}:${subject.id}`} className="border-t"><td className="px-3 py-3">{data.centers.find(c => c.id === s.center_id)?.code}</td><td className="px-3">{s.serial_no}</td><td className="px-3">{s.student_id}</td><td className="min-w-40 px-3">{s.student_name}</td><td className="px-3">{s.standard}</td><td className="px-3">{subject.name}</td><td className="px-3">{v?.juz || '—'}</td><td className="whitespace-nowrap px-3">{v?.status === 'submitted' ? `${v.total} / ${subject.max_marks}` : '—'}</td><td className="px-3">{v?.status || 'pending'}</td><td className="min-w-40 px-3"><p>{group?.label}</p><p className="mt-1 font-semibold">{group?.complete ? `${group.total} / ${group.max} · ${group.passed ? 'Pass' : 'Fail'}` : 'Pending'}</p>{group?.rounded && <p className="mt-0.5 text-[10px] font-medium text-indigo-700">Rounded from {group.rawTotal}</p>}</td><td className="whitespace-nowrap px-3 font-semibold">{result.complete ? `${result.total} / ${result.max} · ${result.passed ? 'Pass' : 'Fail'}` : 'Pending'}</td><td className="px-3 font-semibold">{result.grade || '—'}</td><td className="px-3">{v?.examiner_name || '—'}</td></tr>
        })
    })}</tbody></table>{students.length === 0 && <p className="p-6 text-sm text-slate-500">No matching students.</p>}<div className="border-t bg-slate-50 p-4 text-xs">{students.filter(s => studentResult(s, data.subjects, data.valuations, finalized).complete).length} of {students.length} students fully submitted. Drafts are excluded from results.{finalized ? ' Results finalized (borderline round-off applied).' : ''}</div></div>
}
