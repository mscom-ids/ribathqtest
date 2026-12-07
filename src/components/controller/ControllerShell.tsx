"use client"

import { createContext, useContext, useEffect, useState } from "react"
import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import {
    CalendarCheck,
    GraduationCap,
    Layers3,
    LayoutDashboard,
    Loader2,
    LogOut,
    Users,
} from "lucide-react"
import api from "@/lib/api"
import { cachedGet } from "@/lib/api-cache"
import { clearRoleCache, getRedirectPathForRole } from "@/lib/auth"
import { ModeToggle } from "@/components/mode-toggle"
import { resolveBackendUrl } from "@/lib/utils"

type ControllerIdentity = {
    id: string
    name: string
    role: string
    email?: string | null
    photo_url?: string | null
}

const ControllerContext = createContext<ControllerIdentity | null>(null)

export function useControllerIdentity() {
    const identity = useContext(ControllerContext)
    if (!identity) throw new Error("Controller features require ControllerShell")
    return identity
}

const NAVIGATION = [
    { href: "/controller", label: "Overview", icon: LayoutDashboard },
    { href: "/controller/attendance", label: "Attendance", icon: CalendarCheck },
    { href: "/controller/rosters", label: "Rosters", icon: Layers3 },
    { href: "/controller/exams", label: "Exams", icon: GraduationCap },
    { href: "/controller/students", label: "Students", icon: Users },
] as const

export function ControllerShell({ children }: { children: React.ReactNode }) {
    const [identity, setIdentity] = useState<ControllerIdentity | null>(null)
    const [error, setError] = useState("")
    const [attempt, setAttempt] = useState(0)
    const pathname = usePathname()
    const router = useRouter()

    useEffect(() => {
        let active = true
        setError("")
        cachedGet("/auth/me", undefined, 30_000)
            .then(response => {
                if (!active) return
                const user = response.data?.user as ControllerIdentity | undefined
                if (!user) {
                    router.replace("/login")
                    return
                }
                if (!["controller", "admin"].includes(String(user.role || "").toLowerCase())) {
                    router.replace(getRedirectPathForRole(user.role))
                    return
                }
                setIdentity(user)
            })
            .catch(() => {
                if (active) setError("Could not load School Controller session. Please retry.")
            })
        return () => {
            active = false
        }
    }, [router, attempt])

    async function signOut() {
        try {
            await api.post("/auth/logout")
        } catch {
            /* Session cleanup runs even if offline */
        } finally {
            clearRoleCache()
            router.replace("/login")
        }
    }

    const isActive = (href: string) =>
        pathname === href || (href !== "/controller" && pathname.startsWith(href + "/"))

    return (
        <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
            <header className="sticky top-0 z-40 border-b border-slate-200/80 bg-white/95 backdrop-blur dark:border-slate-800 dark:bg-slate-900/95">
                <div className="mx-auto flex max-w-[1600px] items-center justify-between gap-4 px-4 py-3 lg:px-6">
                    <Link href="/controller" className="flex min-w-0 items-center gap-2.5">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-slate-200 bg-white dark:border-slate-700">
                            <img src="/logo.png" alt="Ribathul Quran" className="h-8 w-8 object-contain" />
                        </span>
                        <span className="min-w-0">
                            <span className="block truncate text-[15px] font-bold tracking-tight text-slate-900 dark:text-white lg:text-base">
                                School Controller
                            </span>
                            <span className="mt-0.5 block text-[10px] font-semibold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                                School department workspace
                            </span>
                        </span>
                    </Link>

                    <nav aria-label="Controller navigation" className="hidden items-center gap-1.5 md:flex">
                        {NAVIGATION.map(item => {
                            const active = isActive(item.href)
                            const Icon = item.icon
                            return (
                                <Link
                                    key={item.href}
                                    href={item.href}
                                    aria-current={active ? "page" : undefined}
                                    className={`flex min-h-10 shrink-0 items-center gap-2 rounded-xl px-3.5 py-2 text-[13px] font-semibold transition ${
                                        active
                                            ? "bg-emerald-600 text-white shadow-sm"
                                            : "text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
                                    }`}
                                >
                                    <Icon className="h-4 w-4" />
                                    {item.label}
                                </Link>
                            )
                        })}
                    </nav>

                    <div className="flex items-center justify-end gap-1.5 sm:gap-2">
                        {identity && (
                            <div className="mr-1 hidden min-w-0 items-center gap-2.5 sm:flex sm:mr-2">
                                {identity.photo_url ? (
                                    <img
                                        src={resolveBackendUrl(identity.photo_url)}
                                        alt=""
                                        className="h-9 w-9 shrink-0 rounded-xl object-cover ring-1 ring-slate-200 dark:ring-slate-700"
                                    />
                                ) : (
                                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-xs font-bold text-emerald-700 dark:bg-emerald-950 dark:text-emerald-200">
                                        {identity.name.split(/\s+/).slice(0, 2).map(part => part[0]).join("").toUpperCase() || "SC"}
                                    </span>
                                )}
                                <span className="hidden min-w-0 xl:block">
                                    <span className="block max-w-40 truncate text-xs font-semibold">{identity.name}</span>
                                    <span className="mt-0.5 block text-[10px] font-medium text-slate-400">School Controller</span>
                                </span>
                            </div>
                        )}
                        <ModeToggle />
                        <button
                            type="button"
                            onClick={() => void signOut()}
                            aria-label="Sign out"
                            title="Sign out"
                            className="rounded-xl p-2 text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                        >
                            <LogOut className="h-5 w-5" />
                        </button>
                    </div>
                </div>
            </header>

            <main className="mx-auto w-full max-w-[1600px] px-4 py-6 pb-[calc(6.5rem+env(safe-area-inset-bottom))] lg:px-6 md:pb-10">
                {error ? (
                    <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">
                        {error}
                        <button
                            type="button"
                            className="ml-3 font-semibold underline"
                            onClick={() => setAttempt(value => value + 1)}
                        >
                            Retry
                        </button>
                    </div>
                ) : identity ? (
                    <ControllerContext.Provider value={identity}>
                        {children}
                    </ControllerContext.Provider>
                ) : (
                    <div className="flex min-h-[50vh] items-center justify-center gap-3 text-sm font-medium text-slate-500">
                        <Loader2 className="h-5 w-5 animate-spin text-emerald-600" />
                        Loading School Controller workspace...
                    </div>
                )}
            </main>

            <nav
                aria-label="Controller mobile navigation"
                className="fixed inset-x-0 bottom-0 z-50 grid grid-cols-5 border-t border-slate-200 bg-white px-1 py-1.5 pb-[calc(0.375rem+env(safe-area-inset-bottom))] dark:border-slate-800 dark:bg-slate-900 md:hidden"
            >
                {NAVIGATION.map(item => {
                    const active = isActive(item.href)
                    const Icon = item.icon
                    return (
                        <Link
                            key={item.href}
                            href={item.href}
                            aria-current={active ? "page" : undefined}
                            className={`flex flex-col items-center justify-center gap-1 rounded-xl py-1.5 text-[11px] font-semibold transition ${
                                active
                                    ? "text-emerald-600 dark:text-emerald-400"
                                    : "text-slate-500 hover:text-slate-900 dark:text-slate-400"
                            }`}
                        >
                            <Icon className="h-5 w-5" />
                            <span className="truncate">{item.label}</span>
                        </Link>
                    )
                })}
            </nav>
        </div>
    )
}
