"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import { Eye, Loader2, Search, ShieldCheck, Users } from "lucide-react"
import { cachedGet } from "@/lib/api-cache"
import { resolveBackendUrl } from "@/lib/utils"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"

type BasicStudent = {
    adm_no: string
    name: string
    standard?: string | null
    school_standard?: string | null
    school_section?: string | null
    batch_year?: string | null
    photo_url?: string | null
    status?: string | null
    gender?: string | null
    school_mentor_id?: string | null
    admission_date?: string | null
    date_of_join?: string | null
}

type AcademicYear = { id: string; name: string; is_current?: boolean }
type SchoolMentor = { id: string; name: string; role: string }

const STANDARDS = ["5th", "6th", "7th", "8th", "9th", "10th", "Plus One", "Plus Two"] as const
const PAGE_SIZE = 20

function formatJoinedDate(value?: string | null) {
    if (!value) return "Not set"
    const parsed = new Date(value)
    if (Number.isNaN(parsed.getTime())) return String(value)
    return parsed.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })
}

export default function ControllerStudentsPage() {
    const [years, setYears] = useState<AcademicYear[]>([])
    const [selectedYearId, setSelectedYearId] = useState("")
    const [mentors, setMentors] = useState<SchoolMentor[]>([])
    const [students, setStudents] = useState<BasicStudent[]>([])
    const [total, setTotal] = useState(0)
    const [page, setPage] = useState(0)
    const [search, setSearch] = useState("")
    const [debouncedSearch, setDebouncedSearch] = useState("")
    const [standardFilter, setStandardFilter] = useState("all")
    const [loading, setLoading] = useState(true)
    const [selectedStudent, setSelectedStudent] = useState<BasicStudent | null>(null)

    useEffect(() => {
        const timer = window.setTimeout(() => {
            setDebouncedSearch(search.trim())
            setPage(0)
        }, 250)
        return () => window.clearTimeout(timer)
    }, [search])

    useEffect(() => {
        Promise.all([
            cachedGet("/classes/academic-years", undefined, 5 * 60_000),
            cachedGet("/attendance/school-mentors", undefined, 2 * 60_000),
        ])
            .then(([yearsRes, mentorsRes]) => {
                const list: AcademicYear[] = yearsRes.data?.data || []
                setYears(list)
                const current = list.find(y => y.is_current) || list[0]
                if (current) setSelectedYearId(current.id)
                setMentors(mentorsRes.data?.data || [])
            })
            .catch(err => console.error("Failed to load student filters", err))
    }, [])

    const mentorMap = useMemo(() => {
        const map = new Map<string, string>()
        mentors.forEach(m => map.set(m.id, m.name))
        return map
    }, [mentors])

    const loadStudents = useCallback(async () => {
        setLoading(true)
        try {
            const res = await cachedGet(
                "/students",
                {
                    light: "true",
                    status: "active",
                    class: standardFilter,
                    search: debouncedSearch,
                    sort: "name",
                    limit: PAGE_SIZE,
                    offset: page * PAGE_SIZE,
                    count: "true",
                    academic_year_id: selectedYearId || undefined,
                },
                30_000,
            )
            setStudents(res.data?.students || [])
            setTotal(Number(res.data?.pagination?.total || 0))
        } catch (err) {
            console.error("Failed to load students", err)
        } finally {
            setLoading(false)
        }
    }, [debouncedSearch, page, selectedYearId, standardFilter])

    useEffect(() => {
        void loadStudents()
    }, [loadStudents])

    const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))

    return (
        <div className="space-y-6">
            <header className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:flex-row sm:items-center sm:justify-between">
                <div>
                    <p className="text-xs font-bold uppercase tracking-wider text-emerald-600">Read-only basic records</p>
                    <h1 className="mt-0.5 text-2xl font-extrabold text-slate-900 dark:text-white">Students Directory</h1>
                    <p className="mt-1 text-sm text-slate-500">
                        Basic academic details only ({total} active students). Personal contact details are restricted.
                    </p>
                </div>
                {years.length > 0 && (
                    <select
                        aria-label="Academic year"
                        value={selectedYearId}
                        onChange={e => {
                            setSelectedYearId(e.target.value)
                            setPage(0)
                        }}
                        className="h-10 rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                        {years.map(y => (
                            <option key={y.id} value={y.id}>{y.name}</option>
                        ))}
                    </select>
                )}
            </header>

            <div className="flex items-center gap-2 rounded-xl border border-emerald-200/80 bg-emerald-50/70 px-4 py-2.5 text-xs font-medium text-emerald-900 dark:border-emerald-900/40 dark:bg-emerald-950/30 dark:text-emerald-200">
                <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600" />
                <span>
                    Privacy mode enforced: only admission number, name, school class/division, gender, batch, admission date, and status are accessible here.
                </span>
            </div>

            <Card className="border-slate-200/80 shadow-sm">
                <div className="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800">
                    <div className="relative flex-1 sm:max-w-sm">
                        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                        <Input
                            value={search}
                            onChange={e => setSearch(e.target.value)}
                            placeholder="Search student name or admission no..."
                            className="pl-9"
                        />
                    </div>
                    <Select
                        value={standardFilter}
                        onValueChange={val => {
                            setStandardFilter(val)
                            setPage(0)
                        }}
                    >
                        <SelectTrigger className="w-full sm:w-44">
                            <SelectValue placeholder="All classes" />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="all">All Classes</SelectItem>
                            {STANDARDS.map(std => (
                                <SelectItem key={std} value={std}>{std}</SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </div>

                <CardContent className="p-0">
                    {loading ? (
                        <div className="flex items-center justify-center gap-2 py-20 text-sm text-slate-500">
                            <Loader2 className="h-5 w-5 animate-spin text-emerald-600" />
                            Loading basic student list...
                        </div>
                    ) : students.length === 0 ? (
                        <div className="py-20 text-center text-sm text-slate-500">
                            <Users className="mx-auto mb-2 h-8 w-8 text-slate-300" />
                            No students matched your filter.
                        </div>
                    ) : (
                        <div className="overflow-x-auto">
                            <Table>
                                <TableHeader>
                                    <TableRow className="bg-slate-50/80 dark:bg-slate-900">
                                        <TableHead className="w-28 font-bold">Adm No</TableHead>
                                        <TableHead className="font-bold">Student</TableHead>
                                        <TableHead className="font-bold">Class</TableHead>
                                        <TableHead className="font-bold">School Mentor</TableHead>
                                        <TableHead className="font-bold">Gender</TableHead>
                                        <TableHead className="font-bold">Batch</TableHead>
                                        <TableHead className="font-bold">Status</TableHead>
                                        <TableHead className="text-right font-bold">Details</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {students.map(student => {
                                        const classLabel = student.school_standard || student.standard || "Not placed"
                                        const sectionLabel = student.school_section ? ` (${student.school_section})` : ""
                                        const mentorName = student.school_mentor_id ? mentorMap.get(student.school_mentor_id) || "Assigned" : "Unassigned"
                                        return (
                                            <TableRow key={student.adm_no} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                                                <TableCell className="font-mono text-xs font-bold text-emerald-700 dark:text-emerald-400">
                                                    {student.adm_no}
                                                </TableCell>
                                                <TableCell>
                                                    <div className="flex items-center gap-3">
                                                        <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-slate-100 text-xs font-bold text-slate-600">
                                                            {student.photo_url ? (
                                                                <img
                                                                    src={resolveBackendUrl(student.photo_url)}
                                                                    alt=""
                                                                    className="h-full w-full object-cover"
                                                                />
                                                            ) : (
                                                                student.name.slice(0, 2).toUpperCase()
                                                            )}
                                                        </div>
                                                        <span className="font-semibold text-slate-900 dark:text-white">{student.name}</span>
                                                    </div>
                                                </TableCell>
                                                <TableCell className="text-sm font-medium">
                                                    {classLabel}
                                                    {sectionLabel}
                                                </TableCell>
                                                <TableCell className="text-sm text-slate-600 dark:text-slate-300">{mentorName}</TableCell>
                                                <TableCell className="text-sm capitalize text-slate-600 dark:text-slate-300">
                                                    {student.gender || "—"}
                                                </TableCell>
                                                <TableCell className="text-sm text-slate-600 dark:text-slate-300">
                                                    {student.batch_year || "—"}
                                                </TableCell>
                                                <TableCell>
                                                    <Badge className="bg-emerald-100 text-emerald-700 hover:bg-emerald-100 capitalize">
                                                        {student.status || "active"}
                                                    </Badge>
                                                </TableCell>
                                                <TableCell className="text-right">
                                                    <Button
                                                        type="button"
                                                        variant="ghost"
                                                        size="sm"
                                                        onClick={() => setSelectedStudent(student)}
                                                    >
                                                        <Eye className="mr-1.5 h-3.5 w-3.5" />
                                                        View
                                                    </Button>
                                                </TableCell>
                                            </TableRow>
                                        )
                                    })}
                                </TableBody>
                            </Table>
                        </div>
                    )}

                    {total > PAGE_SIZE && (
                        <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3 text-xs text-slate-500 dark:border-slate-800">
                            <span>
                                Page {page + 1} of {totalPages} ({total} students)
                            </span>
                            <div className="flex gap-2">
                                <Button variant="outline" size="sm" disabled={page <= 0} onClick={() => setPage(p => Math.max(0, p - 1))}>
                                    Previous
                                </Button>
                                <Button variant="outline" size="sm" disabled={page + 1 >= totalPages} onClick={() => setPage(p => p + 1)}>
                                    Next
                                </Button>
                            </div>
                        </div>
                    )}
                </CardContent>
            </Card>

            <Dialog open={Boolean(selectedStudent)} onOpenChange={open => { if (!open) setSelectedStudent(null) }}>
                <DialogContent className="max-w-md">
                    <DialogHeader>
                        <DialogTitle>Basic Student Information</DialogTitle>
                    </DialogHeader>
                    {selectedStudent && (
                        <div className="space-y-4">
                            <div className="flex items-center gap-3.5 rounded-xl bg-slate-50 p-3.5 dark:bg-slate-900">
                                <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-full bg-emerald-100 text-base font-bold text-emerald-700">
                                    {selectedStudent.photo_url ? (
                                        <img src={resolveBackendUrl(selectedStudent.photo_url)} alt="" className="h-full w-full object-cover" />
                                    ) : (
                                        selectedStudent.name.slice(0, 2).toUpperCase()
                                    )}
                                </div>
                                <div>
                                    <h3 className="text-base font-extrabold text-slate-900 dark:text-white">{selectedStudent.name}</h3>
                                    <p className="font-mono text-xs font-semibold text-emerald-700">{selectedStudent.adm_no}</p>
                                </div>
                            </div>

                            <div className="grid grid-cols-2 gap-3 text-sm">
                                <div className="rounded-lg border p-2.5">
                                    <p className="text-[11px] font-bold uppercase text-slate-400">School Class</p>
                                    <p className="mt-0.5 font-semibold">
                                        {selectedStudent.school_standard || selectedStudent.standard || "Not placed"}
                                        {selectedStudent.school_section ? ` - ${selectedStudent.school_section}` : ""}
                                    </p>
                                </div>
                                <div className="rounded-lg border p-2.5">
                                    <p className="text-[11px] font-bold uppercase text-slate-400">Batch Year</p>
                                    <p className="mt-0.5 font-semibold">{selectedStudent.batch_year || "—"}</p>
                                </div>
                                <div className="rounded-lg border p-2.5">
                                    <p className="text-[11px] font-bold uppercase text-slate-400">Gender</p>
                                    <p className="mt-0.5 font-semibold capitalize">{selectedStudent.gender || "—"}</p>
                                </div>
                                <div className="rounded-lg border p-2.5">
                                    <p className="text-[11px] font-bold uppercase text-slate-400">Admitted Date</p>
                                    <p className="mt-0.5 font-semibold">{formatJoinedDate(selectedStudent.admission_date || selectedStudent.date_of_join)}</p>
                                </div>
                                <div className="col-span-2 rounded-lg border p-2.5">
                                    <p className="text-[11px] font-bold uppercase text-slate-400">School Mentor</p>
                                    <p className="mt-0.5 font-semibold">
                                        {selectedStudent.school_mentor_id ? mentorMap.get(selectedStudent.school_mentor_id) || "Assigned" : "Unassigned"}
                                    </p>
                                </div>
                            </div>

                            <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-500">
                                Contact details, parent information, date of birth, and address fields are excluded in the School Controller portal.
                            </p>
                        </div>
                    )}
                </DialogContent>
            </Dialog>
        </div>
    )
}
