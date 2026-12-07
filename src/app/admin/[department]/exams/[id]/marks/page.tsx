"use client"

import { use } from "react"
import { DepartmentExamMarksView } from "@/components/exams/exam-views"

export default function MarksPage({
    params,
    searchParams,
}: {
    params: Promise<{ id: string; department: string }>
    searchParams: Promise<{ standard?: string }>
}) {
    const { id, department } = use(params)
    const query = use(searchParams)
    return (
        <DepartmentExamMarksView
            examId={id}
            department={department}
            requestedStandard={query.standard || null}
            basePath={`/admin/${department}/exams`}
        />
    )
}
