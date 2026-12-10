"use client"

import { useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { ArrowUpRight, BookOpen, ChevronRight, Loader2, RefreshCw, Search, Users } from "lucide-react"

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { cachedGet, invalidateCache } from "@/lib/api-cache"
import { cn, resolveBackendUrl } from "@/lib/utils"

export type HifzProgressStage = "foundation" | "advanced" | "completed"

type StageStudent = {
    adm_no: string
    name: string
    standard?: string | null
    hifz_standard?: string | null
    photo_url?: string | null
    hifz_mentor_name?: string | null
    completed_juz: number
    stage: HifzProgressStage
}

const STAGE_META: Record<
    HifzProgressStage,
    {
        label: string
        rangeLabel: string
        dotClass: string
        pillClass: string
        tabActiveClass: string
    }
> = {
    foundation: {
        label: "Foundation Stage",
        rangeLabel: "0 - 14 Juz",
        dotClass: "bg-blue-500",
        pillClass: "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-900",
        tabActiveClass: "bg-blue-600 text-white border-blue-600",
    },
    advanced: {
        label: "Advanced Stage",
        rangeLabel: "15 - 29 Juz",
        dotClass: "bg-purple-600",
        pillClass: "bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/40 dark:text-purple-300 dark:border-purple-900",
        tabActiveClass: "bg-purple-600 text-white border-purple-600",
    },
    completed: {
        label: "Completed Hafiz",
        rangeLabel: "30 Juz Complete",
        dotClass: "bg-emerald-600",
        pillClass: "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-900",
        tabActiveClass: "bg-emerald-600 text-white border-emerald-600",
    },
}

export function HifzStageStudentsModal({
    stage,
    onStageChange,
    stageCounts,
}: {
    stage: HifzProgressStage | null
    onStageChange: (nextStage: HifzProgressStage | null) => void
    stageCounts: Record<HifzProgressStage, number>
}) {
    const [students, setStudents] = useState<StageStudent[] | null>(null)
    const [error, setError] = useState<string | null>(null)
    const [search, setSearch] = useState("")
    const [reloadNonce, setReloadNonce] = useState(0)

    const open = stage !== null
    const activeStage: HifzProgressStage = stage ?? "foundation"
    const meta = STAGE_META[activeStage]
    const loading = open && students === null && error === null

    useEffect(() => {
        if (!open) return
        let cancelled = false
        cachedGet<{ success: boolean; students?: StageStudent[] }>(
            "/dashboard/admin/hifz-stages",
            undefined,
            60_000,
        )
            .then((res) => {
                if (cancelled) return
                if (res.data?.success && Array.isArray(res.data.students)) {
                    setError(null)
                    setStudents(res.data.students)
                } else {
                    setError("Could not load students for this stage.")
                }
            })
            .catch(() => {
                if (!cancelled) setError("Could not load students for this stage.")
            })
        return () => { cancelled = true }
    }, [open, reloadNonce])

    const stageStudents = useMemo(() => {
        if (!students) return []
        return students.filter(student => student.stage === activeStage)
    }, [students, activeStage])

    const filteredStudents = useMemo(() => {
        const q = search.trim().toLowerCase()
        if (!q) return stageStudents
        return stageStudents.filter(s =>
            s.name.toLowerCase().includes(q)
            || s.adm_no.toLowerCase().includes(q)
            || (s.standard || "").toLowerCase().includes(q)
            || (s.hifz_mentor_name || "").toLowerCase().includes(q),
        )
    }, [stageStudents, search])

    const resolvedCounts: Record<HifzProgressStage, number> = useMemo(() => {
        if (!students) return stageCounts
        return {
            foundation: students.filter(s => s.stage === "foundation").length,
            advanced: students.filter(s => s.stage === "advanced").length,
            completed: students.filter(s => s.stage === "completed").length,
        }
    }, [students, stageCounts])

    const handleRetry = () => {
        invalidateCache("/dashboard/admin/hifz-stages")
        setError(null)
        setStudents(null)
        setReloadNonce(n => n + 1)
    }

    return (
        <Dialog
            open={open}
            onOpenChange={(nextOpen) => {
                if (!nextOpen) {
                    setSearch("")
                    onStageChange(null)
                }
            }}
        >
            <DialogContent className="flex max-h-[88vh] max-w-2xl flex-col gap-0 overflow-hidden p-0">
                <DialogHeader className="border-b border-slate-100 px-6 pb-4 pt-5 dark:border-slate-800">
                    <div className="flex items-center gap-2.5 pr-6">
                        <span className={cn("h-3 w-3 shrink-0 rounded-full", meta.dotClass)} />
                        <DialogTitle className="text-lg font-extrabold text-slate-900 dark:text-white">
                            {meta.label}
                        </DialogTitle>
                        <Badge variant="outline" className={cn("text-xs font-bold", meta.pillClass)}>
                            {meta.rangeLabel}
                        </Badge>
                    </div>
                    <DialogDescription className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                        {loading
                            ? "Loading students in this stage…"
                            : `${resolvedCounts[activeStage]} active Hifz student${resolvedCounts[activeStage] === 1 ? "" : "s"} in ${meta.label.toLowerCase()}`}
                    </DialogDescription>

                    {/* Stage Switcher Pills */}
                    <div className="mt-3 flex flex-wrap gap-1.5">
                        {(["foundation", "advanced", "completed"] as HifzProgressStage[]).map((key) => {
                            const item = STAGE_META[key]
                            const isActive = key === activeStage
                            return (
                                <button
                                    key={key}
                                    type="button"
                                    onClick={() => onStageChange(key)}
                                    className={cn(
                                        "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition-colors",
                                        isActive
                                            ? item.tabActiveClass
                                            : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-300 dark:hover:bg-slate-800",
                                    )}
                                >
                                    <span className={cn("h-2 w-2 rounded-full", isActive ? "bg-white" : item.dotClass)} />
                                    <span>{item.label}</span>
                                    <span className={cn("font-bold", isActive ? "text-white/90" : "text-slate-500 dark:text-slate-400")}>
                                        ({resolvedCounts[key]})
                                    </span>
                                </button>
                            )
                        })}
                    </div>

                    {/* Search */}
                    <div className="relative mt-3">
                        <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                        <Input
                            aria-label="Search students in stage"
                            placeholder="Search student name, admission no, class, or mentor…"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            className="h-9 pl-8 text-xs"
                        />
                    </div>
                </DialogHeader>

                <div className="min-h-0 flex-1 overflow-y-auto divide-y divide-slate-100 px-6 dark:divide-slate-800">
                    {loading ? (
                        <div className="flex flex-col items-center justify-center py-14 text-slate-500">
                            <Loader2 className="mb-3 h-6 w-6 animate-spin text-blue-600" />
                            <p className="text-xs font-medium">Loading stage students…</p>
                        </div>
                    ) : error ? (
                        <div className="flex flex-col items-center justify-center py-12 text-center">
                            <p className="text-sm font-medium text-rose-600 dark:text-rose-400">{error}</p>
                            <Button type="button" variant="outline" size="sm" onClick={handleRetry} className="mt-3 gap-1.5 text-xs">
                                <RefreshCw className="h-3.5 w-3.5" /> Retry
                            </Button>
                        </div>
                    ) : filteredStudents.length === 0 ? (
                        <div className="flex flex-col items-center justify-center py-14 text-center text-slate-500">
                            <Users className="mb-2 h-8 w-8 text-slate-300 dark:text-slate-600" />
                            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                                {search ? "No matching students in this stage" : "No students in this stage"}
                            </p>
                        </div>
                    ) : (
                        filteredStudents.map((student) => (
                            <Link
                                key={student.adm_no}
                                href={`/admin/students/${encodeURIComponent(student.adm_no)}`}
                                className="group flex items-center justify-between gap-3 py-3 transition-colors hover:bg-slate-50/70 -mx-3 px-3 rounded-xl dark:hover:bg-slate-800/40"
                            >
                                <div className="flex min-w-0 flex-1 items-center gap-3">
                                    <Avatar className="h-9 w-9 shrink-0">
                                        <AvatarImage src={resolveBackendUrl(student.photo_url)} alt={student.name} className="object-cover" />
                                        <AvatarFallback className="bg-blue-50 text-xs font-bold text-blue-700 dark:bg-blue-950 dark:text-blue-200">
                                            {student.name.charAt(0).toUpperCase()}
                                        </AvatarFallback>
                                    </Avatar>
                                    <div className="min-w-0">
                                        <p className="truncate text-sm font-semibold text-slate-900 group-hover:text-blue-600 dark:text-white dark:group-hover:text-blue-400">
                                            {student.name}
                                        </p>
                                        <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                                            {student.adm_no}
                                            {student.standard ? ` · ${student.standard}` : ""}
                                            {student.hifz_mentor_name ? ` · Mentor: ${student.hifz_mentor_name}` : ""}
                                        </p>
                                    </div>
                                </div>
                                <div className="flex shrink-0 items-center gap-2">
                                    <span className={cn("inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold", meta.pillClass)}>
                                        <BookOpen className="h-3 w-3" />
                                        {student.completed_juz} / 30 Juz
                                    </span>
                                    <ChevronRight className="h-4 w-4 text-slate-300 transition-transform group-hover:translate-x-0.5 group-hover:text-blue-600" />
                                </div>
                            </Link>
                        ))
                    )}
                </div>

                <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50/70 px-6 py-3 dark:border-slate-800 dark:bg-slate-900/60">
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        Showing {filteredStudents.length} of {stageStudents.length} students
                    </span>
                    <Link
                        href="/admin/hifz/tracking"
                        className="inline-flex items-center gap-1 text-xs font-bold text-blue-600 hover:underline dark:text-blue-400"
                    >
                        View Hifz Tracking <ArrowUpRight className="h-3.5 w-3.5" />
                    </Link>
                </div>
            </DialogContent>
        </Dialog>
    )
}
