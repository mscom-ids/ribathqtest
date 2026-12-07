"use client"

import { use } from "react"
import { DepartmentExamDetailView } from "@/components/exams/exam-views"

export default function ControllerExamDetailPage({ params }: { params: Promise<{ id: string }> }) {
    const { id } = use(params)
    return <DepartmentExamDetailView examId={id} department="school" basePath="/controller/exams" />
}
