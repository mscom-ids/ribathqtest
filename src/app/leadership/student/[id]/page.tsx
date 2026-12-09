"use client"

import { useParams } from "next/navigation"
import { LeadershipStudentDetail } from "@/components/leadership/LeadershipStudentDetail"

export default function LeadershipStudentPage() {
    const params = useParams()
    const studentId = decodeURIComponent(String(params.id || ""))
    return <LeadershipStudentDetail studentId={studentId} />
}
