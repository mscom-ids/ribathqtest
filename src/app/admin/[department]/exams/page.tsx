"use client"

import { use } from "react"
import { DepartmentExamsListView } from "@/components/exams/exam-views"

export default function ExamsPage({ params }: { params: Promise<{ department: string }> }) {
    const { department } = use(params)
    return <DepartmentExamsListView department={department} basePath={`/admin/${department}/exams`} />
}
