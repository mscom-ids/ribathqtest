"use client"

import { type FormEvent, useEffect, useState } from "react"
import { isAxiosError } from "axios"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import api from "@/lib/api"

type Student = { adm_no: string; name: string; standard?: string | null }
type Guardian = { id: string; name: string; username: string; activated: boolean; student_ids: string[] }
type Invitation = { token: string; username: string; expires_at: string }

function errorText(error: unknown) {
    return isAxiosError(error) ? error.response?.data?.error || "Guardian access is unavailable. Try again." : "Guardian access is unavailable. Try again."
}

export default function GuardianAccess({ parentHost }: { parentHost: string }) {
    const [guardians, setGuardians] = useState<Guardian[]>([])
    const [students, setStudents] = useState<Student[]>([])
    const [editing, setEditing] = useState<Guardian | null>(null)
    const [name, setName] = useState("")
    const [username, setUsername] = useState("")
    const [studentIds, setStudentIds] = useState<string[]>([])
    const [query, setQuery] = useState("")
    const [invitation, setInvitation] = useState<(Invitation & { url: string }) | null>(null)
    const [status, setStatus] = useState("")
    const [error, setError] = useState("")
    const [ready, setReady] = useState(false)
    const [busy, setBusy] = useState(false)

    async function load() {
        const { data } = await api.get<{ guardians: Guardian[]; students: Student[] }>("/guardian-access")
        setGuardians(data.guardians)
        setStudents(data.students)
        setReady(true)
        return data.guardians
    }

    useEffect(() => {
        load().catch(error => setError(errorText(error)))
    }, [])

    function edit(guardian: Guardian | null) {
        setEditing(guardian)
        setName(guardian?.name ?? "")
        setUsername(guardian?.username ?? "")
        setStudentIds(guardian?.student_ids ?? [])
        setQuery("")
        setInvitation(null)
        setStatus("")
        setError("")
    }

    function showInvitation(value: Invitation) {
        const url = new URL("/activate", window.location.origin)
        url.hostname = parentHost
        url.hash = new URLSearchParams({ invite: value.token }).toString()
        setInvitation({ ...value, url: url.toString() })
    }

    async function save(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        setBusy(true)
        setError("")
        setStatus("")
        try {
            const { data } = editing
                ? await api.put(`/guardian-access/${editing.id}/students`, { student_ids: studentIds })
                : await api.post("/guardian-access", { name, username, student_ids: studentIds })
            if (data.invitation) showInvitation(data.invitation)
            setStatus(editing ? "Child access saved." : "Guardian account created.")
            const updated = await load()
            setEditing(updated.find(guardian => guardian.id === data.id) ?? null)
        } catch (cause) {
            setError(errorText(cause))
        } finally {
            setBusy(false)
        }
    }

    async function reissue() {
        if (!editing) return
        setBusy(true)
        setError("")
        setStatus("")
        try {
            const { data } = await api.post(`/guardian-access/${editing.id}/invitation`)
            showInvitation(data.invitation)
            setStatus("New invitation created.")
        } catch (cause) {
            setError(errorText(cause))
        } finally {
            setBusy(false)
        }
    }

    const search = query.trim().toLowerCase()
    const matching = search ? students.filter(student => `${student.name} ${student.adm_no}`.toLowerCase().includes(search)) : []

    return (
        <div className="mx-auto max-w-5xl space-y-4">
            <Link href="/admin/students" className="text-sm text-blue-700 underline">Back to Students</Link>
            <h1 className="text-2xl font-bold">Guardian Access</h1>
            {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}
            {status && <p role="status" className="text-sm text-emerald-800">{status}</p>}
            {ready ? (
                <div className="grid gap-4 md:grid-cols-[16rem_minmax(0,1fr)]">
                    <Card className="self-start">
                        <CardHeader><CardTitle className="text-base">Guardians</CardTitle></CardHeader>
                        <CardContent className="space-y-2">
                            <Button type="button" variant={editing ? "outline" : "default"} disabled={busy} onClick={() => edit(null)} className="w-full">New guardian</Button>
                            <ul className="max-h-96 space-y-1 overflow-y-auto">
                                {guardians.map(guardian => (
                                    <li key={guardian.id}>
                                        <button type="button" aria-pressed={editing?.id === guardian.id} disabled={busy} onClick={() => edit(guardian)} className="w-full rounded-lg p-2 text-left text-sm hover:bg-slate-100 aria-pressed:bg-blue-50">
                                            <span className="block font-semibold wrap-anywhere">{guardian.name}</span>
                                            <span className="text-xs text-slate-600">{guardian.student_ids.length} linked · {guardian.activated ? "Active" : "Awaiting activation"}</span>
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        </CardContent>
                    </Card>

                    <Card>
                        <CardHeader><CardTitle className="text-base">{editing ? editing.name : "Invite a guardian"}</CardTitle></CardHeader>
                        <CardContent className="space-y-4">
                            <form onSubmit={save} className="space-y-4">
                                <fieldset disabled={busy} className="min-w-0 space-y-4">
                                    {editing ? <p className="text-sm text-slate-600">Username <strong>{editing.username}</strong></p> : (
                                        <div className="grid gap-3 sm:grid-cols-2">
                                            <div className="space-y-1.5"><Label htmlFor="guardian-name">Guardian name</Label><Input id="guardian-name" value={name} onChange={event => setName(event.target.value)} required maxLength={120} /></div>
                                            <div className="space-y-1.5"><Label htmlFor="guardian-user">Guardian username</Label><Input id="guardian-user" value={username} onChange={event => setUsername(event.target.value)} required minLength={3} maxLength={80} /></div>
                                        </div>
                                    )}
                                    <div className="space-y-2">
                                        <Label htmlFor="guardian-student-search">Link children</Label>
                                        <p className="text-sm text-slate-600">Confirm the guardian’s access to each child before saving.</p>
                                        {studentIds.length > 0 && (
                                            <ul className="space-y-1 rounded-lg border p-2">
                                                {studentIds.map(id => {
                                                    const student = students.find(row => row.adm_no === id)
                                                    return <li key={id} className="flex items-center justify-between gap-2 text-sm"><span>{student?.name ?? "Inactive student"} · {id}</span><Button type="button" variant="ghost" size="sm" aria-label={`Remove ${id}`} onClick={() => setStudentIds(ids => ids.filter(studentId => studentId !== id))}>Remove</Button></li>
                                                })}
                                            </ul>
                                        )}
                                        <Input id="guardian-student-search" placeholder="Search by name or admission number" value={query} onChange={event => setQuery(event.target.value)} />
                                        {search && (
                                            <ul className="max-h-48 divide-y overflow-y-auto rounded-lg border">
                                                {matching.length ? matching.map(student => (
                                                    <li key={student.adm_no} className="flex items-center justify-between gap-2 p-2 text-sm">
                                                        <span>{student.name} · {student.adm_no}{student.standard && ` · ${student.standard}`}</span>
                                                        <Button type="button" variant="outline" size="sm" disabled={studentIds.includes(student.adm_no)} aria-label={`Link ${student.name} (${student.adm_no})`} onClick={() => setStudentIds(ids => [...ids, student.adm_no])}>{studentIds.includes(student.adm_no) ? "Linked" : "Link"}</Button>
                                                    </li>
                                                )) : <li className="p-2 text-sm text-slate-600">No matching active students.</li>}
                                            </ul>
                                        )}
                                    </div>
                                    <div className="flex flex-wrap gap-2">
                                        <Button type="submit" disabled={!editing && studentIds.length === 0}>{editing ? "Save child access" : "Create invitation"}</Button>
                                        {editing && <Button type="button" variant="outline" onClick={reissue}>{editing.activated ? "Create password reset link" : "Issue new invitation"}</Button>}
                                    </div>
                                </fieldset>
                            </form>
                            {invitation && (
                                <div className="space-y-2 rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm">
                                    <p>Give the link and username <strong>{invitation.username}</strong> directly to the guardian. The link works once and expires {new Date(invitation.expires_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })} IST.</p>
                                    <Input aria-label="One-time guardian invitation link" readOnly value={invitation.url} onFocus={event => event.target.select()} />
                                    <Button type="button" size="sm" variant="outline" onClick={async () => {
                                        try { await navigator.clipboard.writeText(invitation.url); setStatus("Invitation link copied.") }
                                        catch { setStatus("Select the invitation link and copy it manually.") }
                                    }}>Copy link</Button>
                                </div>
                            )}
                        </CardContent>
                    </Card>
                </div>
            ) : !error ? <p role="status">Loading guardian accounts…</p> : <Button onClick={() => { setError(""); load().catch(error => setError(errorText(error))) }}>Try again</Button>}
        </div>
    )
}
