import { cookies } from "next/headers"
import ParentDashboard, { type StudentProfile } from "./parent-dashboard"
import { getBackendApiBase } from "@/lib/server/parent-api-proxy"

async function loadInitialPortrait(): Promise<StudentProfile[] | null> {
    try {
        const token = (await cookies()).get("auth_token")
        if (!token) return null
        const response = await fetch(`${getBackendApiBase()}/parent/children`, {
            headers: { cookie: `auth_token=${token.value}` },
            cache: "no-store",
            signal: AbortSignal.timeout(8_000),
        })
        if (!response.ok) return null
        const body = await response.json()
        return body.success && Array.isArray(body.students) ? body.students : null
    } catch {
        return null
    }
}

export default function ParentPage() {
    return <ParentDashboard initialPortrait={loadInitialPortrait()} />
}
