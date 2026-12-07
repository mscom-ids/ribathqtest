"use client"

import { use } from "react"
import { DepartmentExamMarksView } from "@/components/exams/exam-views"

export default function ControllerExamMarksPage({
    params,
    searchParams,
}: {
    params: Promise<{ id: string }>
    searchParams: Promise<{ standard?: string }>
}) {
    const { id } = use(params)
    const query = use(searchParams)
    return (
        <DepartmentExamMarksView
            examId={id}
            department="school"
            requestedStandard={query.standard || null}
            basePath="/controller/exams"
        />
    )
}
