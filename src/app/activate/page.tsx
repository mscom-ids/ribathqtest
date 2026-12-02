"use client"

import { type FormEvent, useState } from "react"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

export default function GuardianActivationPage() {
    const [password, setPassword] = useState("")
    const [confirmation, setConfirmation] = useState("")
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState("")

    async function activate(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        if (password !== confirmation) {
            setError("The passwords do not match.")
            return
        }
        setBusy(true)
        setError("")
        try {
            const token = new URLSearchParams(window.location.hash.slice(1)).get("invite")
            if (!token) throw new Error("Open the invitation link issued by the school office.")
            const response = await fetch("/api/parent/guardian/activate", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ token, password }),
            })
            const result = await response.json()
            if (!response.ok || !result.success) throw new Error(result.error || "Could not set up your account.")
            window.history.replaceState(null, "", window.location.pathname)
            window.location.replace("/home")
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : "Could not set up your account.")
            setBusy(false)
        }
    }

    return (
        <main className="grid min-h-screen place-items-center bg-slate-50 p-4">
            <Card className="w-full max-w-md">
                <CardHeader>
                    <CardTitle>Guardian account</CardTitle>
                    <CardDescription>Set a password to sign in and view all children linked by the school office.</CardDescription>
                </CardHeader>
                <CardContent>
                    <form className="grid gap-4" onSubmit={activate}>
                        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
                        <div className="grid gap-2">
                            <Label htmlFor="guardian-password">New password</Label>
                            <Input id="guardian-password" type="password" autoComplete="new-password" minLength={12} required value={password} onChange={event => setPassword(event.target.value)} aria-describedby="guardian-password-hint" />
                            <p id="guardian-password-hint" className="text-xs text-slate-500">Use at least 12 characters.</p>
                        </div>
                        <div className="grid gap-2">
                            <Label htmlFor="guardian-password-confirm">Confirm password</Label>
                            <Input id="guardian-password-confirm" type="password" autoComplete="new-password" required value={confirmation} onChange={event => setConfirmation(event.target.value)} />
                        </div>
                        <Button type="submit" disabled={busy}>{busy ? "Saving…" : "Save password and sign in"}</Button>
                        <Link href="/login" className="text-center text-sm font-medium text-blue-700 underline">Back to sign in</Link>
                    </form>
                </CardContent>
            </Card>
        </main>
    )
}
