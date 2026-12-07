"use client"

import { use } from "react"
import { DepartmentStandardExamView } from "@/components/exams/exam-views"

export default function StandardExamPage({ params }: { params: Promise<{ id: string; department: string; standard: string }> }) {
    const resolved = use(params)
    const standard = decodeURIComponent(resolved.standard)
    return (
        <DepartmentStandardExamView
            examId={resolved.id}
            standard={standard}
            basePath={`/admin/${resolved.department}/exams`}
        />
    )
}
