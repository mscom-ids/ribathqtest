"use client"

import { isAxiosError } from "axios"
import { useForm } from "react-hook-form"
import * as z from "zod"
import { zodResolver } from "@hookform/resolvers/zod"
import { Loader2 } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog"
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import api from "@/lib/api"

const leaveRequestSchema = z.object({
    start_datetime: z.string().refine(value => Number.isFinite(Date.parse(value)), "Enter a start time"),
    end_datetime: z.string().refine(value => Number.isFinite(Date.parse(value)), "Enter the expected return time"),
    reason: z.string().trim().min(1, "Reason is required"),
}).refine(
    values => !values.start_datetime || !values.end_datetime || Date.parse(values.end_datetime) > Date.parse(values.start_datetime),
    { path: ["end_datetime"], message: "Expected return must be after the start time" },
)

type LeaveRequestValues = z.infer<typeof leaveRequestSchema>

interface LeaveRequestModalProps {
    open: boolean
    onOpenChange: (open: boolean) => void
    studentId: string
    studentName: string
}

export function LeaveRequestModal({ open, onOpenChange, studentId, studentName }: LeaveRequestModalProps) {
    const form = useForm<LeaveRequestValues>({
        resolver: zodResolver(leaveRequestSchema),
        defaultValues: { start_datetime: "", end_datetime: "", reason: "" },
    })
    const submitting = form.formState.isSubmitting

    async function onSubmit(values: LeaveRequestValues) {
        try {
            const { data } = await api.post("/parent/leaves", {
                student_id: studentId,
                leave_type: "out-campus",
                start_datetime: new Date(values.start_datetime).toISOString(),
                end_datetime: new Date(values.end_datetime).toISOString(),
                reason: values.reason,
            })
            if (!data.success) throw new Error(data.error || "Could not submit the request.")
            toast.success("Leave request submitted")
            form.reset()
            onOpenChange(false)
        } catch (error) {
            const message = isAxiosError(error) ? error.response?.data?.error : error instanceof Error ? error.message : undefined
            form.setError("root", { message: message || "Could not submit the request. Please try again." })
        }
    }

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto p-4 sm:max-w-lg sm:p-6">
                <DialogHeader className="min-w-0 pr-7 text-left">
                    <DialogTitle className="leading-snug wrap-anywhere">Request leave for {studentName}</DialogTitle>
                    <DialogDescription>Out-campus leave requests are reviewed by the administration.</DialogDescription>
                </DialogHeader>
                <Form {...form}>
                    <form onSubmit={form.handleSubmit(onSubmit)} className="min-w-0 space-y-4">
                        <div className="grid min-w-0 gap-3 sm:grid-cols-2">
                            {([
                                ["start_datetime", "Start time"],
                                ["end_datetime", "Expected return"],
                            ] as const).map(([name, label]) => (
                                <FormField key={name} control={form.control} name={name} render={({ field }) => (
                                    <FormItem className="min-w-0">
                                        <FormLabel>{label}</FormLabel>
                                        <FormControl>
                                            <Input type="datetime-local" className="block h-10 min-w-0 max-w-full bg-white text-base dark:bg-slate-950 sm:text-sm" {...field} />
                                        </FormControl>
                                        <FormMessage />
                                    </FormItem>
                                )} />
                            ))}
                        </div>
                        <FormField control={form.control} name="reason" render={({ field }) => (
                            <FormItem>
                                <FormLabel>Reason</FormLabel>
                                <FormControl>
                                    <Textarea placeholder="Enter the reason for leave" className="resize-y" {...field} />
                                </FormControl>
                                <FormMessage />
                            </FormItem>
                        )} />
                        {form.formState.errors.root?.message && (
                            <p role="alert" className="text-sm text-red-700">{form.formState.errors.root.message}</p>
                        )}
                        <DialogFooter>
                            <Button type="submit" disabled={submitting} className="w-full bg-emerald-600 text-white hover:bg-emerald-700 sm:w-auto">
                                {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                                Submit request
                            </Button>
                        </DialogFooter>
                    </form>
                </Form>
            </DialogContent>
        </Dialog>
    )
}
