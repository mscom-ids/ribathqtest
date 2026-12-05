"use client"

import { useEffect, useRef, useState } from "react"
import { useForm, useFieldArray } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import * as z from "zod"
import { format, subDays } from "date-fns"
import { Check, ChevronsUpDown, Loader2, Save, ArrowLeft, PlusCircle, Trash2 } from "lucide-react"
import { useRouter, useSearchParams } from "next/navigation"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command"
import api from "@/lib/api"
import { cachedGet, invalidateCache } from "@/lib/api-cache"
import { invalidateHifzMonthCache } from "@/lib/hifz-month-cache"
import { getStaffPortalBase } from "@/lib/portal-paths"
import { cn } from "@/lib/utils"
import { SURAH_LIST } from "@/lib/data/surah-list"
type Surah = { id: number; name: string; totalVerses: number };
const typedSurahList = SURAH_LIST as Surah[];

function SurahPicker({
    value,
    onChange,
    disabled,
}: {
    value?: number
    onChange: (value: number) => void
    disabled?: boolean
}) {
    const [open, setOpen] = useState(false)
    const selected = typedSurahList.find(s => s.id === value)

    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
                <Button
                    type="button"
                    variant="outline"
                    role="combobox"
                    aria-expanded={open}
                    disabled={disabled}
                    className="h-9 w-full justify-between bg-white dark:bg-slate-900 px-3 text-sm font-normal"
                >
                    <span className="truncate">
                        {selected ? `${selected.id}. ${selected.name}` : "Select Surah"}
                    </span>
                    <span className="ml-2 flex shrink-0 items-center gap-2">
                        {selected?.totalVerses ? (
                            <span className="text-[10px] font-bold uppercase text-emerald-600/70">
                                {selected.totalVerses} Ayahs
                            </span>
                        ) : null}
                        <ChevronsUpDown className="h-3.5 w-3.5 opacity-50" />
                    </span>
                </Button>
            </PopoverTrigger>
            <PopoverContent className="w-[min(360px,calc(100vw-2rem))] p-0" align="start">
                <Command>
                    <CommandInput placeholder="Search Surah..." className="h-9" />
                    <CommandList className="max-h-[300px]">
                        <CommandEmpty>No Surah found.</CommandEmpty>
                        <CommandGroup>
                            {typedSurahList.map(surah => (
                                <CommandItem
                                    key={surah.id}
                                    value={`${surah.id} ${surah.name}`}
                                    onSelect={() => {
                                        onChange(surah.id)
                                        setOpen(false)
                                    }}
                                >
                                    <span className="flex-1 truncate">
                                        {surah.id}. {surah.name}
                                        <span className="ml-2 text-xs text-muted-foreground">({surah.totalVerses} ayahs)</span>
                                    </span>
                                    <Check className={cn("ml-2 h-4 w-4", value === surah.id ? "opacity-100" : "opacity-0")} />
                                </CommandItem>
                            ))}
                        </CommandGroup>
                    </CommandList>
                </Command>
            </PopoverContent>
        </Popover>
    )
}

function formatVersePreview(entry?: { surah_id?: number; start_v?: number; end_v?: number }) {
    const surah = typedSurahList.find(s => s.id === entry?.surah_id)
    if (!surah) return ""
    const start = entry?.start_v || "?"
    const end = entry?.end_v || "?"
    return `${surah.name} (${start} - ${end})`
}

// Helper: preprocess empty/falsy values to undefined so .optional() works with z.coerce
const optionalNum = z.preprocess(
    (val) => (val === "" || val === undefined || val === null ? undefined : val),
    z.coerce.number().optional()
)
const optionalNumMin1 = z.preprocess(
    (val) => (val === "" || val === undefined || val === null ? undefined : val),
    z.coerce.number().min(1).optional()
)
const juzPortionSchema = z.preprocess(
    (val) => (val === "" || val === undefined || val === null ? undefined : val),
    z.enum(["Full", "1st Half", "2nd Half", "Q1", "Q2", "Q3", "Q4"]).optional()
)

// Schema
const formSchema = z.object({
    date: z.string(), // YYYY-MM-DD

    mode: z.enum(["New Verses", "Recent Revision", "Juz Revision", "Juz Revision (New)", "Juz Revision (Old)"]),

    // New Verses - Array of entries
    new_verses: z.array(z.object({
        surah_id: optionalNumMin1,
        start_v: optionalNum,
        end_v: optionalNum,
    })),

    // Recent Revision (Pages)
    start_page: optionalNumMin1,
    end_page: optionalNumMin1,
    // Juz Revision - legacy single entry fields kept for compatibility
    juz_number: optionalNumMin1,
    juz_portion: juzPortionSchema,
    juz_entries: z.array(z.object({
        juz_number: optionalNumMin1,
        juz_portion: juzPortionSchema,
    })),
    // Common
}).superRefine((data, ctx) => {
    if (data.mode === "New Verses" || data.mode === "Recent Revision") {
        data.new_verses.forEach((entry, index) => {
            if (!entry.surah_id) {
                ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Surah is required", path: ["new_verses", index, "surah_id"] })
            } else {
                const surah = typedSurahList.find(s => s.id === entry.surah_id);
                if (surah && surah.totalVerses) {
                    if (entry.start_v && (entry.start_v < 1 || entry.start_v > surah.totalVerses)) {
                        ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Must be 1-${surah.totalVerses}`, path: ["new_verses", index, "start_v"] })
                    }
                    if (entry.end_v && (entry.end_v < 1 || entry.end_v > surah.totalVerses)) {
                        ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Must be 1-${surah.totalVerses}`, path: ["new_verses", index, "end_v"] })
                    }
                    if (entry.start_v && entry.end_v && entry.start_v > entry.end_v) {
                        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "End verse must be >= start verse", path: ["new_verses", index, "end_v"] })
                    }
                }
            }
            if (!entry.end_v) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Required", path: ["new_verses", index, "end_v"] })
        })

    } else if (data.mode?.startsWith("Juz Revision")) {
        data.juz_entries.forEach((entry, index) => {
            if (!entry.juz_number) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Juz is required", path: ["juz_entries", index, "juz_number"] })
            if (!entry.juz_portion) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Portion is required", path: ["juz_entries", index, "juz_portion"] })
        })
    }
})

type FormValues = z.infer<typeof formSchema>
type EntryFormMode = "daily" | "range"
type VerseRangeMode = "New Verses" | "Recent Revision"
type HifzLogRow = {
    id?: string
    mode?: string
    entry_date?: string
    surah_name?: string | null
    start_v?: number | null
    end_v?: number | null
    start_page?: number | null
    end_page?: number | null
    juz_number?: number | null
    juz_portion?: FormValues["juz_entries"][number]["juz_portion"] | null
}

type MentorAccessPolicy = {
    default_window_days: number
    default_start_date: string
    today: string
    unlock_start_date: string | null
    unlock_end_date: string | null
}

export default function DailyEntryForm({ studentId }: { studentId: string }) {
    const router = useRouter()
    const searchParams = useSearchParams()
    const returnTo = searchParams.get("returnTo")
    const [loading, setLoading] = useState(false)
    const [logId, setLogId] = useState<string | null>(null)
    const [student, setStudent] = useState<{ adm_no: string; name: string } | null>(null)
    const [assignedUsthadId, setAssignedUsthadId] = useState<string | null>(null)
    const [isOutside, setIsOutside] = useState(false)
    const [mounted, setMounted] = useState(false)
    const [isHafiz, setIsHafiz] = useState(false)
    const [hasCompletedFirstJuz, setHasCompletedFirstJuz] = useState(false)
    const [accessPolicy, setAccessPolicy] = useState<MentorAccessPolicy | null>(null)
    // Gate the form render until student + progress + log are all loaded.
    // Without this gate, the form renders with the default "New Verses" mode
    // first, then re-renders to "Juz Revision (New)" once the progress check
    // returns Ã¢â‚¬â€ that's the visible blink for huffaz students.
    const [initialLoading, setInitialLoading] = useState(true)

    // Ã¢â€â‚¬Ã¢â€â‚¬ Range Entry mode state Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬
    const [entryMode, setEntryMode] = useState<EntryFormMode>('daily')
    const [rangeMode, setRangeMode] = useState<VerseRangeMode>('New Verses')
    type RangeEntry = { fromSurah: number | undefined; fromAyah: number | undefined; toSurah: number | undefined; toAyah: number | undefined }
    const [ranges, setRanges] = useState<RangeEntry[]>([{ fromSurah: undefined, fromAyah: undefined, toSurah: undefined, toAyah: undefined }])
    const [rangeDate, setRangeDate] = useState(format(new Date(), 'yyyy-MM-dd'))
    const [rangeSaving, setRangeSaving] = useState(false)
    const [rangeError, setRangeError] = useState<string | null>(null)
    const [rangeSuccess, setRangeSuccess] = useState(false)
    const skipInitialReloadKeyRef = useRef<string | null>(null)

    const today = new Date()
    const fallbackMinDate = subDays(today, 6)

    const form = useForm<FormValues>({
        resolver: zodResolver(formSchema) as any,
        defaultValues: {
            date: searchParams.get("date") || format(today, "yyyy-MM-dd"),
            mode: "New Verses",
            new_verses: [{ surah_id: undefined, start_v: undefined, end_v: undefined }],
            juz_entries: [{ juz_number: undefined, juz_portion: undefined }],
        },
    })

    // Field array for multiple surahs
    const { fields: versesFields, append: appendVerse, remove: removeVerse } = useFieldArray({
        control: form.control,
        name: "new_verses"
    });
    const { fields: juzFields, append: appendJuz, remove: removeJuz } = useFieldArray({
        control: form.control,
        name: "juz_entries"
    });

    useEffect(() => {
        setMounted(true)
    }, [])

    useEffect(() => {
        let cancelled = false
        async function loadData() {
            const logIdParam = searchParams.get("log_id")
            const initialDate    = form.getValues("date")
            const initialMode    = form.getValues("mode")

            // Fire all three calls in parallel. Previously these were
            // sequential awaits, costing 3 RTTs every time the form opened.
            const [sRes, progRes, logRes, policyRes] = await Promise.all([
                cachedGet(`/students/${studentId}`, { light: 'true' }, 30_000).catch(() => null),
                cachedGet('/hifz/progress-summary', { student_id: studentId }, 5 * 60_000).catch(() => null),
                (logIdParam
                    ? api.get(`/hifz/logs/${logIdParam}`)
                    : api.get('/hifz/logs', {
                        params: { student_id: studentId, date: initialDate, mode: initialMode },
                    })
                ).catch(() => null),
                cachedGet('/access-control/mentor-policies', undefined, 60_000).catch(() => null),
            ])

            if (cancelled) return

            if (sRes?.data?.success) {
                setStudent(sRes.data.student)
                setAssignedUsthadId(sRes.data.student.hifz_mentor_id || sRes.data.student.assigned_usthad_id || null)
                setIsOutside(!!sRes.data.student.is_outside)
            }
            const policies = policyRes?.data?.policies || []
            setAccessPolicy(policies.find((p: any) => p.feature === "hifz_recording") || null)

            const totalJuzCompleted = progRes?.data?.progressMap?.[studentId] || 0
            const isStudentHafiz = totalJuzCompleted >= 30
            const studentHasFirstJuz = totalJuzCompleted >= 1
            setIsHafiz(isStudentHafiz)
            setHasCompletedFirstJuz(studentHasFirstJuz)

            // Resolve existing logs without splitting the same date/mode into hidden session buckets.
            const existingLogs = logIdParam && logRes?.data?.success
                ? [logRes.data.log]
                : (logRes?.data?.success ? (logRes.data.logs || []) : [])
            let existingLog: any = null
            if (existingLogs.length > 0) {
                existingLog = existingLogs[0]
            }

            // Pick the right starting mode BEFORE rendering Ã¢â‚¬â€ huffaz students
            // never see the "New Verses" UI flicker first.
            // Also swap away from Juz Revision when the student has not yet
            // completed their first Juz, since the backend rejects those writes.
            let resolvedMode = initialMode
            if (isStudentHafiz && initialMode === "New Verses") {
                resolvedMode = "Juz Revision (New)"
            } else if (!isStudentHafiz && !studentHasFirstJuz && initialMode === "Juz Revision") {
                resolvedMode = "New Verses"
            }

            if (resolvedMode === "New Verses" || resolvedMode === "Recent Revision") {
                setRangeMode(resolvedMode)
            }

            if (existingLog) {
                setLogId(existingLog.id)
                const verseLogs = (existingLogs as HifzLogRow[]).filter((log) => log.mode === "New Verses" || log.mode === "Recent Revision")
                const verseEntries = verseLogs.length > 0
                    ? verseLogs.map((log: any) => ({
                        surah_id: SURAH_LIST.find(s => s.name === log.surah_name)?.id,
                        start_v: log.start_v || undefined,
                        end_v: log.end_v || undefined,
                    }))
                    : [{
                        surah_id: SURAH_LIST.find(s => s.name === existingLog.surah_name)?.id,
                        start_v: existingLog.start_v || undefined,
                        end_v: existingLog.end_v || undefined,
                    }]
                const juzLogs = (existingLogs as HifzLogRow[]).filter((log) => log.mode?.startsWith("Juz Revision"))
                const juzEntries = juzLogs.length > 0
                    ? juzLogs.map((log: any) => ({
                        juz_number: log.juz_number || undefined,
                        juz_portion: log.juz_portion || undefined,
                    }))
                    : [{
                        juz_number: existingLog.juz_number || undefined,
                        juz_portion: existingLog.juz_portion || undefined,
                    }]

                const resetDate = existingLog.entry_date ? format(new Date(existingLog.entry_date), 'yyyy-MM-dd') : format(today, 'yyyy-MM-dd')
                skipInitialReloadKeyRef.current = `${resetDate}|${existingLog.mode}`
                form.reset({
                    date: resetDate,
                    mode: existingLog.mode as any,
                    new_verses: verseEntries,
                    start_page: existingLog.start_page,
                    end_page: existingLog.end_page,
                    juz_number: existingLog.juz_number,
                    juz_portion: existingLog.juz_portion as any,
                    juz_entries: juzEntries,
                })
            } else {
                setLogId(null)
                skipInitialReloadKeyRef.current = `${initialDate}|${resolvedMode}`
                form.reset({
                    date: initialDate,
                    mode: resolvedMode,
                    new_verses: [{ surah_id: undefined, start_v: undefined, end_v: undefined }],
                    juz_number: undefined,
                    juz_portion: undefined,
                    juz_entries: [{ juz_number: undefined, juz_portion: undefined }],
                })
            }

            setInitialLoading(false)
        }
        loadData()
        return () => { cancelled = true }
    }, [studentId, form, searchParams])

    // Re-fetch when date/mode change.
    const watchedDate = form.watch("date")
    const watchedMode = form.watch("mode")

    useEffect(() => {
        // Wait for the initial parallel-load to finish; otherwise the
        // form.reset() inside loadData would race with this effect and
        // cause an extra fetch + flicker right after open.
        if (!mounted || initialLoading) return
        const currentKey = `${watchedDate}|${watchedMode}`
        if (skipInitialReloadKeyRef.current === currentKey) {
            skipInitialReloadKeyRef.current = null
            return
        }
        skipInitialReloadKeyRef.current = null
        async function reloadLog() {
            const logIdParam = searchParams.get("log_id")
            if (logIdParam) return

            try {
                const res = await api.get('/hifz/logs', {
                    params: { student_id: studentId, date: watchedDate, mode: watchedMode }
                })
                const logs = res.data.success ? (res.data.logs || []) : []
                const data = logs.length > 0 ? logs[0] : null

                if (data) {
                    setLogId(data.id)
                    const verseLogs = (logs as HifzLogRow[]).filter((log) => log.mode === "New Verses" || log.mode === "Recent Revision")
                    const verseEntries = verseLogs.length > 0
                        ? verseLogs.map((log: any) => ({
                            surah_id: SURAH_LIST.find(s => s.name === log.surah_name)?.id,
                            start_v: log.start_v || undefined,
                            end_v: log.end_v || undefined,
                        }))
                        : [{
                            surah_id: SURAH_LIST.find(s => s.name === data.surah_name)?.id,
                            start_v: data.start_v || undefined,
                            end_v: data.end_v || undefined,
                        }]
                    const juzLogs = (logs as HifzLogRow[]).filter((log) => log.mode?.startsWith("Juz Revision"))
                    const juzEntries = juzLogs.length > 0
                        ? juzLogs.map((log: any) => ({
                            juz_number: log.juz_number || undefined,
                            juz_portion: log.juz_portion || undefined,
                        }))
                        : [{
                            juz_number: data.juz_number || undefined,
                            juz_portion: data.juz_portion || undefined,
                        }]
                    form.reset({
                        date: data.entry_date ? format(new Date(data.entry_date), 'yyyy-MM-dd') : watchedDate,
                        mode: data.mode as any,
                        new_verses: verseEntries,
                        start_page: data.start_page,
                        end_page: data.end_page,
                        juz_number: data.juz_number,
                        juz_portion: data.juz_portion as any,
                        juz_entries: juzEntries,
                    })
                } else {
                    setLogId(null)
                    form.reset({
                        date: watchedDate,
                        mode: watchedMode,
                        new_verses: [{ surah_id: undefined, start_v: undefined, end_v: undefined }],
                        juz_number: undefined,
                        juz_portion: undefined,
                        juz_entries: [{ juz_number: undefined, juz_portion: undefined }],
                    })
                }
            } catch (e) { console.error(e) }
        }
        reloadLog()
    }, [watchedDate, watchedMode])

    const onSubmit = async (values: FormValues) => {
        if (!isDateAllowedForRecording(values.date)) {
            alert(`Locked for dates older than ${lockWindowDays} days.${unlockLabel}`)
            return
        }
        setLoading(true)

        // Get my staff profile to know usthad_id
        let targetUsthadId = null
        try {
            const profileRes = await cachedGet('/staff/me', undefined, 60_000)
            if (profileRes.data.success) {
                const staff = profileRes.data.staff
                targetUsthadId = staff.id
                // Admins use the student's assigned usthad instead
                if (['admin', 'principal', 'vice_principal'].includes(staff.role || '') && assignedUsthadId) {
                    targetUsthadId = assignedUsthadId
                }
            }
        } catch (e) { console.error('Could not get staff profile:', e) }

        const commonData = {
            student_id: studentId,
            usthad_id: targetUsthadId,
            entry_date: values.date,
            mode: values.mode
        }

        try {
            if (values.mode === "New Verses" || values.mode === "Recent Revision") {
                const recordsToInsert = values.new_verses.map(v => ({
                    ...commonData,
                    surah_name: SURAH_LIST.find(s => s.id === v.surah_id)?.name || null,
                    start_v: v.start_v,
                    end_v: v.end_v,
                    start_page: null, end_page: null, juz_number: null, juz_portion: null
                }))

                if (logId) {
                    await api.put(`/hifz/logs/${logId}`, recordsToInsert[0])
                    if (recordsToInsert.length > 1) {
                        await api.post('/hifz/logs/bulk', { logs: recordsToInsert.slice(1) })
                    }
                } else {
                    if (recordsToInsert.length === 1) {
                        await api.post('/hifz/logs', recordsToInsert[0])
                    } else {
                        await api.post('/hifz/logs/bulk', { logs: recordsToInsert })
                    }
                }
            } else {
                const recordsToInsert = values.juz_entries.map(j => ({
                    ...commonData,
                    surah_name: null, start_v: null, end_v: null,
                    start_page: null,
                    end_page: null,
                    juz_number: j.juz_number,
                    juz_portion: j.juz_portion,
                }))
                if (logId) {
                    await api.put(`/hifz/logs/${logId}`, recordsToInsert[0])
                    if (recordsToInsert.length > 1) {
                        await api.post('/hifz/logs/bulk', { logs: recordsToInsert.slice(1) })
                    }
                } else {
                    if (recordsToInsert.length === 1) {
                        await api.post('/hifz/logs', recordsToInsert[0])
                    } else {
                        await api.post('/hifz/logs/bulk', { logs: recordsToInsert })
                    }
                }
            }

            invalidateHifzMonthCache(studentId)
            invalidateCache('/hifz/monthly-reports')
            if (returnTo) {
                router.push(returnTo)
            } else {
                alert("Saved successfully!")
                form.reset({
                    date: form.getValues("date"),
                    mode: form.getValues("mode"),
                    new_verses: [{ surah_id: "" as any, start_v: "" as any, end_v: "" as any }],
                    juz_number: undefined,
                    juz_portion: undefined,
                    juz_entries: [{ juz_number: undefined, juz_portion: undefined }],
                })
            }
        } catch (err: any) {
            alert(`Failed to save log: ${err?.response?.data?.error || err.message}`)
        }
        setLoading(false)
    }

    const handleDelete = async () => {
        if (!logId) return
        if (!confirm("Are you sure you want to delete this specific entry?")) return

        setLoading(true)
        try {
            await api.delete(`/hifz/logs/${logId}`)
            invalidateHifzMonthCache(studentId)
            invalidateCache('/hifz/monthly-reports')
            alert("Entry deleted.")
            if (returnTo) {
                router.push(returnTo)
            } else {
                setLogId(null)
                form.reset({
                    date: form.getValues("date"),
                    mode: form.getValues("mode"),
                    new_verses: [{ surah_id: "" as any, start_v: "" as any, end_v: "" as any }],
                    juz_number: undefined,
                    juz_portion: undefined,
                    juz_entries: [{ juz_number: undefined, juz_portion: undefined }],
                })
            }
        } catch (err: any) {
            alert("Error deleting: " + err?.response?.data?.error || err.message)
        }
        setLoading(false)
    }

    // Ã¢â€â‚¬Ã¢â€â‚¬ Range Entry helpers Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬
    function expandRangeToLogs(fromSurahId: number, fromAyah: number, toSurahId: number, toAyah: number) {
        const records: { surah_name: string; start_v: number; end_v: number }[] = []
        for (let sid = fromSurahId; sid <= toSurahId; sid++) {
            const surah = typedSurahList.find(s => s.id === sid)
            if (!surah) continue
            const startV = sid === fromSurahId ? fromAyah : 1
            const endV = sid === toSurahId ? toAyah : surah.totalVerses
            records.push({ surah_name: surah.name, start_v: startV, end_v: endV })
        }
        return records
    }

    function rangePreview(r: RangeEntry): string {
        if (!r.fromSurah || !r.toSurah) return 'Ã¢â‚¬â€'
        const from = typedSurahList.find(s => s.id === r.fromSurah)
        const to = typedSurahList.find(s => s.id === r.toSurah)
        const surahCount = (r.toSurah ?? 0) - (r.fromSurah ?? 0) + 1
        return `${from?.name ?? ''} ${r.fromAyah ?? '?'} Ã¢â€ â€™ ${to?.name ?? ''} ${r.toAyah ?? '?'} Ã‚Â· ${surahCount} surah(s)`
    }

    async function handleRangeSave() {
        setRangeError(null)
        setRangeSuccess(false)
        if (isRangeDateLocked) {
            setRangeError(`Locked for dates older than ${lockWindowDays} days.${unlockLabel}`)
            return
        }
        // Validate
        for (let i = 0; i < ranges.length; i++) {
            const r = ranges[i]
            if (!r.fromSurah || !r.fromAyah || !r.toSurah || !r.toAyah) {
                setRangeError(`Range ${i + 1}: all fields are required`)
                return
            }
            const toSurahData = typedSurahList.find(s => s.id === r.toSurah)
            if (r.fromSurah > r.toSurah) {
                setRangeError(`Range ${i + 1}: Start surah must be before end surah`)
                return
            }
            if (r.fromSurah === r.toSurah && (r.fromAyah ?? 0) > (r.toAyah ?? 0)) {
                setRangeError(`Range ${i + 1}: Start ayah must be Ã¢â€°Â¤ end ayah`)
                return
            }
            if (toSurahData && (r.toAyah ?? 0) > toSurahData.totalVerses) {
                setRangeError(`Range ${i + 1}: End ayah exceeds total verses of ${toSurahData.name} (${toSurahData.totalVerses})`)
                return
            }
        }
        setRangeSaving(true)
        try {
            let targetUsthadId = null
            const profileRes = await cachedGet('/staff/me', undefined, 60_000)
            if (profileRes.data.success) {
                const staff = profileRes.data.staff
                targetUsthadId = staff.id
                if (['admin', 'principal', 'vice_principal'].includes(staff.role || '') && assignedUsthadId) {
                    targetUsthadId = assignedUsthadId
                }
            }

            const allLogs: any[] = []
            for (const r of ranges) {
                const expanded = expandRangeToLogs(r.fromSurah!, r.fromAyah!, r.toSurah!, r.toAyah!)
                for (const rec of expanded) {
                    allLogs.push({
                        student_id: studentId,
                        usthad_id: targetUsthadId,
                        entry_date: rangeDate,
                        mode: rangeMode,
                        surah_name: rec.surah_name,
                        start_v: rec.start_v,
                        end_v: rec.end_v,
                        start_page: null, end_page: null, juz_number: null, juz_portion: null
                    })
                }
            }
            await api.post('/hifz/logs/bulk', { logs: allLogs })
            invalidateHifzMonthCache(studentId)
            invalidateCache('/hifz/monthly-reports')
            setRangeSuccess(true)
            setRanges([{ fromSurah: undefined, fromAyah: undefined, toSurah: undefined, toAyah: undefined }])
            setTimeout(() => setRangeSuccess(false), 3000)
        } catch (err: any) {
            setRangeError(err?.response?.data?.error || err.message || 'Save failed')
        }
        setRangeSaving(false)
    }

    const isDateAllowedForRecording = (dateStr: string) => {
        const todayKey = accessPolicy?.today || format(today, "yyyy-MM-dd")
        const defaultStart = accessPolicy?.default_start_date || format(fallbackMinDate, "yyyy-MM-dd")
        const inDefaultWindow = dateStr >= defaultStart && dateStr <= todayKey
        const inUnlockWindow =
            !!accessPolicy?.unlock_start_date &&
            !!accessPolicy?.unlock_end_date &&
            dateStr >= accessPolicy.unlock_start_date &&
            dateStr <= accessPolicy.unlock_end_date

        return dateStr <= todayKey && (inDefaultWindow || inUnlockWindow)
    }
    const isOldDate = !isDateAllowedForRecording(form.watch("date"))
    const isRangeDateLocked = !isDateAllowedForRecording(rangeDate)
    const canUseRangeEntry = watchedMode === "New Verses" || watchedMode === "Recent Revision"
    const lockWindowDays = accessPolicy?.default_window_days || 7
    const unlockLabel = accessPolicy?.unlock_start_date && accessPolicy?.unlock_end_date
        ? ` Admin unlock: ${accessPolicy.unlock_start_date} to ${accessPolicy.unlock_end_date}.`
        : ""

    if (!mounted || initialLoading) return <div className="p-4 max-w-lg mx-auto flex justify-center items-center h-40"><Loader2 className="animate-spin text-emerald-500" /></div>

    // Block recording for outside students
    if (isOutside) {
        return (
            <div className="p-4 max-w-lg mx-auto pb-20">
                <div className="flex items-center mb-4">
                    <Button variant="ghost" size="icon" onClick={() => router.push(getStaffPortalBase())} className="h-8 w-8">
                        <ArrowLeft className="w-4 h-4" />
                    </Button>
                    <h1 className="ml-2 text-lg font-bold text-slate-800 dark:text-slate-100">{student?.name || "Student"}</h1>
                </div>
                <div className="rounded-xl border border-orange-200 dark:border-orange-800/50 bg-orange-50 dark:bg-orange-950/20 p-6 text-center space-y-3">
                    <div className="text-4xl">Ã°Å¸Å¡Â«</div>
                    <h2 className="font-bold text-orange-700 dark:text-orange-400 text-base">Student is Currently Outside</h2>
                    <p className="text-sm text-orange-600 dark:text-orange-500">
                        Hifz records cannot be added for students who are outside the institution.
                        Please wait until the student returns.
                    </p>
                    <Button variant="outline" onClick={() => router.push(getStaffPortalBase())} className="mt-2 border-orange-300 text-orange-700 hover:bg-orange-100">
                        Go Back
                    </Button>
                </div>
            </div>
        )
    }

    return (
        <div className="p-4 max-w-lg mx-auto pb-20">
            <div className="flex items-center mb-4">
                <Button variant="ghost" size="icon" onClick={() => router.push(getStaffPortalBase())} className="h-8 w-8">
                    <ArrowLeft className="w-4 h-4" />
                </Button>
                <h1 className="ml-2 text-lg font-bold text-slate-800 dark:text-slate-100">{student?.name || "Loading..."}</h1>
            </div>

            {/* Ã¢â€â‚¬Ã¢â€â‚¬ Mode Toggle Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬ */}
            {/* Ã¢â€â‚¬Ã¢â€â‚¬ RANGE ENTRY MODE Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬ */}
            {entryMode === 'range' && (
                <div className="space-y-3">
                    {/* Date picker Ã¢â‚¬â€ free, no lock */}
                    <div className="bg-white dark:bg-slate-900 border border-emerald-900/10 rounded-xl p-3 shadow-sm">
                        <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400 mb-2">Entry Date (Historical)</p>
                        <input
                            type="date"
                            value={rangeDate}
                            onChange={e => setRangeDate(e.target.value)}
                            className="w-full h-9 rounded-md border border-input bg-white dark:bg-slate-900 px-2 text-sm"
                        />
                        {isRangeDateLocked && (
                            <p className="mt-2 text-[10px] font-bold text-red-500">
                                Locked for dates older than {lockWindowDays} days.{unlockLabel}
                            </p>
                        )}
                    </div>

                    {/* Range cards */}
                    <div className="bg-white dark:bg-slate-900 border border-emerald-900/10 rounded-xl shadow-sm overflow-hidden">
                        <div className="flex items-start justify-between gap-3 p-3 pb-1.5 bg-emerald-50/30 dark:bg-emerald-950/10 border-b border-emerald-900/5">
                            <div>
                                <p className="text-xs font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">Recitation Ranges</p>
                                <p className="text-[10px] text-slate-400 mt-0.5">Each range is saved as individual surah records</p>
                            </div>
                            <div className="flex shrink-0 rounded-lg bg-white/70 p-0.5 dark:bg-slate-900/70">
                                <button
                                    type="button"
                                    onClick={() => setRangeMode("New Verses")}
                                    className={`rounded-md px-2 py-1 text-[10px] font-bold transition-colors ${rangeMode === "New Verses" ? "bg-emerald-600 text-white" : "text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"}`}
                                >
                                    New Hifz
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setRangeMode("Recent Revision")}
                                    className={`rounded-md px-2 py-1 text-[10px] font-bold transition-colors ${rangeMode === "Recent Revision" ? "bg-orange-500 text-white" : "text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"}`}
                                >
                                    Recent Rev.
                                </button>
                            </div>
                        </div>                        <div className="p-3 space-y-3">
                            {ranges.map((r, idx) => (
                                <div key={idx} className="p-3 border-l-2 border-emerald-500 bg-emerald-950/10 rounded-r-lg space-y-2">
                                    <div className="flex justify-between items-center">
                                        <span className="text-xs uppercase tracking-wider text-emerald-500/80 font-semibold">Range {idx + 1}</span>
                                        {ranges.length > 1 && (
                                            <button type="button" onClick={() => setRanges(prev => prev.filter((_, i) => i !== idx))}
                                                className="text-[10px] font-bold text-red-500 hover:text-red-400 flex items-center gap-1">
                                                <Trash2 size={12} /> Remove
                                            </button>
                                        )}
                                    </div>
                                    {/* FROM */}
                                    <div>
                                        <p className="text-[10px] font-bold text-slate-400 uppercase mb-1">From</p>
                                        <div className="grid grid-cols-[1fr_80px] gap-2">
                                            <select
                                                value={r.fromSurah ?? ''}
                                                onChange={e => setRanges(prev => prev.map((x, i) => i === idx ? { ...x, fromSurah: e.target.value ? parseInt(e.target.value) : undefined, fromAyah: undefined } : x))}
                                                className="h-9 rounded-md border border-input bg-white dark:bg-slate-900 px-2 text-sm w-full"
                                            >
                                                <option value="">Select Surah</option>
                                                {typedSurahList.map(s => <option key={s.id} value={s.id}>{s.id}. {s.name}</option>)}
                                            </select>
                                            <input type="number" placeholder="Ayah"
                                                value={r.fromAyah ?? ''}
                                                min={1}
                                                max={r.fromSurah ? typedSurahList.find(s => s.id === r.fromSurah)?.totalVerses : undefined}
                                                onChange={e => setRanges(prev => prev.map((x, i) => i === idx ? { ...x, fromAyah: e.target.value ? parseInt(e.target.value) : undefined } : x))}
                                                className="h-9 rounded-md border border-input bg-white dark:bg-slate-900 px-2 text-sm w-full"
                                            />
                                        </div>
                                    </div>
                                    {/* TO */}
                                    <div>
                                        <p className="text-[10px] font-bold text-slate-400 uppercase mb-1">To</p>
                                        <div className="grid grid-cols-[1fr_80px] gap-2">
                                            <select
                                                value={r.toSurah ?? ''}
                                                onChange={e => setRanges(prev => prev.map((x, i) => i === idx ? { ...x, toSurah: e.target.value ? parseInt(e.target.value) : undefined, toAyah: undefined } : x))}
                                                className="h-9 rounded-md border border-input bg-white dark:bg-slate-900 px-2 text-sm w-full"
                                            >
                                                <option value="">Select Surah</option>
                                                {typedSurahList.map(s => <option key={s.id} value={s.id}>{s.id}. {s.name}</option>)}
                                            </select>
                                            <input type="number" placeholder="Ayah"
                                                value={r.toAyah ?? ''}
                                                min={1}
                                                max={r.toSurah ? typedSurahList.find(s => s.id === r.toSurah)?.totalVerses : undefined}
                                                onChange={e => setRanges(prev => prev.map((x, i) => i === idx ? { ...x, toAyah: e.target.value ? parseInt(e.target.value) : undefined } : x))}
                                                className="h-9 rounded-md border border-input bg-white dark:bg-slate-900 px-2 text-sm w-full"
                                            />
                                        </div>
                                    </div>
                                    {/* Preview */}
                                    {r.fromSurah && r.toSurah && (
                                        <p className="text-[10px] text-emerald-600 dark:text-emerald-400 font-medium pt-1 border-t border-emerald-900/10">
                                            Ã°Å¸â€œâ€“ {rangePreview(r)}
                                        </p>
                                    )}
                                </div>
                            ))}
                            <button type="button"
                                onClick={() => setRanges(prev => [...prev, { fromSurah: undefined, fromAyah: undefined, toSurah: undefined, toAyah: undefined }])}
                                className="w-full h-8 border border-dashed border-emerald-800/30 rounded-md text-[11px] font-bold text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 flex items-center justify-center gap-1"
                            >
                                <PlusCircle size={13} /> Add another Range
                            </button>
                        </div>
                    </div>

                    {/* Feedback */}
                    {rangeError && <p className="text-xs text-red-500 font-medium px-1">{rangeError}</p>}
                    {rangeSuccess && <p className="text-xs text-emerald-600 font-bold px-1">Ã¢Å“â€¦ Saved successfully!</p>}

                    <div className="flex gap-2">
                        <Button
                            type="button"
                            variant="outline"
                            onClick={() => setEntryMode("daily")}
                            className="h-10 px-4 text-xs font-bold"
                        >
                            Daily Entry
                        </Button>
                        <Button
                            type="button"
                            onClick={handleRangeSave}
                            disabled={rangeSaving || isRangeDateLocked}
                            className="flex-1 bg-emerald-600 hover:bg-emerald-500 text-white h-10 text-sm font-bold shadow-md"
                        >
                            {rangeSaving ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Saving...</> : <><Save className="mr-2 h-4 w-4" />Save {rangeMode === "New Verses" ? "New Hifz" : "Recent Revision"} Range</>}
                        </Button>
                    </div>
                </div>
            )}

            {/* Ã¢â€â‚¬Ã¢â€â‚¬ DAILY ENTRY MODE Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬ */}
            {entryMode === 'daily' && (
                <Form {...form}>
                <form onSubmit={form.handleSubmit(onSubmit, (errors) => {
                    console.log("Form validation errors:", errors)
                    const firstError = Object.values(errors)[0]
                    const msg = Array.isArray(firstError)
                        ? firstError[0]?.surah_id?.message || firstError[0]?.start_v?.message || firstError[0]?.end_v?.message || "Validation error"
                        : (firstError as any)?.message || "Please fill all required fields"
                    alert("Validation failed: " + msg)
                })} className="space-y-3">

                    <Card className="border-emerald-900/10 shadow-sm">
                        <CardHeader className="p-3 pb-1.5 border-b border-emerald-900/5">
                            <CardTitle className="text-xs font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">Entry Date</CardTitle>
                        </CardHeader>
                        <CardContent className="space-y-2.5 p-3 pt-2">
                            <FormField
                                control={form.control}
                                name="date"
                                render={({ field }) => (
                                    <FormItem className="space-y-1">
                                        <FormLabel className="text-[10px] font-bold text-muted-foreground uppercase">Date</FormLabel>
                                        <FormControl>
                                            <Input type="date" {...field} className="bg-white dark:bg-slate-900 border-input h-9 text-sm px-2 cursor-pointer" />
                                        </FormControl>
                                    </FormItem>
                                )}
                            />
                        </CardContent>
                    </Card>

                    <Card className="border border-emerald-900/10 shadow-sm overflow-hidden">
                        <CardHeader className="p-3 pb-1.5 bg-emerald-50/30 dark:bg-emerald-950/10 border-b border-emerald-900/5">
                            <div className="flex items-center justify-between gap-3">
                                <CardTitle className="text-xs font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">Hifz Progress Tracker</CardTitle>
                                <button
                                    type="button"
                                    onClick={() => {
                                        if (!canUseRangeEntry) return
                                        setRangeMode(watchedMode as VerseRangeMode)
                                        setRangeDate(form.getValues("date"))
                                        setRangeError(null)
                                        setEntryMode("range")
                                    }}
                                    disabled={!canUseRangeEntry || isOldDate}
                                    title={canUseRangeEntry ? "Record a Quran range" : "Range entry is available for New Hifz and Recent Revision"}
                                    className="rounded-md border border-emerald-600/30 px-2.5 py-1 text-[10px] font-bold text-emerald-700 transition-colors hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-45 dark:text-emerald-300 dark:hover:bg-emerald-950/30"
                                >
                                    Range Entry
                                </button>
                            </div>
                        </CardHeader>
                        <CardContent className="space-y-3 p-3 pt-2">
                            <FormField
                                control={form.control}
                                name="mode"
                                render={({ field }) => (
                                    <FormItem>
                                        <Select 
                                            onValueChange={(val) => {
                                                // 1. Force RHF absolute wipe instantly
                                                form.reset({
                                                    date: form.getValues("date"),
                                                    mode: val as any,
                                                    new_verses: [{ surah_id: undefined, start_v: undefined, end_v: undefined }],
                                                    juz_number: undefined,
                                                    juz_portion: undefined,
                                                    juz_entries: [{ juz_number: undefined, juz_portion: undefined }],
                                                });
                                                setLogId(null);
                                            }} 
                                            value={field.value} 
                                            disabled={isOldDate}
                                        >
                                            <FormControl>
                                                <SelectTrigger className="bg-emerald-50 dark:bg-emerald-900/20 border-emerald-600/30 text-emerald-700 dark:text-emerald-300 font-semibold h-10 w-[180px] rounded-full px-4">
                                                    <SelectValue />
                                                </SelectTrigger>
                                            </FormControl>
                                            <SelectContent>
                                                {isHafiz ? (
                                                    <>
                                                        <SelectItem value="Juz Revision (New)">Juz Revision (New)</SelectItem>
                                                        <SelectItem value="Juz Revision (Old)">Juz Revision (Old)</SelectItem>
                                                    </>
                                                ) : (
                                                    <>
                                                        <SelectItem value="New Verses">New Verses</SelectItem>
                                                        <SelectItem value="Recent Revision">Recent Revision</SelectItem>
                                                        {hasCompletedFirstJuz && (
                                                            <SelectItem value="Juz Revision">Juz Revision</SelectItem>
                                                        )}
                                                    </>
                                                )}
                                            </SelectContent>
                                        </Select>
                                    </FormItem>
                                )}
                            />

                            {/* New Verses Mode - Multiple Surahs */}
                            {(form.watch("mode") === "New Verses" || form.watch("mode") === "Recent Revision") && (
                                <div className="space-y-4" key={form.watch("mode")}>
                                    {versesFields.map((field, index) => (
                                        <div key={field.id} className="p-4 border-l-2 border-emerald-500 bg-emerald-950/10 rounded-r-lg relative group">
                                            <div className="flex justify-between items-center mb-3">
                                                <span className="text-xs uppercase tracking-wider text-emerald-500/80 font-semibold">Surah Entry {index + 1}</span>
                                                {versesFields.length > 1 && !isOldDate && (
                                                    <Button
                                                        type="button"
                                                        variant="ghost"
                                                        size="sm"
                                                        className="h-6 px-2 text-red-500 hover:text-red-400 hover:bg-red-500/10"
                                                        onClick={() => removeVerse(index)}
                                                    >
                                                        <Trash2 size={14} className="mr-1" /> Remove
                                                    </Button>
                                                )}
                                            </div>

                                             <FormField
                                                control={form.control}
                                                name={`new_verses.${index}.surah_id`}
                                                render={({ field }) => (
                                                     <FormItem className="mb-2">
                                                            <FormControl>
                                                                <SurahPicker
                                                                    value={field.value}
                                                                    onChange={field.onChange}
                                                                    disabled={isOldDate}
                                                                />
                                                            </FormControl>
                                                        <FormMessage className="text-[10px]" />
                                                    </FormItem>
                                                )}
                                            />

                                             <div className="grid grid-cols-2 gap-2">
                                                <FormField
                                                    control={form.control}
                                                    name={`new_verses.${index}.start_v`}
                                                    render={({ field }) => (
                                                        <FormItem className="flex flex-col gap-1">
                                                            <FormLabel className="text-[10px] font-bold text-muted-foreground uppercase">Start</FormLabel>
                                                            <FormControl>
                                                                <Input type="number" {...field} value={field.value ?? ""} disabled={isOldDate} className="h-8 text-sm px-2" />
                                                            </FormControl>
                                                            <FormMessage className="text-[10px]" />
                                                        </FormItem>
                                                    )}
                                                />
                                                <FormField
                                                    control={form.control}
                                                    name={`new_verses.${index}.end_v`}
                                                    render={({ field }) => (
                                                        <FormItem className="flex flex-col gap-1">
                                                            <FormLabel className="text-[10px] font-bold text-muted-foreground uppercase">End</FormLabel>
                                                            <FormControl>
                                                                <Input type="number" {...field} value={field.value ?? ""} disabled={isOldDate} className="h-8 text-sm px-2" />
                                                            </FormControl>
                                                            <FormMessage className="text-[10px]" />
                                                        </FormItem>
                                                    )}
                                                />
                                            </div>
                                            {formatVersePreview(form.watch(`new_verses.${index}`)) && (
                                                <div className="mt-3 rounded-md border border-emerald-500/20 bg-white/70 px-3 py-2 text-xs text-emerald-700 dark:bg-slate-900/70 dark:text-emerald-300">
                                                    <span className="font-bold uppercase text-[10px] tracking-wider text-emerald-500">Preview:</span>{" "}
                                                    {formatVersePreview(form.watch(`new_verses.${index}`))}
                                                </div>
                                            )}
                                        </div>
                                    ))}
                                    {!isOldDate && (
                                        <Button
                                            type="button"
                                            variant="ghost"
                                            onClick={() => appendVerse({ surah_id: undefined, start_v: undefined, end_v: undefined })}
                                            className="w-full h-8 border border-dashed border-emerald-800/30 text-[11px] font-bold text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/30"
                                        >
                                            <PlusCircle size={14} className="mr-2" /> Add another Surah
                                        </Button>
                                    )}
                                </div>
                            )}

                             {/* Juz Revision Mode */}
                            {form.watch("mode")?.startsWith("Juz Revision") && (
                                <div className="space-y-4" key="juz">
                                    {juzFields.map((field, index) => (
                                        <div key={field.id} className="p-4 border-l-2 border-purple-500 bg-purple-950/10 rounded-r-lg relative group">
                                            <div className="flex justify-between items-center mb-3">
                                                <span className="text-xs uppercase tracking-wider text-purple-500/80 font-semibold">Juz Entry {index + 1}</span>
                                                {juzFields.length > 1 && !isOldDate && (
                                                    <Button
                                                        type="button"
                                                        variant="ghost"
                                                        size="sm"
                                                        className="h-6 px-2 text-red-500 hover:text-red-400 hover:bg-red-500/10"
                                                        onClick={() => removeJuz(index)}
                                                    >
                                                        <Trash2 size={14} className="mr-1" /> Remove
                                                    </Button>
                                                )}
                                            </div>
                                            <div className="flex gap-3">
                                                <FormField
                                                    control={form.control}
                                                    name={`juz_entries.${index}.juz_number`}
                                                    render={({ field }) => (
                                                        <FormItem className="flex-1">
                                                            <FormLabel className="text-[10px] font-bold text-muted-foreground uppercase">Juz Number</FormLabel>
                                                            <Select onValueChange={(v) => field.onChange(parseInt(v))} value={field.value?.toString()} disabled={isOldDate}>
                                                                <FormControl>
                                                                    <SelectTrigger className="bg-white dark:bg-slate-900 border-input h-9 text-sm">
                                                                        <SelectValue placeholder="Select Juz" />
                                                                    </SelectTrigger>
                                                                </FormControl>
                                                                <SelectContent className="max-h-[200px]">
                                                                    {Array.from({ length: 30 }, (_, i) => i + 1).map((juz) => (
                                                                        <SelectItem key={juz} value={juz.toString()}>
                                                                            Juz {juz}
                                                                        </SelectItem>
                                                                    ))}
                                                                </SelectContent>
                                                            </Select>
                                                            <FormMessage className="text-[10px]" />
                                                        </FormItem>
                                                    )}
                                                />
                                                <FormField
                                                    control={form.control}
                                                    name={`juz_entries.${index}.juz_portion`}
                                                    render={({ field }) => (
                                                        <FormItem className="flex-1">
                                                            <FormLabel className="text-[10px] font-bold text-muted-foreground uppercase">Portion</FormLabel>
                                                            <Select onValueChange={field.onChange} value={field.value} disabled={isOldDate}>
                                                                <FormControl>
                                                                    <SelectTrigger className="bg-white dark:bg-slate-900 border-input h-9 text-sm">
                                                                        <SelectValue placeholder="Portion" />
                                                                    </SelectTrigger>
                                                                </FormControl>
                                                                <SelectContent>
                                                                    <SelectItem value="Full">Full Juz</SelectItem>
                                                                    <SelectItem value="1st Half">1st Half</SelectItem>
                                                                    <SelectItem value="2nd Half">2nd Half</SelectItem>
                                                                    <SelectItem value="Q1">Quarter 1</SelectItem>
                                                                    <SelectItem value="Q2">Quarter 2</SelectItem>
                                                                    <SelectItem value="Q3">Quarter 3</SelectItem>
                                                                    <SelectItem value="Q4">Quarter 4</SelectItem>
                                                                </SelectContent>
                                                            </Select>
                                                            <FormMessage className="text-[10px]" />
                                                        </FormItem>
                                                    )}
                                                />
                                            </div>
                                        </div>
                                    ))}
                                    {!isOldDate && (
                                        <Button
                                            type="button"
                                            variant="ghost"
                                            onClick={() => appendJuz({ juz_number: undefined, juz_portion: undefined })}
                                            className="w-full h-8 border border-dashed border-purple-800/30 text-[11px] font-bold text-purple-600 hover:bg-purple-50 dark:hover:bg-purple-950/30"
                                        >
                                            <PlusCircle size={14} className="mr-2" /> Add another Juz
                                        </Button>
                                    )}
                                </div>
                            )}

                        </CardContent>
                    </Card>

                     <div className="flex flex-col gap-3">
                        {isOldDate && (
                            <p className="text-red-400 text-[11px] text-center font-bold bg-red-400/5 py-1.5 rounded-md border border-red-400/20">
                                Locked for dates older than {lockWindowDays} days.{unlockLabel}
                            </p>
                        )}
                        <div className="flex gap-3">
                            {logId && (
                                <Button type="button" variant="destructive" className="h-10 px-4 text-xs font-bold" onClick={handleDelete} disabled={loading || isOldDate}>
                                    Delete
                                </Button>
                            )}
                            <Button type="submit" className="flex-1 bg-emerald-600 hover:bg-emerald-500 dark:bg-emerald-600 dark:hover:bg-emerald-700 text-white h-10 text-sm font-bold shadow-md" disabled={loading || isOldDate}>
                                {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
                                {logId ? "Update" : "Save Progress"}
                            </Button>
                        </div>
                    </div>
                </form>
                </Form>
            )}

        </div>
    )
}
