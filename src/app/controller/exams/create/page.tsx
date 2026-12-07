"use client"

import { CreateDepartmentExamView } from "@/components/exams/exam-views"

export default function ControllerCreateExamPage() {
    return <CreateDepartmentExamView department="school" basePath="/controller/exams" />
}
