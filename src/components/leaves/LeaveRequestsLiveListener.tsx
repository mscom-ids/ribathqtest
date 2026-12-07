"use client"

import { useEffect, useState } from "react"
import { usePathname, useRouter } from "next/navigation"
import { toast } from "sonner"

export function LeaveRequestsLiveListener({
    portal = "staff",
}: {
    portal?: "admin" | "staff" | "leadership"
}) {
    const router = useRouter()
    const pathname = usePathname()
    const [pendingCount, setPendingCount] = useState<number | null>(null)

    useEffect(() => {
        if (typeof window === "undefined") return
        // Skip SSE when delegating as another mentor to avoid mismatched cookie scope
        if (portal === "staff" && sessionStorage.getItem("delegationToken")) return

        let closed = false
        let es: EventSource | null = null
        let retryTimer: ReturnType<typeof setTimeout> | null = null

        const targetHref =
            portal === "admin"
                ? "/admin/leaves"
                : portal === "leadership"
                    ? "/leadership/leaves"
                    : "/staff/leaves"

        const connect = () => {
            if (closed) return
            try {
                es = new EventSource("/api/leaves/requests/stream", {
                    withCredentials: true,
                })

                es.addEventListener("leave_request_created", (ev) => {
                    try {
                        const data = JSON.parse((ev as MessageEvent).data || "{}")
                        window.dispatchEvent(
                            new CustomEvent("rqp:leave-requests-changed", {
                                detail: data,
                            }),
                        )
                        toast.info(data.title || "New Out-Campus Leave Request", {
                            description:
                                data.body ||
                                `${data.student_name || data.student_id || "Student"} requested out-campus leave.`,
                            action: pathname !== targetHref
                                ? {
                                    label: "Review",
                                    onClick: () => router.push(targetHref),
                                }
                                : undefined,
                        })
                    } catch {
                        // Ignore malformed event
                    }
                })

                es.addEventListener("leave_request_updated", (ev) => {
                    try {
                        const data = JSON.parse((ev as MessageEvent).data || "{}")
                        window.dispatchEvent(
                            new CustomEvent("rqp:leave-requests-changed", {
                                detail: data,
                            }),
                        )
                    } catch {
                        // Ignore malformed event
                    }
                })

                es.onerror = () => {
                    es?.close()
                    es = null
                    if (!closed) {
                        retryTimer = setTimeout(connect, 10_000)
                    }
                }
            } catch {
                // Ignore if EventSource unsupported
            }
        }

        connect()

        return () => {
            closed = true
            if (retryTimer) clearTimeout(retryTimer)
            es?.close()
        }
    }, [pathname, portal, router])

    // Hidden state keeper so unused lint stays clean; callers listen to DOM event if needed
    void pendingCount
    void setPendingCount
    return null
}
