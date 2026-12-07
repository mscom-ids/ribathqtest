"use client"

import { use } from "react"
import { CreateDepartmentExamView } from "@/components/exams/exam-views"

export default function CreateExamPage({ params }: { params: Promise<{ department: string }> }) {
    const { department } = use(params)
    return <CreateDepartmentExamView department={department} basePath={`/admin/${department}/exams`} />
}
