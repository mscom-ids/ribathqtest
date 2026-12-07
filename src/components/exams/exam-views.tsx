"use client"

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useForm } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import {
    ArrowLeft,
    BookOpen,
    Calendar,
    CalendarDays,
    Check,
    ChevronRight,
    ClipboardList,
    GraduationCap,
    Loader2,
    Plus,
    Search,
    Sparkles,
    Trash2,
} from "lucide-react"
import { format } from "date-fns"
import * as z from "zod"
import api from "@/lib/api"
import { subjectPassLabel } from "@/lib/exam-portal"
import AdministrationPasscodeSettings from "@/components/exams/administration-passcode-settings"
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
    AlertDialogTrigger,
} from "@/components/ui/alert-dialog"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

type Exam = { id: string; title: string; department?: string; start_date: string; is_active: boolean; portal_slug?: string }
type Subject = {
    id: string
    name: string
    max_marks: number
    min_marks: number
    standard: string | null
    question_count?: number | null
    result_group?: string | null
    result_group_min_marks?: number | string | null
}
type Student = { adm_no: string; name: string; standard: string }
type Result = { subject_id: string; student_id: string; marks_obtained: number; remarks?: string | null; is_absent?: boolean }
type Draft = Record<string, { marks: string; remarks: string; absent: boolean }>

const BASE_STANDARDS = ["5th", "6th", "7th", "8th", "9th", "10th", "11th", "12th"]
const ACCENTS = [
    { bar: "bg-blue-500", icon: "bg-blue-50 text-blue-600", hover: "hover:border-blue-200" },
    { bar: "bg-violet-500", icon: "bg-violet-50 text-violet-600", hover: "hover:border-violet-200" },
    { bar: "bg-emerald-500", icon: "bg-emerald-50 text-emerald-600", hover: "hover:border-emerald-200" },
    { bar: "bg-orange-500", icon: "bg-orange-50 text-orange-600", hover: "hover:border-orange-200" },
]

function rankStandard(std: string) {
    const idx = BASE_STANDARDS.indexOf(std)
    return idx === -1 ? BASE_STANDARDS.length : idx
}

function formatDepartmentLabel(department: string) {
    return department.charAt(0).toUpperCase() + department.slice(1)
}

function readApiError(error: unknown, fallback: string) {
    const candidate = error as { response?: { data?: { error?: string } }; message?: string } | undefined
    return candidate?.response?.data?.error || candidate?.message || fallback
}

export function DepartmentExamsListView({ department, basePath }: { department: string; basePath: string }) {
    const departmentName = formatDepartmentLabel(department)
    const [exams, setExams] = useState<Exam[]>([])
    const [loading, setLoading] = useState(true)

    useEffect(() => {
        api.get("/exams", { params: { department: departmentName } })
            .then(response => setExams(response.data.exams || []))
            .catch(error => alert(error.response?.data?.error || "Failed to load exams"))
            .finally(() => setLoading(false))
    }, [departmentName])

    const active = exams.filter(exam => exam.is_active)
    const completed = exams.filter(exam => !exam.is_active)

    const examCard = (exam: Exam) => (
        <Link
            key={exam.id}
            href={`${basePath}/${exam.id}`}
            className="group relative overflow-hidden rounded-xl border bg-white p-4 shadow-sm transition-all hover:-translate-y-0.5 hover:border-blue-200 hover:shadow-md dark:bg-slate-950"
        >
            <div className={`absolute inset-x-0 top-0 h-1 ${exam.is_active ? "bg-gradient-to-r from-emerald-500 to-teal-400" : "bg-slate-300"}`} />
            <div className="flex items-start gap-4">
                <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${exam.is_active ? "bg-emerald-50 text-emerald-600" : "bg-slate-100 text-slate-500"}`}>
                    <GraduationCap className="h-5 w-5" />
                </div>
                <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-3">
                        <h3 className="line-clamp-2 font-bold leading-snug">{exam.title}</h3>
                        <ChevronRight className="h-5 w-5 shrink-0 text-slate-400 transition group-hover:translate-x-1 group-hover:text-emerald-600" />
                    </div>
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                        <Badge variant={exam.is_active ? "default" : "secondary"} className={exam.is_active ? "bg-emerald-600" : ""}>
                            {exam.is_active ? "Active" : "Completed"}
                        </Badge>
                        <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
                            <Calendar className="h-3.5 w-3.5" />
                            {format(new Date(exam.start_date), "dd MMM yyyy")}
                        </span>
                    </div>
                </div>
            </div>
        </Link>
    )

    return (
        <div className="mx-auto w-full max-w-[1600px] space-y-4 pb-10">
            <header className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-blue-700 via-blue-600 to-indigo-600 px-5 py-4 text-white shadow-sm sm:px-6">
                <div
                    className="pointer-events-none absolute inset-0 opacity-15"
                    style={{ backgroundImage: "linear-gradient(to right, rgba(255,255,255,.5) 1px, transparent 1px)", backgroundSize: "76px 100%" }}
                />
                <div className="absolute -right-8 top-1/2 h-28 w-28 -translate-y-1/2 rounded-full border-[10px] border-white/15" />
                <div className="relative flex flex-wrap items-center justify-between gap-3">
                    <div>
                        <div className="mb-0.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-blue-100">
                            <Sparkles className="h-3.5 w-3.5" />
                            Examination center
                        </div>
                        <h1 className="text-xl font-bold sm:text-2xl">{departmentName} examinations</h1>
                        <p className="mt-0.5 text-[13px] font-medium text-blue-100">Plan exams, configure subjects, and record results.</p>
                    </div>
                    <Button asChild size="sm" className="bg-white text-blue-700 shadow-sm hover:bg-blue-50">
                        <Link href={`${basePath}/create`}>
                            <Plus className="mr-1.5 h-4 w-4" />
                            Create exam
                        </Link>
                    </Button>
                </div>
            </header>

            <div className="grid grid-cols-3 gap-3">
                {[
                    ["Total exams", exams.length, "bg-blue-50 text-blue-700", "bg-blue-100"],
                    ["Active", active.length, "bg-emerald-50 text-emerald-700", "bg-emerald-100"],
                    ["Completed", completed.length, "bg-violet-50 text-violet-700", "bg-violet-100"],
                ].map(([label, value, colors, iconColors]) => (
                    <Card key={String(label)} className="border-slate-200/70 shadow-sm">
                        <CardContent className="flex items-center justify-between p-3.5 sm:p-4">
                            <div>
                                <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500 sm:text-xs">{label}</p>
                                <p className={`mt-0.5 text-2xl font-extrabold ${String(colors).split(" ")[1]}`}>{value}</p>
                            </div>
                            <div className={`hidden h-10 w-10 items-center justify-center rounded-xl sm:flex ${iconColors}`}>
                                <GraduationCap className={`h-5 w-5 ${String(colors).split(" ")[1]}`} />
                            </div>
                        </CardContent>
                    </Card>
                ))}
            </div>

            {loading ? (
                <div className="flex justify-center py-20"><Loader2 className="h-7 w-7 animate-spin text-emerald-600" /></div>
            ) : exams.length === 0 ? (
                <Card>
                    <CardContent className="py-16 text-center">
                        <h2 className="font-semibold">No exams yet</h2>
                        <p className="mt-1 text-sm text-muted-foreground">Create an exam to begin subject setup.</p>
                        <Button asChild className="mt-5 bg-emerald-600 hover:bg-emerald-700">
                            <Link href={`${basePath}/create`}>Create exam</Link>
                        </Button>
                    </CardContent>
                </Card>
            ) : (
                <div className="space-y-6">
                    {active.length > 0 && (
                        <section>
                            <h2 className="mb-2 text-[16px] font-extrabold text-slate-800">Active examinations</h2>
                            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{active.map(examCard)}</div>
                        </section>
                    )}
                    {completed.length > 0 && (
                        <section>
                            <h2 className="mb-2 text-[16px] font-extrabold text-slate-800">Completed examinations</h2>
                            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{completed.map(examCard)}</div>
                        </section>
                    )}
                </div>
            )}
        </div>
    )
}

const createExamSchema = z.object({
    title: z.string().trim().min(2, "Enter an exam name"),
    start_date: z.string().min(1, "Choose a start date"),
    end_date: z.string().optional(),
}).refine(values => !values.end_date || values.end_date >= values.start_date, {
    message: "End date must be after the start date",
    path: ["end_date"],
})
type CreateExamValues = z.infer<typeof createExamSchema>

export function CreateDepartmentExamView({ department, basePath }: { department: string; basePath: string }) {
    const departmentName = formatDepartmentLabel(department)
    const router = useRouter()
    const [saving, setSaving] = useState(false)
    const form = useForm<CreateExamValues>({
        resolver: zodResolver(createExamSchema),
        defaultValues: { title: "", start_date: new Date().toISOString().slice(0, 10), end_date: "" },
    })

    async function submit(values: CreateExamValues) {
        setSaving(true)
        try {
            const response = await api.post("/exams", {
                ...values,
                end_date: values.end_date || null,
                department: departmentName,
                type: departmentName,
                is_active: true,
            })
            router.push(`${basePath}/${response.data.exam.id}`)
        } catch (error: unknown) {
            alert(readApiError(error, "Failed to create exam"))
            setSaving(false)
        }
    }

    return (
        <div className="mx-auto max-w-3xl space-y-4 pb-10">
            <header className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-blue-700 via-blue-600 to-indigo-600 px-5 py-4 text-white shadow-sm sm:px-6">
                <div
                    className="pointer-events-none absolute inset-0 opacity-15"
                    style={{ backgroundImage: "linear-gradient(to right, rgba(255,255,255,.5) 1px, transparent 1px)", backgroundSize: "76px 100%" }}
                />
                <div className="absolute -right-8 top-1/2 h-28 w-28 -translate-y-1/2 rounded-full border-[10px] border-white/15" />
                <div className="relative flex items-center gap-3">
                    <Button variant="ghost" size="icon" onClick={() => router.push(basePath)} className="h-9 w-9 text-white hover:bg-white/10 hover:text-white">
                        <ArrowLeft className="h-4 w-4" />
                    </Button>
                    <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-white/15">
                        <GraduationCap className="h-5 w-5" />
                    </div>
                    <div>
                        <h1 className="text-xl font-bold sm:text-2xl">Create {departmentName.toLowerCase()} exam</h1>
                        <p className="text-[13px] font-medium text-blue-100">Add dates now, then configure subjects by standard.</p>
                    </div>
                </div>
            </header>
            <Card className="border-0 shadow-lg">
                <CardContent className="p-5 sm:p-7">
                    <Form {...form}>
                        <form onSubmit={form.handleSubmit(submit)} className="space-y-6">
                            <FormField
                                control={form.control}
                                name="title"
                                render={({ field }) => (
                                    <FormItem>
                                        <FormLabel>Exam name</FormLabel>
                                        <FormControl><Input autoFocus placeholder="Example: First term examination 2026–27" {...field} /></FormControl>
                                        <FormMessage />
                                    </FormItem>
                                )}
                            />
                            <div className="grid gap-5 sm:grid-cols-2">
                                <FormField
                                    control={form.control}
                                    name="start_date"
                                    render={({ field }) => (
                                        <FormItem>
                                            <FormLabel>Start date</FormLabel>
                                            <FormControl><Input type="date" {...field} /></FormControl>
                                            <FormMessage />
                                        </FormItem>
                                    )}
                                />
                                <FormField
                                    control={form.control}
                                    name="end_date"
                                    render={({ field }) => (
                                        <FormItem>
                                            <FormLabel>End date <span className="font-normal text-muted-foreground">(optional)</span></FormLabel>
                                            <FormControl><Input type="date" {...field} /></FormControl>
                                            <FormMessage />
                                        </FormItem>
                                    )}
                                />
                            </div>
                            <div className="flex flex-col-reverse gap-2 border-t pt-5 sm:flex-row sm:justify-end">
                                <Button type="button" variant="outline" onClick={() => router.push(basePath)}>Cancel</Button>
                                <Button type="submit" disabled={saving} className="bg-emerald-600 hover:bg-emerald-700">
                                    {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                                    Create and add subjects
                                </Button>
                            </div>
                        </form>
                    </Form>
                </CardContent>
            </Card>
        </div>
    )
}

export function DepartmentExamDetailView({ examId, department, basePath }: { examId: string; department: string; basePath: string }) {
    const router = useRouter()
    const [exam, setExam] = useState<Exam | null>(null)
    const [subjects, setSubjects] = useState<Subject[]>([])
    const [loading, setLoading] = useState(true)
    const [deleting, setDeleting] = useState(false)
    const [confirmation, setConfirmation] = useState("")

    useEffect(() => {
        api.get(`/exams/${examId}`)
            .then(response => {
                setExam(response.data.exam)
                setSubjects(response.data.subjects || [])
            })
            .catch(error => alert(error.response?.data?.error || "Failed to load exam"))
            .finally(() => setLoading(false))
    }, [examId])

    async function setStatus(is_active: boolean) {
        try {
            await api.patch(`/exams/${examId}/status`, { is_active })
            setExam(current => current ? { ...current, is_active } : current)
        } catch (error: unknown) { alert(readApiError(error, "Failed to update exam")) }
    }

    async function deleteExam() {
        if (!exam || confirmation !== exam.title) return
        setDeleting(true)
        try {
            await api.delete(`/exams/${examId}`)
            router.replace(basePath)
        } catch (error: unknown) {
            alert(readApiError(error, "Failed to delete exam"))
            setDeleting(false)
        }
    }

    if (loading) return <div className="flex min-h-[50vh] items-center justify-center"><Loader2 className="h-7 w-7 animate-spin text-emerald-600" /></div>
    if (!exam) return <div className="p-8">Exam not found</div>

    const isHifzExam = (exam.department || department).toLowerCase() === "hifz"
    const standards = [...new Set([...BASE_STANDARDS, ...subjects.map(s => s.standard).filter((s): s is string => !!s)])]
    const configuredStandards = standards.filter(value => subjects.some(subject => subject.standard === value)).length

    return (
        <div className="mx-auto w-full max-w-[1600px] space-y-4 pb-10">
            <header className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-emerald-700 via-teal-600 to-cyan-600 px-5 py-4 text-white shadow-sm sm:px-6">
                <div
                    className="pointer-events-none absolute inset-0 opacity-15"
                    style={{ backgroundImage: "linear-gradient(to right, rgba(255,255,255,.5) 1px, transparent 1px)", backgroundSize: "76px 100%" }}
                />
                <div className="absolute -right-8 top-1/2 h-28 w-28 -translate-y-1/2 rounded-full border-[10px] border-white/15" />
                <div className="relative flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                    <div className="min-w-0">
                        <button onClick={() => router.push(basePath)} className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-emerald-100 hover:text-white">
                            <ArrowLeft className="h-3.5 w-3.5" />
                            All exams
                        </button>
                        <div className="flex flex-wrap items-center gap-2">
                            <Badge className={exam.is_active ? "bg-lime-400 text-emerald-950 hover:bg-lime-400" : "bg-slate-500 text-white"}>
                                {exam.is_active ? "Active" : "Completed"}
                            </Badge>
                            <span className="flex items-center gap-1 text-xs font-medium text-emerald-100">
                                <CalendarDays className="h-3.5 w-3.5" />
                                Starts {format(new Date(exam.start_date), "dd MMM yyyy")}
                            </span>
                        </div>
                        <h1 className="mt-1.5 truncate text-xl font-bold sm:text-2xl">{exam.title}</h1>
                    </div>
                    <div className="flex flex-wrap gap-2">
                        <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setStatus(!exam.is_active)}
                            className="border-white/25 bg-white/10 text-white hover:bg-white/20 hover:text-white"
                        >
                            {exam.is_active ? "Complete exam" : "Reopen exam"}
                        </Button>
                        <AlertDialog>
                            <AlertDialogTrigger asChild>
                                <Button size="sm" variant="outline" className="border-red-100/30 bg-red-500/15 text-white hover:bg-red-500/30 hover:text-white">
                                    <Trash2 className="mr-1.5 h-4 w-4" />
                                    Delete
                                </Button>
                            </AlertDialogTrigger>
                            <AlertDialogContent>
                                <AlertDialogHeader>
                                    <AlertDialogTitle>Delete this exam permanently?</AlertDialogTitle>
                                    <AlertDialogDescription>All subjects and student results in this exam will be deleted. This cannot be undone.</AlertDialogDescription>
                                </AlertDialogHeader>
                                <div className="space-y-2">
                                    <Label>Type “{exam.title}” to confirm</Label>
                                    <Input value={confirmation} onChange={event => setConfirmation(event.target.value)} />
                                </div>
                                <AlertDialogFooter>
                                    <AlertDialogCancel>Cancel</AlertDialogCancel>
                                    <AlertDialogAction onClick={deleteExam} disabled={deleting || confirmation !== exam.title} className="bg-red-600 hover:bg-red-700">
                                        {deleting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                                        Delete permanently
                                    </AlertDialogAction>
                                </AlertDialogFooter>
                            </AlertDialogContent>
                        </AlertDialog>
                    </div>
                </div>
            </header>

            {isHifzExam && (
                <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-emerald-200 bg-emerald-50 p-5">
                    <div>
                        <h2 className="font-bold text-emerald-950">External examiner portal</h2>
                        <p className="mt-1 text-sm text-emerald-800">Assign centers, issue passcodes, configure questions and view submitted results.</p>
                        {exam.portal_slug && <p className="mt-2 text-xs text-emerald-700">/hifz/exam/{exam.portal_slug}</p>}
                    </div>
                    <Button asChild className="bg-emerald-800 hover:bg-emerald-900">
                        <Link href={`/admin/hifz/exams/${examId}/portal`}>Manage examiner portal</Link>
                    </Button>
                </section>
            )}

            {isHifzExam && <AdministrationPasscodeSettings examId={examId} />}
            <div className="grid grid-cols-3 gap-3">
                <Card className="border-slate-200/70 shadow-sm"><CardContent className="p-3.5 sm:p-4"><p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Standards</p><p className="mt-0.5 text-2xl font-extrabold text-blue-700">{standards.length}</p></CardContent></Card>
                <Card className="border-slate-200/70 shadow-sm"><CardContent className="p-3.5 sm:p-4"><p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Configured</p><p className="mt-0.5 text-2xl font-extrabold text-emerald-700">{configuredStandards}</p></CardContent></Card>
                <Card className="border-slate-200/70 shadow-sm"><CardContent className="p-3.5 sm:p-4"><p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Subjects</p><p className="mt-0.5 text-2xl font-extrabold text-violet-700">{subjects.length}</p></CardContent></Card>
            </div>

            <section>
                <div className="mb-3">
                    <h2 className="text-[17px] font-extrabold text-slate-800">Choose a standard</h2>
                    <p className="text-[13px] font-medium text-slate-500">Open a standard to configure subjects and enter marks.</p>
                </div>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                    {standards.map((value, index) => {
                        const configured = subjects.filter(subject => subject.standard === value)
                        const totalMarks = configured.reduce((sum, subject) => sum + Number(subject.max_marks), 0)
                        const accent = ACCENTS[index % ACCENTS.length]
                        return (
                            <Link
                                key={value}
                                href={`${basePath}/${examId}/standard/${encodeURIComponent(value)}`}
                                className={`group relative overflow-hidden rounded-xl border bg-white p-4 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md ${accent.hover}`}
                            >
                                <div className={`absolute inset-y-0 left-0 w-1 ${accent.bar}`} />
                                <div className="flex items-center gap-3">
                                    <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${accent.icon}`}>
                                        <GraduationCap className="h-5 w-5" />
                                    </div>
                                    <div className="min-w-0 flex-1">
                                        <div className="flex items-center gap-2">
                                            <h3 className="text-lg font-extrabold">{value} Standard</h3>
                                            {configured.length > 0 && <span className="h-2 w-2 rounded-full bg-emerald-500" />}
                                        </div>
                                        <p className="text-xs font-medium text-slate-500">
                                            {configured.length ? `${configured.length} subjects · ${totalMarks} total marks` : "Not configured"}
                                        </p>
                                    </div>
                                    <ChevronRight className="h-5 w-5 text-slate-400 transition group-hover:translate-x-1" />
                                </div>
                            </Link>
                        )
                    })}
                </div>
            </section>
        </div>
    )
}

export function DepartmentStandardExamView({ examId, standard, basePath }: { examId: string; standard: string; basePath: string }) {
    const router = useRouter()
    const [exam, setExam] = useState<Exam | null>(null)
    const [subjects, setSubjects] = useState<Subject[]>([])
    const [name, setName] = useState("")
    const [maximum, setMaximum] = useState("100")
    const [passMark, setPassMark] = useState("40")
    const [loading, setLoading] = useState(true)
    const [adding, setAdding] = useState(false)

    const load = useCallback(async () => {
        try {
            const response = await api.get(`/exams/${examId}`)
            setExam(response.data.exam)
            setSubjects((response.data.subjects || []).filter((subject: Subject) => subject.standard === standard))
        } catch (error: unknown) {
            alert(readApiError(error, "Failed to load standard"))
        } finally {
            setLoading(false)
        }
    }, [examId, standard])

    useEffect(() => { void load() }, [load])

    async function addSubject(event: FormEvent) {
        event.preventDefault()
        const maxNum = Number(maximum)
        const passNum = Number(passMark)
        if (!name.trim() || !Number.isInteger(maxNum) || maxNum <= 0 || !Number.isInteger(passNum) || passNum < 0 || passNum > maxNum) return
        setAdding(true)
        try {
            await api.post(`/exams/${examId}/subjects`, { name: name.trim(), standard, max_marks: maxNum, min_marks: passNum })
            setName("")
            await load()
        } catch (error: unknown) {
            alert(readApiError(error, "Failed to add subject"))
        } finally {
            setAdding(false)
        }
    }

    async function removeSubject(subject: Subject) {
        if (!confirm(`Delete ${subject.name}? Its saved marks will also be deleted.`)) return
        try {
            await api.delete(`/exams/subjects/${subject.id}`)
            await load()
        } catch (error: unknown) {
            alert(readApiError(error, "Failed to delete subject"))
        }
    }

    if (loading) return <div className="flex min-h-[50vh] items-center justify-center"><Loader2 className="h-7 w-7 animate-spin text-emerald-600" /></div>
    if (!exam) return <div className="p-8">Exam not found</div>
    const totalMaximum = subjects.reduce((sum, subject) => sum + Number(subject.max_marks), 0)

    return (
        <div className="mx-auto w-full max-w-[1600px] space-y-4 pb-10">
            <header className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-emerald-700 via-teal-600 to-cyan-600 px-5 py-4 text-white shadow-sm sm:px-6">
                <div
                    className="pointer-events-none absolute inset-0 opacity-15"
                    style={{ backgroundImage: "linear-gradient(to right, rgba(255,255,255,.5) 1px, transparent 1px)", backgroundSize: "76px 100%" }}
                />
                <div className="absolute -right-8 top-1/2 h-28 w-28 -translate-y-1/2 rounded-full border-[10px] border-white/15" />
                <div className="relative flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                        <button onClick={() => router.push(`${basePath}/${examId}`)} className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-emerald-100 hover:text-white">
                            <ArrowLeft className="h-3.5 w-3.5" />
                            All standards
                        </button>
                        <div className="flex items-center gap-2">
                            <h1 className="text-xl font-bold sm:text-2xl">{standard} Standard</h1>
                            <Badge className="bg-white/15 text-white hover:bg-white/15">{subjects.length} subjects</Badge>
                        </div>
                        <p className="truncate text-[13px] font-medium text-emerald-100">{exam.title}</p>
                    </div>
                    {subjects.length ? (
                        <Button asChild size="sm" className="bg-white text-emerald-700 shadow-sm hover:bg-emerald-50">
                            <Link href={`${basePath}/${examId}/marks?standard=${encodeURIComponent(standard)}`}>
                                <ClipboardList className="mr-1.5 h-4 w-4" />
                                Enter marks
                            </Link>
                        </Button>
                    ) : (
                        <Button size="sm" disabled className="bg-white/30 text-white">
                            <ClipboardList className="mr-1.5 h-4 w-4" />
                            Add subjects first
                        </Button>
                    )}
                </div>
            </header>

            <div className="grid grid-cols-2 gap-3">
                <Card className="border-slate-200/70 shadow-sm"><CardContent className="p-3.5 sm:p-4"><p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Subjects</p><p className="mt-0.5 text-2xl font-extrabold text-blue-700">{subjects.length}</p></CardContent></Card>
                <Card className="border-slate-200/70 shadow-sm"><CardContent className="p-3.5 sm:p-4"><p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Total marks</p><p className="mt-0.5 text-2xl font-extrabold text-violet-700">{totalMaximum}</p></CardContent></Card>
            </div>

            <Card className="overflow-hidden rounded-xl border-slate-200/70 shadow-sm">
                <CardHeader className="border-b bg-slate-50/80 px-5 py-3.5">
                    <div className="flex items-center gap-3">
                        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600"><BookOpen className="h-4 w-4" /></div>
                        <div><CardTitle className="text-[16px] font-extrabold">Subject setup</CardTitle><p className="text-xs font-medium text-muted-foreground">Configure subjects for {standard} Standard.</p></div>
                    </div>
                </CardHeader>
                <CardContent className="space-y-4 p-4 sm:p-5">
                    <form onSubmit={addSubject} className="grid gap-3 rounded-xl border border-emerald-100 bg-emerald-50/40 p-3 sm:grid-cols-[1fr_110px_110px_auto] sm:items-end">
                        <div><Label htmlFor="subject-name">Subject</Label><Input id="subject-name" value={name} onChange={event => setName(event.target.value)} placeholder="Subject name" /></div>
                        <div><Label htmlFor="maximum">Maximum</Label><Input id="maximum" type="number" min={1} step={1} value={maximum} onChange={event => setMaximum(event.target.value)} /></div>
                        <div><Label htmlFor="pass-mark">Pass mark</Label><Input id="pass-mark" type="number" min={0} max={Number(maximum) || undefined} step={1} value={passMark} onChange={event => setPassMark(event.target.value)} /></div>
                        <Button
                            type="submit"
                            disabled={adding || !name.trim() || !Number.isInteger(Number(maximum)) || Number(maximum) <= 0 || !Number.isInteger(Number(passMark)) || Number(passMark) < 0 || Number(passMark) > Number(maximum)}
                            className="bg-emerald-600 hover:bg-emerald-700"
                        >
                            {adding ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Plus className="mr-2 h-4 w-4" />}
                            Add
                        </Button>
                    </form>
                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                        {subjects.length === 0 ? (
                            <div className="col-span-full rounded-xl border border-dashed px-4 py-10 text-center">
                                <p className="font-medium">No subjects configured</p>
                                <p className="mt-1 text-sm text-muted-foreground">Add the first subject above.</p>
                            </div>
                        ) : subjects.map((subject, index) => (
                            <div key={subject.id} className="relative overflow-hidden rounded-xl border bg-white p-3.5 shadow-sm transition hover:border-emerald-200">
                                <div className="absolute inset-y-0 left-0 w-1 bg-emerald-500" />
                                <div className="flex items-start gap-2.5">
                                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-xs font-bold text-emerald-700">{index + 1}</div>
                                    <div className="min-w-0 flex-1">
                                        <p className="truncate text-sm font-bold">{subject.name}</p>
                                        <p className="mt-1 text-[11px] font-medium text-slate-500">Maximum {subject.max_marks} · {subjectPassLabel(subject, subjects)}</p>
                                    </div>
                                    <Button variant="ghost" size="icon" aria-label={`Delete ${subject.name}`} onClick={() => removeSubject(subject)} className="h-7 w-7 text-muted-foreground hover:bg-red-50 hover:text-red-600">
                                        <Trash2 className="h-3.5 w-3.5" />
                                    </Button>
                                </div>
                            </div>
                        ))}
                    </div>
                </CardContent>
            </Card>
        </div>
    )
}

export function DepartmentExamMarksView({ examId, department, requestedStandard, basePath }: {
    examId: string
    department: string
    requestedStandard?: string | null
    basePath: string
}) {
    const router = useRouter()
    const [exam, setExam] = useState<Exam | null>(null)
    const [subjects, setSubjects] = useState<Subject[]>([])
    const [results, setResults] = useState<Result[]>([])
    const [students, setStudents] = useState<Student[]>([])
    const [standard, setStandard] = useState("")
    const [student, setStudent] = useState<Student | null>(null)
    const [draft, setDraft] = useState<Draft>({})
    const [search, setSearch] = useState("")
    const [loading, setLoading] = useState(true)
    const [loadingStudents, setLoadingStudents] = useState(false)
    const [saving, setSaving] = useState(false)

    const standards = useMemo(() => [...new Set(subjects.map(item => item.standard).filter((s): s is string => !!s))].sort((a, b) => rankStandard(a) - rankStandard(b) || a.localeCompare(b)), [subjects])
    const selectedSubjects = useMemo(() => subjects.filter(item => item.standard === standard), [subjects, standard])
    const visibleStudents = useMemo(() => students.filter(item => `${item.name} ${item.adm_no}`.toLowerCase().includes(search.toLowerCase())), [students, search])
    const examLocked = exam?.is_active === false

    useEffect(() => {
        Promise.all([api.get(`/exams/${examId}`), api.get(`/exams/${examId}/marks`)]).then(([examResponse, marksResponse]) => {
            const loaded = examResponse.data.subjects || []
            setExam(examResponse.data.exam)
            setSubjects(loaded)
            setResults(marksResponse.data.marks || [])
            setStandard(
                requestedStandard && loaded.some((item: Subject) => item.standard === requestedStandard)
                    ? requestedStandard
                    : BASE_STANDARDS.find(value => loaded.some((item: Subject) => item.standard === value)) || loaded[0]?.standard || ""
            )
        }).catch(error => alert(error.response?.data?.error || "Failed to load exam")).finally(() => setLoading(false))
    }, [examId, requestedStandard])

    useEffect(() => {
        if (!standard) return setStudents([])
        setLoadingStudents(true)
        api.get("/exams/students", { params: { department, standard, exam_id: examId } })
            .then(response => setStudents(response.data.students || []))
            .catch(error => alert(error.response?.data?.error || "Failed to load students"))
            .finally(() => setLoadingStudents(false))
    }, [department, standard, examId])

    function editStudent(selected: Student) {
        const values: Draft = {}
        selectedSubjects.forEach(subject => {
            const result = results.find(item => item.student_id === selected.adm_no && item.subject_id === subject.id)
            values[subject.id] = { marks: result ? String(result.marks_obtained) : "", remarks: result?.remarks || "", absent: !!result?.is_absent }
        })
        setDraft(values)
        setStudent(selected)
    }

    async function save() {
        if (!student || examLocked) return
        for (const subject of selectedSubjects) {
            if (subject.question_count) continue
            const raw = draft[subject.id]?.marks.trim() || ""
            if (draft[subject.id]?.absent || !raw) continue
            const numeric = Number(raw)
            if (!Number.isFinite(numeric) || numeric < 0 || numeric > subject.max_marks) {
                return alert(`${subject.name}: marks must be a number between 0 and ${subject.max_marks}`)
            }
        }
        const updates = selectedSubjects
            .filter(subject => !subject.question_count)
            .flatMap((subject): Array<{ subject_id: string; student_id: string; clear?: boolean; marks_obtained?: number; is_absent?: boolean; remarks?: string | null }> => {
                const value = draft[subject.id] || { marks: "", remarks: "", absent: false }
                const raw = value.marks.trim()
                const hadResult = results.some(item => item.student_id === student.adm_no && item.subject_id === subject.id)
                if (value.absent) {
                    return [{ subject_id: subject.id, student_id: student.adm_no, marks_obtained: 0, is_absent: true, remarks: value.remarks || null }]
                }
                if (!raw) {
                    return hadResult ? [{ subject_id: subject.id, student_id: student.adm_no, clear: true }] : []
                }
                return [{ subject_id: subject.id, student_id: student.adm_no, marks_obtained: Number(raw), is_absent: false, remarks: value.remarks || null }]
            })
        if (!updates.length) return alert("Enter at least one mark")
        setSaving(true)
        try {
            await api.post(`/exams/${examId}/marks`, { updates })
            const response = await api.get(`/exams/${examId}/marks`)
            setResults(response.data.marks || [])
            setStudent(null)
        } catch (error: unknown) {
            alert(readApiError(error, "Failed to save marks"))
        } finally {
            setSaving(false)
        }
    }

    if (loading) return <div className="flex min-h-[50vh] items-center justify-center"><Loader2 className="h-7 w-7 animate-spin text-emerald-600" /></div>
    if (!exam) return <div className="p-8">Exam not found</div>

    return (
        <div className="mx-auto w-full max-w-[1600px] space-y-4 pb-10">
            <header className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-blue-700 via-blue-600 to-indigo-600 px-5 py-4 text-white shadow-sm sm:px-6">
                <div
                    className="pointer-events-none absolute inset-0 opacity-15"
                    style={{ backgroundImage: "linear-gradient(to right, rgba(255,255,255,.5) 1px, transparent 1px)", backgroundSize: "76px 100%" }}
                />
                <div className="absolute -right-8 top-1/2 h-28 w-28 -translate-y-1/2 rounded-full border-[10px] border-white/15" />
                <div className="relative flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex items-center gap-3">
                        <button
                            onClick={() => router.push(standard ? `${basePath}/${examId}/standard/${encodeURIComponent(standard)}` : `${basePath}/${examId}`)}
                            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/10 hover:bg-white/20"
                            aria-label="Back to standard setup"
                        >
                            <ArrowLeft className="h-4 w-4" />
                        </button>
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white/15"><GraduationCap className="h-5 w-5" /></div>
                        <div className="min-w-0">
                            <h1 className="text-xl font-bold sm:text-2xl">Enter marks</h1>
                            <p className="truncate text-[13px] font-medium text-blue-100">{exam.title}</p>
                        </div>
                    </div>
                    {standard && <div className="rounded-lg border border-white/20 bg-white/10 px-4 py-2 text-sm font-bold text-white">{standard} Standard</div>}
                </div>
            </header>

            {!standards.length ? (
                <Card>
                    <CardContent className="py-16 text-center">
                        <p className="font-semibold">Set up subjects first</p>
                        <p className="mt-1 text-sm text-muted-foreground">Marks entry becomes available after subjects are added.</p>
                        <Button className="mt-5" onClick={() => router.push(`${basePath}/${examId}`)}>Go to subject setup</Button>
                    </CardContent>
                </Card>
            ) : (
                <>
                    {examLocked && <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">This exam is marked completed. Reopen the exam before editing manual marks.</div>}
                    {standards.length > 1 && (
                        <div className="flex flex-wrap gap-2">
                            {standards.map(item => (
                                <button
                                    key={item}
                                    type="button"
                                    onClick={() => { setStandard(item); setStudent(null) }}
                                    className={`rounded-lg border px-3.5 py-2 text-xs font-bold transition ${item === standard ? "border-blue-600 bg-blue-600 text-white" : "bg-white text-slate-700 hover:bg-slate-50"}`}
                                >
                                    {item}
                                </button>
                            ))}
                        </div>
                    )}
                    <Card className="overflow-hidden rounded-xl border-slate-200/70 shadow-sm">
                        <div className="flex items-center gap-3 border-b bg-slate-50/80 px-4 py-3">
                            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-50 text-blue-600"><BookOpen className="h-4 w-4" /></div>
                            <div><p className="text-[15px] font-extrabold">Subjects</p><p className="text-xs text-muted-foreground">{selectedSubjects.length} configured for {standard}</p></div>
                        </div>
                        <CardContent className="grid gap-px bg-slate-100 p-0 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                            {selectedSubjects.map((subject, index) => {
                                const accents = ["bg-blue-50 text-blue-600", "bg-violet-50 text-violet-600", "bg-emerald-50 text-emerald-600", "bg-orange-50 text-orange-600"]
                                return (
                                    <div key={subject.id} className="flex items-center gap-3 bg-white p-3.5">
                                        <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-xs font-extrabold ${accents[index % accents.length]}`}>{index + 1}</div>
                                        <div className="min-w-0 flex-1">
                                            <p className="truncate text-sm font-bold text-slate-800">{subject.name}</p>
                                            <p className="mt-0.5 text-[11px] font-medium text-slate-500">Maximum {subject.max_marks} · {subjectPassLabel(subject, selectedSubjects)}</p>
                                        </div>
                                    </div>
                                )
                            })}
                        </CardContent>
                    </Card>
                    <Card className="overflow-hidden rounded-xl border-slate-200/70 shadow-sm">
                        <div className="border-b bg-slate-50/70 p-4">
                            <div className="relative">
                                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                                <Input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search by student name or admission number" className="bg-white pl-9" />
                            </div>
                        </div>
                        <CardContent className="p-0">
                            {loadingStudents ? (
                                <div className="py-16 text-center"><Loader2 className="mx-auto h-6 w-6 animate-spin" /></div>
                            ) : visibleStudents.length === 0 ? (
                                <div className="py-16 text-center text-sm text-muted-foreground">No students found in {standard}.</div>
                            ) : visibleStudents.map(item => {
                                const studentResults = results.filter(result => result.student_id === item.adm_no)
                                const entered = selectedSubjects.filter(subject => studentResults.some(result => result.subject_id === subject.id)).length
                                const absentCount = selectedSubjects.filter(subject => studentResults.some(result => result.subject_id === subject.id && result.is_absent)).length
                                const complete = entered === selectedSubjects.length && entered > 0
                                return (
                                    <button
                                        key={item.adm_no}
                                        onClick={() => editStudent(item)}
                                        className="group flex w-full items-center gap-3 border-b px-4 py-4 text-left last:border-b-0 hover:bg-blue-50/50 sm:px-5"
                                    >
                                        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-blue-100 to-indigo-100 text-sm font-bold text-indigo-700">
                                            {item.name.slice(0, 2).toUpperCase()}
                                        </div>
                                        <div className="min-w-0 flex-1">
                                            <p className="truncate font-semibold">{item.name}</p>
                                            <p className="text-sm text-muted-foreground">{item.adm_no}</p>
                                        </div>
                                        <div className="text-right">
                                            <p className={complete ? "text-sm font-bold text-emerald-600" : "text-sm font-bold text-slate-700"}>{entered}/{selectedSubjects.length}</p>
                                            <p className="text-xs text-muted-foreground">
                                                marks entered
                                                {absentCount > 0 ? <span className="ml-1 font-semibold text-rose-600">· {absentCount} absent</span> : null}
                                            </p>
                                        </div>
                                        <div className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 transition group-hover:bg-blue-100 group-hover:text-blue-700">
                                            <ChevronRight className="h-4 w-4" />
                                        </div>
                                    </button>
                                )
                            })}
                        </CardContent>
                    </Card>
                </>
            )}

            <Dialog open={!!student} onOpenChange={open => !open && setStudent(null)}>
                <DialogContent className="flex max-h-[90vh] max-w-xl flex-col overflow-hidden p-0">
                    <DialogHeader className="border-b p-5">
                        <DialogTitle>{student?.name}</DialogTitle>
                        <DialogDescription>{student?.adm_no} · {standard} Standard</DialogDescription>
                    </DialogHeader>
                    <div className="overflow-y-auto px-5">
                        {selectedSubjects.some(s => s.question_count) && (
                            <p className="my-4 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900">
                                Examiner totals appear here after submission.{" "}
                                {department.toLowerCase() === "hifz" && (
                                    <Link className="font-semibold underline" href={`/admin/${department}/exams/${examId}/portal`}>
                                        Manage question marks and reopen valuations
                                    </Link>
                                )}
                            </p>
                        )}
                        {selectedSubjects.map(subject => {
                            const value = draft[subject.id] || { marks: "", remarks: "", absent: false }
                            const marks = Number(value.marks)
                            const fieldLocked = !!subject.question_count || examLocked
                            return (
                                <div key={subject.id} className="border-b py-4">
                                    <div className="mb-3 flex items-center justify-between gap-2">
                                        <Label htmlFor={`mark-${subject.id}`} className="text-base font-semibold">{subject.name}</Label>
                                        <span className="text-xs text-muted-foreground">{subjectPassLabel(subject, selectedSubjects)} · Max {subject.max_marks}</span>
                                    </div>
                                    <div className="grid gap-3 sm:grid-cols-[120px_1fr]">
                                        <div>
                                            <Label htmlFor={`mark-${subject.id}`} className="text-xs text-muted-foreground">Mark</Label>
                                            <Input
                                                id={`mark-${subject.id}`}
                                                type="number"
                                                min={0}
                                                max={subject.max_marks}
                                                step="any"
                                                value={value.marks}
                                                disabled={fieldLocked || value.absent}
                                                onChange={event => setDraft(current => ({ ...current, [subject.id]: { ...value, marks: event.target.value } }))}
                                                className={!subject.result_group && !value.absent && value.marks && marks < subject.min_marks ? "border-red-300" : ""}
                                            />
                                            <label className="mt-2 flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300">
                                                <input
                                                    type="checkbox"
                                                    checked={value.absent}
                                                    disabled={fieldLocked}
                                                    onChange={event => setDraft(current => ({ ...current, [subject.id]: { ...value, absent: event.target.checked, marks: event.target.checked ? "0" : value.marks } }))}
                                                />
                                                Absent
                                            </label>
                                        </div>
                                        <div>
                                            <Label htmlFor={`remark-${subject.id}`} className="text-xs text-muted-foreground">Optional remark</Label>
                                            <Input
                                                id={`remark-${subject.id}`}
                                                value={value.remarks}
                                                disabled={fieldLocked}
                                                onChange={event => setDraft(current => ({ ...current, [subject.id]: { ...value, remarks: event.target.value } }))}
                                                placeholder="Add a remark"
                                            />
                                        </div>
                                    </div>
                                </div>
                            )
                        })}
                    </div>
                    <DialogFooter className="border-t p-4">
                        <Button variant="outline" onClick={() => setStudent(null)}>Cancel</Button>
                        <Button onClick={save} disabled={saving || examLocked || selectedSubjects.every(s => !!s.question_count)} className="bg-emerald-600 hover:bg-emerald-700">
                            {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Check className="mr-2 h-4 w-4" />}
                            Save marks
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    )
}
