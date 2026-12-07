"use client"

import { use } from "react"
import { DepartmentExamDetailView } from "@/components/exams/exam-views"

export default function ExamPage({ params }: { params: Promise<{ id: string; department: string }> }) {
    const { id, department } = use(params)
    return <DepartmentExamDetailView examId={id} department={department} basePath={`/admin/${department}/exams`} />
}
