import GuardianAccess from "./guardian-access"

export default function GuardianAccessPage() {
    const parentHost = process.env.PARENT_PORTAL_HOST || (process.env.NODE_ENV === "production" ? "parents.ribathulquran.in" : "parents.localhost")
    return <GuardianAccess parentHost={parentHost} />
}
