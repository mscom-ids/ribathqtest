"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { ArrowLeft, CalendarCheck, Loader2 } from "lucide-react"
import { cachedGet } from "@/lib/api-cache"
import { AttendanceGroups } from "@/app/admin/academic/enrollments/attendance-groups"
import { AttendanceTimetable } from "@/app/admin/attendance-setup/attendance-timetable"
import { Button } from "@/components/ui/button"

type AcademicYear = { id: string; name: string; is_current?: boolean }
type Placement = { adm_no: string; name: string; standard: string; division?: string | null }

export default function ControllerRostersPage() {
    const [years, setYears] = useState<AcademicYear[]>([])
    const [yearsLoaded, setYearsLoaded] = useState(false)
    const [selectedYearId, setSelectedYearId] = useState("")
    const [loadedYearId, setLoadedYearId] = useState("")
    const [students, setStudents] = useState<Placement[]>([])
    const [refreshVersion, setRefreshVersion] = useState(0)

    useEffect(() => {
        cachedGet("/academic-placements/academic-years", undefined, 5 * 60_000)
            .then(res => {
                const list: AcademicYear[] = res.data?.data || []
                setYears(list)
                const current = list.find(y => y.is_current) || list[0]
                if (current) setSelectedYearId(current.id)
            })
            .catch(err => console.error("Failed to load academic years", err))
            .finally(() => setYearsLoaded(true))
    }, [])

    useEffect(() => {
        if (!selectedYearId) return
        let active = true
        cachedGet("/academic-placements", { academic_year_id: selectedYearId }, 60_000)
            .then(res => {
                if (active) setStudents(res.data?.data || [])
            })
            .catch(err => console.error("Failed to load placements", err))
            .finally(() => {
                if (active) setLoadedYearId(selectedYearId)
            })
        return () => {
            active = false
        }
    }, [selectedYearId])

    const loading = !yearsLoaded || (Boolean(selectedYearId) && loadedYearId !== selectedYearId)

    return (
        <div className="space-y-6">
            <header className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:flex-row sm:items-center sm:justify-between">
                <div>
                    <Link href="/controller/attendance" className="mb-1.5 inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 hover:underline">
                        <ArrowLeft className="h-3.5 w-3.5" />
                        Back to School Attendance
                    </Link>
                    <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">School Rosters & Timetable</h1>
                    <p className="mt-1 text-sm text-slate-500">
                        Manage School department division rosters and School weekly timetable slots.
                    </p>
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                    {years.length > 0 && (
                        <select
                            aria-label="Academic year"
                            value={selectedYearId}
                            onChange={e => setSelectedYearId(e.target.value)}
                            className="h-10 rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                        >
                            {years.map(y => (
                                <option key={y.id} value={y.id}>{y.name}</option>
                            ))}
                        </select>
                    )}
                    <Button asChild className="bg-emerald-600 hover:bg-emerald-700">
                        <Link href="/controller/attendance">
                            <CalendarCheck className="mr-2 h-4 w-4" />
                            Mark Roster Attendance
                        </Link>
                    </Button>
                </div>
            </header>

            {loading ? (
                <div className="flex min-h-[40vh] items-center justify-center gap-2 text-sm text-slate-500">
                    <Loader2 className="h-5 w-5 animate-spin text-emerald-600" />
                    Loading School rosters...
                </div>
            ) : !selectedYearId ? (
                <div className="rounded-xl border border-dashed bg-white p-10 text-center text-sm text-slate-500">
                    No active academic year found.
                </div>
            ) : (
                <div className="space-y-6">
                    <AttendanceGroups
                        academicYearId={selectedYearId}
                        students={students}
                        lockedDepartment="school"
                        onGroupsChanged={() => setRefreshVersion(v => v + 1)}
                    />
                    <AttendanceTimetable
                        academicYearId={selectedYearId}
                        refreshVersion={refreshVersion}
                        lockedDepartment="school"
                        timetableViewHref={null}
                    />
                </div>
            )}
        </div>
    )
}
