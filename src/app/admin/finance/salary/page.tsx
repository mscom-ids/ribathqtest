import { redirect } from "next/navigation"

export default function SalaryTabRedirect() {
    redirect("/admin/finance/dashboard")
}
