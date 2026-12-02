"use client"
import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import axios, { isAxiosError } from 'axios'
import { ChevronDown, ChevronUp, Copy, ExternalLink, Loader2, Plus, Printer, RefreshCw, Save, ShieldCheck } from 'lucide-react'
import api from '@/lib/api'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { errorMessage, studentResult, studentStatus, subjectPassLabel, type PortalCenter, type PortalData, type PortalSubject } from '@/lib/exam-portal'
import PortalReports from './portal-reports'
import StudentMarkReset from './student-mark-reset'
import AdministratorMarkEditor from './administrator-mark-editor'
import PortalCenterAccessSummary from './portal-center-access-summary'
import ValuationSheetDownload from './valuation-sheet-download'
import FinalizeResultsModal from './finalize-results-modal'

const panel = 'rounded-xl border bg-white p-4 shadow-sm sm:p-5'
async function resolveClientError(error: unknown) {
    if (isAxiosError(error) && error.response?.data instanceof Blob) {
        try {
            const parsed = JSON.parse(await error.response.data.text()) as { error?: string }
            if (parsed?.error) return parsed.error
        } catch {
            // Fall through to default message when blob is not JSON.
        }
    }
    return errorMessage(error)
}

function CenterEditor({ center, onSave, busy, showLegacyPattern }: { center: PortalCenter; onSave: (id: string, body: unknown) => Promise<boolean>; busy: boolean; showLegacyPattern: boolean }) {
    const [name, setName] = useState(center.examiner_name)
    const [customPasscode, setCustomPasscode] = useState('')
    const [showPasscode, setShowPasscode] = useState(false)
    useEffect(() => { setName(center.examiner_name) }, [center.examiner_name])
    async function setPasscode() {
        if (center.has_passcode && !confirm(`Change Center ${center.code}'s passcode? Its signed-in examiners will need to sign in again.`)) return
        const saved = await onSave(center.id, { examiner_name: name, passcode: customPasscode })
        if (saved) setCustomPasscode('')
    }
    return <div id={`exam-center-${center.id}`} className="scroll-mt-24 rounded-xl border p-4">
        <div className="flex items-center justify-between"><h3 className="font-bold">{center.name}</h3><span className="text-xs text-slate-500">{center.locked ? 'Locked' : 'Unlocked'}</span></div>
        <Label className="mt-3 mb-2 block" htmlFor={`name-${center.id}`}>Examiner name</Label>
        <Input id={`name-${center.id}`} value={name} maxLength={120} onChange={event => setName(event.target.value)} />
        <div className="mt-3 flex flex-wrap gap-2"><Button size="sm" variant="outline" disabled={busy || !name.trim()} onClick={() => void onSave(center.id, { examiner_name: name })}>Save name</Button><Button size="sm" variant="outline" disabled={busy} onClick={() => { if (confirm(`${center.locked ? 'Unlock' : 'Lock'} this entire center?`)) void onSave(center.id, { locked: !center.locked }) }}>{center.locked ? 'Unlock' : 'Lock'}</Button></div>
        <div className="mt-4 border-t pt-3">
            <Label htmlFor={`passcode-${center.id}`}>Set examiner passcode</Label>
            <div className="mt-2 flex gap-2"><Input id={`passcode-${center.id}`} type={showPasscode ? 'text' : 'password'} autoComplete="new-password" minLength={6} maxLength={72} value={customPasscode} placeholder={showLegacyPattern ? `HYEN00${center.code}` : 'At least 6 characters'} disabled={busy} onChange={event => setCustomPasscode(event.target.value)} /><Button type="button" size="sm" variant="ghost" aria-label={`${showPasscode ? 'Hide' : 'Show'} new passcode for Center ${center.code}`} onClick={() => setShowPasscode(!showPasscode)}>{showPasscode ? 'Hide' : 'Show'}</Button></div>
            <div className="mt-3 flex flex-wrap gap-2"><Button size="sm" disabled={busy || customPasscode.trim().length < 6} onClick={() => void setPasscode()}>Set passcode</Button>{showLegacyPattern && <Button size="sm" variant="outline" disabled={busy} onClick={() => { setCustomPasscode(`HYEN00${center.code}`); setShowPasscode(true) }}>Use HYEN00{center.code}</Button>}<Button size="sm" variant="ghost" disabled={busy} onClick={() => { if (!center.has_passcode || confirm('Generate a random replacement? All this center’s signed-in sessions will end.')) void onSave(center.id, { examiner_name: name, reset_passcode: true }) }}>Generate random</Button></div>
        </div>
        <p className="mt-3 text-xs text-slate-500">{center.has_passcode ? 'Passcode configured. Set a new one here to change it.' : 'Set a passcode to make this center available for sign in.'}</p>
    </div>
}

const defaultSubject = { subject_id: '', name: 'Hifz Valuation', standard: '', question_count: '10', question_max: '10', min_marks: '40', result_group: '', result_group_min_marks: '', result_component_min_marks: '' }
export default function PortalAdministration({ examId, standalone = false, portalSlug, onExpired, onSignOut, initialData }: { examId: string; standalone?: boolean; portalSlug?: string; onExpired?: () => void; onSignOut?: () => void; initialData?: PortalData }) {
    const client = useMemo(() => standalone ? axios.create({baseURL:'/api',withCredentials:true,timeout:15000}) : api, [standalone])
    const base = standalone ? `/exam-portal/${encodeURIComponent(portalSlug || '')}/admin` : `/exams/${examId}/portal`
    const [data, setData] = useState<PortalData | null>(initialData || null)
    const [loading, setLoading] = useState(!initialData)
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    const [notice, setNotice] = useState('')
    const [slug, setSlug] = useState(initialData?.exam.portal_slug || '')
    const [enabled, setEnabled] = useState(initialData?.exam.portal_enabled || false)
    const [tab, setTab] = useState('overview')
    const [passcode, setPasscode] = useState<{ code: string; value: string } | null>(null)
    const [subject, setSubject] = useState(defaultSubject)
    const [file, setFile] = useState<File | null>(null)
    const [preview, setPreview] = useState<{total:number;unique:number;centers:{code:string;count:number}[];name_differences:string[]} | null>(null)
    const [filterCenter, setFilterCenter] = useState('')
    const [filterClass, setFilterClass] = useState('')
    const [search, setSearch] = useState('')
    const [mode, setMode] = useState('register')
    const [move, setMove] = useState({student_id:'',center_id:''})
    const [newCenter, setNewCenter] = useState('')
    const [passRulesOpen, setPassRulesOpen] = useState(false)
    const load = useCallback(async (audit = false) => {
        const response = await client.get(`${base}`, {params:{audit},timeout:15000})
        setData(response.data); setSlug(response.data.exam.portal_slug || ''); setEnabled(response.data.exam.portal_enabled)
    }, [base, client])
    useEffect(() => { if (initialData) return; void load().catch(e => { setError(errorMessage(e)); if (standalone && isAxiosError(e) && e.response?.status === 401) onExpired?.() }).finally(() => setLoading(false)) }, [load, standalone, onExpired, initialData])
    useEffect(() => {
        if (tab !== 'audit') return
        void load(true).catch(e => { setError(errorMessage(e)); if (standalone && isAxiosError(e) && e.response?.status === 401) onExpired?.() })
    }, [tab, load, standalone, onExpired])
    async function action(fn: (() => Promise<unknown>) | null, message: string) {
        setBusy(true); setError(''); setNotice('')
        try { if (fn) await fn(); await load(tab === 'audit'); setNotice(message); return true }
        catch (e) { setError(await resolveClientError(e)); if (standalone && isAxiosError(e) && e.response?.status === 401) onExpired?.(); return false } finally { setBusy(false) }
    }
    async function saveCenter(id: string, body: unknown) {
        return action(async () => { const response = await client.patch(`${base}/centers/${id}`, body); if (response.data.passcode) setPasscode({ code: data?.centers.find(c => c.id === id)?.code || '', value: response.data.passcode }) }, 'Center saved.')
    }
    async function importStudents(onlyPreview: boolean, useNov26 = false) {
        if (!file && !useNov26) { setError('Choose an allocation Excel workbook first.'); return }
        const body = new FormData()
        if (file) body.append('workbook', file); else body.append('source', 'nov26')
        await action(async () => { const response = await client.post(`${base}/import${onlyPreview ? '?preview=true' : ''}`, body, { headers: { 'Content-Type': 'multipart/form-data' }, timeout:120000 }); setPreview(onlyPreview ? response.data.summary : null) }, onlyPreview ? 'Allocation verified. Review the counts before importing.' : 'Exact student allocation imported. Default 10 × 10 Hifz subjects created for its standards.')
    }
    function editSubject(s: PortalSubject) {
        setSubject({
            subject_id: s.id,
            name: s.name,
            standard: s.standard,
            question_count: String(s.question_count || 10),
            question_max: String(s.question_max || 10),
            min_marks: String(Number(s.min_marks)),
            result_group: s.result_group || '',
            result_group_min_marks: s.result_group_min_marks != null ? String(Number(s.result_group_min_marks)) : '',
            result_component_min_marks: s.result_component_min_marks != null ? String(Number(s.result_component_min_marks)) : '',
        })
        setTab('setup')
    }
    if (loading) return <div className="flex justify-center p-20"><Loader2 className="animate-spin" aria-label="Loading administration" /></div>
    if (!data) return <div role="alert" className={panel}>{error || 'Exam not found.'}</div>
    const standards = [...new Set([...data.students.map(s => s.standard), ...data.subjects.map(s => s.standard)])].filter(Boolean).sort()
    const completed = data.students.filter(s => studentStatus(s, data.subjects, data.valuations) === 'submitted').length
    const draft = data.students.filter(s => studentStatus(s, data.subjects, data.valuations) === 'draft').length
    const finalized = Boolean(data.exam.results_finalized)
    const results = data.students.map(s => studentResult(s, data.subjects, data.valuations, finalized)).filter(r => r.complete)
    const percents = results.map(r => r.percentage || 0)
    const expected = data.students.reduce((n, s) => n + data.subjects.filter(sub => sub.standard === s.standard && sub.question_count).length, 0)
    const submitted = data.valuations.filter(v => v.status === 'submitted').length
    const examPath = `/hifz/exam/${data.exam.portal_slug}`
    const isNov26Exam = ['half-yearly-hifz-nov26', 'nov26'].includes(data.exam.portal_slug)
    const groupedStandards = standards.filter(std => data.subjects.some(s => s.standard === std && s.question_count && s.result_group))
    const passRulesByStandard = groupedStandards.map(std => ({
        standard: std,
        rule: studentResult({ student_id: '', student_name: '', standard: std, serial_no: 1, center_id: '' }, data.subjects, []),
    }))
    const questionCountNum = Number(subject.question_count) || 0
    const questionMaxNum = Number(subject.question_max) || 0
    const subjectMaxNum = questionCountNum * questionMaxNum
    const selectedMoveStudent = data.students.find(s => s.student_id === move.student_id)
    async function handleFinalize(nextFinalized: boolean) {
        return action(
            () => client.post(`${base}/finalize`, { finalized: nextFinalized, confirmed: true }),
            nextFinalized
                ? 'Exam results finalized and qualifying borderline marks rounded up.'
                : 'Exam finalization reverted. Marks returned to unrounded values.',
        )
    }
    return <div className={`${standalone ? 'mx-auto max-w-6xl p-4 sm:p-6 print:max-w-none print:p-0' : 'mx-auto max-w-[1600px] print:max-w-none'} space-y-5 pb-12 text-slate-900 print:space-y-2 print:pb-0`}>
        <style>{`@page { size: auto; margin: 8mm; } @media print { html, body { width: 100% !important; margin: 0 !important; padding: 0 !important; background: #ffffff !important; } #exam-print, #exam-print * { -webkit-print-color-adjust: exact; print-color-adjust: exact; } #exam-print { display: block !important; position: static !important; width: 100% !important; max-width: none !important; margin: 0 !important; padding: 0 !important; } #exam-print table { width: 100% !important; table-layout: auto; font-size: 9.5px; } } @media print and (orientation: landscape) { #exam-print h2 { font-size: 16px; margin-bottom: 10px; } #exam-print table { width: 100% !important; font-size: 12px; } #exam-print th, #exam-print td { padding: 7px 10px !important; } }`}</style>
        <header className="rounded-2xl bg-emerald-900 p-5 text-white sm:p-6 print:hidden">{standalone ? <button onClick={onSignOut} className="text-xs text-emerald-100 underline">Sign out of administration</button> : <Link href={`/admin/hifz/exams/${examId}`} className="text-xs text-emerald-100 underline">Back to exam</Link>}<div className="mt-3 flex flex-wrap items-center justify-between gap-4"><div><p className="mb-1 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-emerald-200"><ShieldCheck className="h-4 w-4" />Examination administration</p><h1 className="text-xl font-bold sm:text-2xl">{data.exam.title}</h1><p className="mt-2 text-sm text-emerald-100">{data.exam.portal_enabled ? 'Examiner portal open' : 'Examiner portal closed'} · {data.exam.is_active ? 'Exam active' : 'Exam completed — mark entry locked'}{finalized ? ' · Results finalized' : ''}</p></div><div className="flex flex-wrap gap-2"><FinalizeResultsModal data={data} busy={busy} onFinalize={handleFinalize} compact /><Button variant="outline" className="bg-white text-emerald-900" disabled={busy} onClick={() => void action(null, 'Latest marks loaded.')}><RefreshCw className="mr-2 h-4 w-4" />Refresh</Button>{data.exam.portal_slug && <Button asChild className="bg-white text-emerald-900 hover:bg-emerald-50"><Link target="_blank" href={examPath}><ExternalLink className="mr-2 h-4 w-4" />Examiner portal</Link></Button>}</div></div></header>
        {error && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800 print:hidden">{error}</div>}{notice && <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900 print:hidden">{notice}</div>}
        {passcode && <div role="status" className="rounded-xl border border-amber-300 bg-amber-50 p-4 print:hidden"><div className="flex flex-wrap items-center justify-between gap-3"><div><p className="font-bold">Center {passcode.code} — new passcode</p><code className="mt-2 block select-all text-xl">{passcode.value}</code><p className="mt-2 text-xs text-amber-900">Copy and share privately with this examiner. This passcode is shown only now.</p></div><div className="flex gap-2"><Button variant="outline" onClick={() => void navigator.clipboard.writeText(`Exam: ${data.exam.title}\nLink: ${location.origin}${examPath}\nCenter: ${passcode.code}\nPasscode: ${passcode.value}`).then(() => setNotice('Examiner login details copied.')).catch(() => setError('Clipboard unavailable. Select and copy the passcode.'))}><Copy className="mr-2 h-4 w-4" />Copy login details</Button><Button variant="ghost" onClick={() => setPasscode(null)}>Dismiss</Button></div></div></div>}
        <nav className="flex gap-1 overflow-x-auto rounded-xl border bg-white p-1 print:hidden" aria-label="Exam administration sections">{[['overview','Progress'],['setup','Portal & subjects'],['centers','Centers & examiners'],['results','Results & reports'],['audit','Activity']].map(([value,label]) => <button key={value} onClick={() => setTab(value)} className={`whitespace-nowrap rounded-lg px-4 py-2.5 text-sm font-semibold ${tab === value ? 'bg-emerald-50 text-emerald-800' : 'text-slate-500 hover:bg-slate-50'}`}>{label}</button>)}</nav>
        {(tab === 'overview' || tab === 'setup') && <div className="print:hidden"><PortalCenterAccessSummary data={data} onManage={() => setTab('centers')} /></div>}
        {(tab === 'overview' || tab === 'results') && <div className="print:hidden"><ValuationSheetDownload data={data} download={async(center,mode)=>{
            try {
                const response = await client.get(`${base}/valuation-sheets`,{params:{center_id:center||undefined,mode},responseType:'blob'})
                const url = URL.createObjectURL(response.data)
                const link = document.createElement('a')
                link.href = url
                link.download = `${data.exam.portal_slug||'exam'}-${center?`center-${data.centers.find(c=>c.id===center)?.code}`:'all-centers'}-valuation-${mode}.xlsx`
                document.body.appendChild(link); link.click(); link.remove()
                setTimeout(()=>URL.revokeObjectURL(url),1000)
            } catch (e) {
                if (standalone && isAxiosError(e) && e.response?.status === 401) onExpired?.()
                throw new Error(await resolveClientError(e))
            }
        }} /></div>}
        {tab === 'overview' && <>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{[['Students',data.students.length],['Centers / examiners',`${data.centers.length} / ${data.centers.filter(c=>c.examiner_name).length}`],['Fully submitted',completed],['Pending / draft',`${data.students.length-completed-draft} / ${draft}`]].map(([label,value])=><div key={label} className={panel}><p className="text-xs font-semibold uppercase text-slate-500">{label}</p><p className="mt-2 text-3xl font-bold text-emerald-900">{value}</p></div>)}</div>
            <div className={panel}><h2 className="font-bold">Valuation progress</h2><p className="mt-1 text-sm text-slate-500">{submitted} of {expected} subject valuations submitted. {data.valuations.filter(v=>v.status==='draft').length} saved drafts.</p><div className="mt-4 h-3 rounded-full bg-slate-100"><div className="h-3 rounded-full bg-emerald-600" style={{width:`${expected?submitted/expected*100:0}%`}} /></div><p className="mt-4 text-sm">Completed student average: {percents.length ? `${(percents.reduce((a,b)=>a+b,0)/percents.length).toFixed(1)}%` : '—'} · Highest: {percents.length?`${Math.max(...percents).toFixed(1)}%`:'—'} · Lowest: {percents.length?`${Math.min(...percents).toFixed(1)}%`:'—'}</p></div>
            <div className="grid gap-4 lg:grid-cols-2"><section className={panel}><h2 className="mb-4 font-bold">Center completion</h2>{data.centers.map(c=>{const students=data.students.filter(s=>s.center_id===c.id);const done=students.filter(s=>studentStatus(s,data.subjects,data.valuations)==='submitted').length;const scores=students.map(s=>studentResult(s,data.subjects,data.valuations,finalized)).filter(r=>r.complete);return <div key={c.id} className="mb-4"><div className="mb-1 flex justify-between gap-2 text-sm"><span className="font-semibold">Center {c.code} <span className="font-normal text-slate-500">{c.examiner_name||'Unassigned'}</span></span><span>{done}/{students.length} · Avg {scores.length?(scores.reduce((n,r)=>n+(r.percentage||0),0)/scores.length).toFixed(1)+'%':'—'}</span></div><div className="h-1.5 rounded-full bg-slate-100"><div className="h-full rounded-full bg-emerald-600" style={{width:`${students.length?done/students.length*100:0}%`}} /></div></div>})}</section><section className={panel}><h2 className="mb-4 font-bold">Class summary</h2><table className="w-full text-left text-sm"><thead><tr className="border-b text-xs text-slate-500"><th className="pb-2">Class</th><th>Students</th><th>Completed</th><th>Average</th></tr></thead><tbody>{standards.map(standard=>{const students=data.students.filter(s=>s.standard===standard);const scores=students.map(s=>studentResult(s,data.subjects,data.valuations,finalized)).filter(r=>r.complete);return <tr className="border-b" key={standard}><td className="py-3 font-medium">{standard}</td><td>{students.length}</td><td>{scores.length}</td><td>{scores.length?(scores.reduce((n,r)=>n+(r.percentage||0),0)/scores.length).toFixed(1)+'%':'—'}</td></tr>})}</tbody></table></section></div>
            {!data.students.length && <div className={panel}><h2 className="font-bold">Set up this exam</h2><p className="mt-2 text-sm text-slate-500">Open examiner access whenever needed. Import students and generate passcodes for the centers you want examiners to use.</p><Button className="mt-4" onClick={()=>setTab('setup')}>Start setup</Button></div>}
        </>}
        {(tab === 'setup' || tab === 'results') && <div className="print:hidden"><FinalizeResultsModal data={data} busy={busy} onFinalize={handleFinalize} /></div>}
        {(tab === 'setup' || tab === 'results') && passRulesByStandard.length > 0 && (
            <section className={`${panel} print:hidden`} aria-label="Pass requirements">
                <button
                    type="button"
                    onClick={() => setPassRulesOpen(open => !open)}
                    aria-expanded={passRulesOpen}
                    className="flex w-full items-center justify-between gap-3 text-left"
                >
                    <div>
                        <h2 className="font-bold">Pass requirements</h2>
                        <p className="mt-0.5 text-xs text-slate-500">{passRulesByStandard.length} class rules configured · Click to {passRulesOpen ? 'collapse' : 'expand'}</p>
                    </div>
                    {passRulesOpen ? <ChevronUp className="h-5 w-5 text-slate-500" /> : <ChevronDown className="h-5 w-5 text-slate-500" />}
                </button>
                {passRulesOpen && (
                    <div className="mt-3 space-y-3 border-t pt-3">
                        {passRulesByStandard.map(({ standard, rule }) => (
                            <div key={standard} className="rounded-lg border bg-slate-50 p-3 text-sm">
                                <p className="font-semibold text-slate-800">{standard} · Minimum total: {rule.minTotal} / {rule.max}</p>
                                <ul className="mt-1 list-inside list-disc text-slate-700">
                                    {rule.groups.map(group => (
                                        <li key={group.key}>
                                            {group.label}: at least {group.min} / {group.max}
                                            {group.components.some(c => c.min !== null)
                                                ? ` (${group.components.filter(c => c.min !== null).map(c => `${c.label} min ${c.min}`).join(', ')})`
                                                : ''}
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        ))}
                        <p className="text-xs text-slate-600">Every group must reach its minimum; higher marks in one group cannot make up for lower marks in another.</p>
                    </div>
                )}
            </section>
        )}
        {tab === 'setup' && <>
            <section className={panel}><h2 className="font-bold">Exam link and access</h2><div className="mt-4 grid gap-4 sm:grid-cols-[1fr_auto] sm:items-end"><div><Label htmlFor="portal-slug">URL name</Label><div className="mt-2 flex items-center gap-2"><span className="text-sm text-slate-500">/hifz/exam/</span><Input id="portal-slug" disabled={standalone} value={slug} maxLength={80} onChange={e=>setSlug(e.target.value)} placeholder="hy26" /></div></div><Button disabled={busy} onClick={()=>void action(()=>client.patch(`${base}`,{slug,enabled}), 'Portal settings saved.')}><Save className="mr-2 h-4 w-4" />Save settings</Button></div><label className="mt-4 flex items-center gap-3 text-sm"><input type="checkbox" className="h-4 w-4 accent-emerald-800" checked={enabled} onChange={e=>setEnabled(e.target.checked)} />Open examiner access</label>{enabled && !data.exam.portal_enabled && <p className="mt-2 text-sm text-amber-900">Examiner access is still closed until Save settings succeeds.</p>}{data.exam.portal_slug&&<p className="mt-3 break-all text-sm text-emerald-800">{typeof window !== 'undefined'?location.origin:''}{examPath}</p>}</section>
            <section id="portal-student-allocation" className={`${panel} scroll-mt-24`}><h2 className="font-bold">Student allocation</h2><p className="mt-2 text-sm text-slate-500">Upload an Excel workbook with sheets named Exam Center A, Exam Center B, etc. (columns: Serial, Admission No, Name, Class). Import preserves center and serial numbers and matches existing students by admission number.</p>{data.students.length?<p className="mt-4 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{data.students.length} students imported. Use Centers & examiners to move an individual student.</p>:<><div className="mt-4"><Label htmlFor="allocation-file">Allocation workbook (.xlsx / .xls)</Label><Input id="allocation-file" type="file" accept=".xlsx,.xls" className="mt-2" onChange={e=>{setFile(e.target.files?.[0]||null);setPreview(null)}} /></div><div className="mt-4 flex flex-wrap gap-2"><Button variant="outline" disabled={busy||!file} onClick={()=>void importStudents(true)}>Verify allocation</Button><Button disabled={busy||!preview} onClick={()=>{if(confirm(`Import exactly ${preview?.total} students with these center assignments?`)) void importStudents(false, !file && isNov26Exam)}}>Import verified allocation</Button>{isNov26Exam && !file && <Button variant="ghost" disabled={busy} onClick={()=>void importStudents(true, true)}>Verify bundled Nov 2026 allocation</Button>}</div>{preview&&<div className="mt-4 rounded-lg bg-slate-50 p-4 text-sm"><p>{preview.total} students · {preview.unique} matched admission numbers</p><p className="mt-2">{preview.centers.map(c=>`${c.code}: ${c.count}`).join(' · ')}</p>{preview.name_differences.length>0&&<p className="mt-2 text-amber-800">Workbook names differ from current records: {preview.name_differences.join(', ')}. The exam roster preserves workbook names.</p>}</div>}</>}</section>
            <section id="portal-subject-setup" className={`${panel} scroll-mt-24`}><div className="flex justify-between gap-3"><div><h2 className="font-bold">Subjects and questions</h2><p className="mt-1 text-sm text-slate-500">Each standard can have its own subjects. Maximum = questions × marks per question.</p></div><Button variant="outline" onClick={()=>setSubject(defaultSubject)}><Plus className="mr-2 h-4 w-4" />New</Button></div><form className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-6" onSubmit={e=>{e.preventDefault();void action(async()=>{await client.post(`${base}/subjects`,{subject_id:subject.subject_id||undefined,name:subject.name,standard:subject.standard,question_count:Number(subject.question_count),question_max:Number(subject.question_max),min_marks:Number(subject.min_marks),result_group:subject.result_group.trim()||null,result_group_min_marks:subject.result_group.trim()&&subject.result_group_min_marks!==''?Number(subject.result_group_min_marks):null,result_component_min_marks:subject.result_group.trim()&&subject.result_component_min_marks!==''?Number(subject.result_component_min_marks):null});setSubject(defaultSubject)},'Subject saved.')}}><div className="lg:col-span-2"><Label htmlFor="subject-name">Subject</Label><Input id="subject-name" className="mt-2" value={subject.name} required onChange={e=>setSubject({...subject,name:e.target.value})} /></div><div><Label htmlFor="subject-standard">Standard</Label><Input id="subject-standard" list="exam-standards" className="mt-2" value={subject.standard} required onChange={e=>setSubject({...subject,standard:e.target.value})} /><datalist id="exam-standards">{standards.map(s=><option value={s} key={s}/>)}</datalist></div>{[['question_count','Questions',1,50],['question_max','Marks / question',1,100],['min_marks','Pass mark',0,subjectMaxNum]].map(([key,label,min,max])=><div key={String(key)}><Label htmlFor={String(key)}>{label}</Label><Input id={String(key)} className="mt-2" type="number" required min={Number(min)} max={Number(max)} step={1} value={subject[key as 'question_count'|'question_max'|'min_marks']} onChange={e=>setSubject({...subject,[key]:e.target.value})}/></div>)}<div className="lg:col-span-2"><Label htmlFor="result-group">Result group (optional)</Label><Input id="result-group" className="mt-2" placeholder="e.g. Hifz Valuation + Hifz Portion" maxLength={120} value={subject.result_group} onChange={e=>setSubject({...subject,result_group:e.target.value, ...(!e.target.value.trim()?{result_group_min_marks:'',result_component_min_marks:''}:{})})} /></div><div className="lg:col-span-2"><Label htmlFor="result-group-min">Group pass mark</Label><Input id="result-group-min" className="mt-2" type="number" min={0} step="any" disabled={!subject.result_group.trim()} required={!!subject.result_group.trim()} placeholder="Combined pass mark" value={subject.result_group_min_marks} onChange={e=>setSubject({...subject,result_group_min_marks:e.target.value})} /></div><div className="lg:col-span-2"><Label htmlFor="result-component-min">Component minimum (optional)</Label><Input id="result-component-min" className="mt-2" type="number" min={0} max={subjectMaxNum} step="any" disabled={!subject.result_group.trim()} placeholder="Minimum in this subject" value={subject.result_component_min_marks} onChange={e=>setSubject({...subject,result_component_min_marks:e.target.value})} /></div><div className="flex items-center justify-between sm:col-span-2 lg:col-span-6"><p className="text-sm font-semibold">Maximum: {subjectMaxNum}</p><Button disabled={busy}>{subject.subject_id?'Update subject':'Add subject'}</Button></div></form><div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{data.subjects.map(s=><button key={s.id} onClick={()=>editSubject(s)} className="rounded-lg border p-3 text-left hover:bg-slate-50"><p className="font-semibold">{s.name} · {s.standard}</p><p className="mt-1 text-xs text-slate-500">{s.question_count?`${s.question_count} questions × ${s.question_max} = ${s.max_marks}`:'Not configured for examiner entry'} · {subjectPassLabel(s,data.subjects)}{s.result_component_min_marks!=null?` · Min ${s.result_component_min_marks}`:''}</p><p className="mt-2 text-xs text-emerald-800">Configure</p></button>)}</div></section>
        </>}
        {tab === 'centers' && <section className={panel}><h2 className="font-bold">Add an exam center</h2><form className="mt-3 flex flex-wrap gap-3" onSubmit={e=>{e.preventDefault();void action(async()=>{await client.post(`${base}/centers`,{code:newCenter});setNewCenter('')},'Center created.')}}><Input className="max-w-48" aria-label="New center code" placeholder="Center code, e.g. K" maxLength={12} value={newCenter} onChange={e=>setNewCenter(e.target.value.toUpperCase())}/><Button disabled={busy||!newCenter.trim()}>Add center</Button></form>{data.centers.filter(c=>!data.students.some(s=>s.center_id===c.id)).map(c=><div className="mt-3 flex items-center justify-between gap-3 rounded-lg border p-3 text-sm" key={c.id}><span>{c.name} · Empty</span><Button size="sm" variant="outline" disabled={busy} onClick={()=>{if(confirm(`Delete empty center ${c.code}? Its examiner access will be revoked.`))void action(()=>client.delete(`${base}/centers/${c.id}`),'Empty center deleted.')}}>Delete empty center</Button></div>)}</section>}{tab === 'centers' && <><section className={panel}><h2 className="font-bold">Centers and examiner access</h2><p className="mt-2 text-sm text-slate-500">Each examiner receives a separate center code and passcode and sees only that center&apos;s roster.</p><div className="mt-5 grid gap-4 md:grid-cols-2 xl:grid-cols-3">{data.centers.map(c=><CenterEditor key={c.id} center={c} onSave={saveCenter} busy={busy} showLegacyPattern={isNov26Exam}/>)}</div></section><section className={panel}><h2 className="font-bold">Move a student</h2><p className="mt-1 text-sm text-slate-500">Existing marks follow the student. Serial numbers restart from 1 in each center.</p><div className="mt-4 grid gap-3 sm:grid-cols-[1fr_1fr_auto]"><select aria-label="Student to move" className="h-10 rounded-md border px-3 text-sm" value={move.student_id} onChange={e=>setMove({student_id:e.target.value,center_id:''})}><option value="">Choose student</option>{data.students.map(s=><option value={s.student_id} key={s.student_id}>{s.student_id} · {s.student_name} · {data.centers.find(c=>c.id===s.center_id)?.code}</option>)}</select><select aria-label="Destination center" className="h-10 rounded-md border px-3 text-sm" value={move.center_id} onChange={e=>setMove({...move,center_id:e.target.value})}><option value="">Destination center</option>{data.centers.filter(c=>!selectedMoveStudent||c.id!==selectedMoveStudent.center_id).map(c=><option value={c.id} key={c.id}>{c.name}</option>)}</select><Button disabled={busy||!move.student_id||!move.center_id} onClick={()=>{if(confirm('Move this student to the selected center?'))void action(async()=>{await client.post(`${base}/move`,move);setMove({student_id:'',center_id:''})},'Student moved.')}}>Move student</Button></div></section></>}
        {tab === 'results' && <>
            <section className={`${panel} print:hidden`}><div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-bold">Results and printable sheets</h2><div className="flex gap-2"><Button variant="outline" disabled={busy} onClick={()=>void action(async()=>{const isFinal=mode==='final';const response=await client.get(`${base}/export`,{params:{mode:isFinal?'final':'register',center_id:isFinal&&filterCenter?filterCenter:undefined,standard:isFinal&&filterClass?filterClass:undefined,search:isFinal&&search?search:undefined},responseType:'blob'});const url=URL.createObjectURL(response.data);const link=document.createElement('a');link.href=url;link.download=`${data.exam.portal_slug||'exam'}-${isFinal?'total-final-report':'results'}.xlsx`;document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000)},mode==='final'?'Total Final Report exported to Excel.':'Excel result register exported.')}>Export Excel</Button><Button variant="outline" onClick={()=>window.print()}><Printer className="mr-2 h-4 w-4"/>Print / PDF</Button></div></div><div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4"><Input aria-label="Search students" placeholder="Student name / admission no" value={search} onChange={e=>setSearch(e.target.value)}/><select aria-label="Filter center" className="rounded-md border px-3 text-sm" value={filterCenter} onChange={e=>setFilterCenter(e.target.value)}><option value="">All centers</option>{data.centers.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select><select aria-label="Filter class" className="rounded-md border px-3 text-sm" value={filterClass} onChange={e=>setFilterClass(e.target.value)}><option value="">All classes</option>{standards.map(s=><option key={s}>{s}</option>)}</select><select aria-label="Report type" className="rounded-md border px-3 text-sm" value={mode} onChange={e=>setMode(e.target.value)}>{[['register','Result register'],['final','Total final report'],['individual','Individual results'],['allocations','Center student lists'],['blank','Blank valuation sheets'],['completed','Completed valuations']].map(([v,label])=><option key={v} value={v}>{label}</option>)}</select></div></section>
            <div className="print:hidden"><AdministratorMarkEditor data={data} busy={busy} saveError={error} onSave={body => action(() => client.post(`${base}/edit-valuation`, body), 'Valuation updated.')} /></div>
            <div className="print:hidden"><StudentMarkReset data={data} busy={busy} onReset={studentId => action(() => client.post(`${base}/reset-student`, {student_id:studentId,confirmed:true}), 'Student marks reset. The examiner can start again with blank marks.')} /></div>
            <div id="exam-print"><h2 className="mb-4 font-bold">{data.exam.title}</h2><PortalReports data={data} center={filterCenter} standard={filterClass} search={search} mode={mode}/></div>
            <section className={`${panel} print:hidden`}><h2 className="font-bold">Reopen a submitted valuation</h2><p className="mt-1 text-sm text-slate-500">Reopening removes the published result until the examiner submits again. The previous marks remain in the activity history.</p><div className="mt-4 space-y-2">{data.valuations.filter(v=>v.status==='submitted'&&(!filterCenter||data.students.some(s=>s.student_id===v.student_id&&s.center_id===filterCenter))&&(!filterClass||data.students.some(s=>s.student_id===v.student_id&&s.standard===filterClass))&&`${v.student_id} ${data.students.find(s=>s.student_id===v.student_id)?.student_name}`.toLowerCase().includes(search.toLowerCase())).map(v=><div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3" key={`${v.student_id}:${v.subject_id}`}><p className="text-sm">{v.student_id} · {data.students.find(s=>s.student_id===v.student_id)?.student_name} · {data.subjects.find(s=>s.id===v.subject_id)?.name} · <strong>{v.total}</strong></p><Button variant="outline" size="sm" disabled={busy} onClick={()=>{if(confirm('Reopen this valuation and temporarily remove its published result?'))void action(()=>client.post(`${base}/reopen`,{student_id:v.student_id,subject_id:v.subject_id,confirmed:true}),'Valuation reopened for corrections.')}}>Reopen</Button></div>)}</div></section>
        </>}
        {tab === 'audit' && <section className={panel}><h2 className="font-bold">Recent activity</h2><p className="mt-1 text-sm text-slate-500">Latest 100 actions. Passcodes are never recorded here.</p><div className="mt-4 space-y-3">{data.audit.map((a,i)=><details className="rounded-lg border p-3 text-sm" key={i}><summary className="cursor-pointer">{new Date(a.created_at).toLocaleString()} · {a.action.replaceAll('_',' ')} · {a.actor}</summary><pre className="mt-3 overflow-x-auto whitespace-pre-wrap rounded-lg bg-slate-50 p-3 text-xs">{JSON.stringify(a.details,null,2)}</pre></details>)}</div></section>}
        {busy && <div role="status" className="fixed bottom-5 right-5 flex items-center gap-2 rounded-full bg-slate-900 px-5 py-3 text-sm text-white shadow-lg"><Loader2 className="h-4 w-4 animate-spin"/>Saving…</div>}
    </div>
}
