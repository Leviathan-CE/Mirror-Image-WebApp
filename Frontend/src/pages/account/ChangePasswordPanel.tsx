/**
 * Settings: change the current password, or explain Google-only accounts.
 */

import { useState, type FormEvent } from "react"

import { useAuth } from "@/app/providers/AuthProvider"
import { Button } from "@/components/ui/button"
import { EditBox } from "@/components/ui/EditBox"
import { changePasswordRequest } from "@/lib/api/auth"
import { ApiError } from "@/lib/api/client"
import {
  changePasswordClientError,
  changePasswordErrorText,
} from "@/pages/account/changePassword.logic"

const submitButtonClassName =
  "font-buahs93 h-9 rounded-none border border-cyan-500/50 " +
  "bg-cyan-950 px-5 text-sm text-cyan-50 hover:bg-cyan-900 " +
  "disabled:opacity-60"

export function ChangePasswordPanel() {
  const { user } = useAuth()
  const [currentPassword, setCurrentPassword] = useState("")
  const [newPassword, setNewPassword] = useState("")
  const [confirmPassword, setConfirmPassword] = useState("")
  const [busy, setBusy] = useState(false)
  const [tone, setTone] = useState<"idle" | "error" | "success">(
    "idle"
  )
  const [message, setMessage] = useState("")

  const googleOnly = user?.has_password === false

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const clientError = changePasswordClientError(
      currentPassword,
      newPassword,
      confirmPassword
    )
    if (clientError !== null) {
      setTone("error")
      setMessage(clientError)
      return
    }
    setBusy(true)
    setTone("idle")
    setMessage("")
    try {
      await changePasswordRequest(currentPassword, newPassword)
      setCurrentPassword("")
      setNewPassword("")
      setConfirmPassword("")
      setTone("success")
      setMessage("Password updated.")
    } catch (error: unknown) {
      const detail = error instanceof ApiError ? error.detail : ""
      setTone("error")
      setMessage(changePasswordErrorText(detail))
    } finally {
      setBusy(false)
    }
  }

  if (googleOnly) {
    return (
      <section className="mt-6 border border-cyan-500/25 bg-black/50 p-5">
        <h2 className="font-buahs93 text-sm tracking-wide text-cyan-100">
          PASSWORD
        </h2>
        <p className="mt-2 font-mono text-[11px] leading-relaxed text-cyan-100/70">
          This account signs in with Google and has no password to
          change.
        </p>
      </section>
    )
  }

  return (
    <section className="mt-6 border border-cyan-500/25 bg-black/50 p-5">
      <h2 className="font-buahs93 text-sm tracking-wide text-cyan-100">
        PASSWORD
      </h2>
      <p className="mt-1 font-mono text-[11px] leading-relaxed text-cyan-100/55">
        Enter your current password, then a new one. Other signed-in
        devices will need to log in again.
      </p>
      <form
        onSubmit={(event) => void onSubmit(event)}
        className="mt-4 flex max-w-md flex-col gap-3"
      >
        <label className="flex flex-col gap-1">
          <span className="font-mono text-[10px] uppercase text-white/45">
            Current password
          </span>
          <EditBox
            password
            value={currentPassword}
            onChange={(event) =>
              setCurrentPassword(event.target.value)
            }
            autoComplete="current-password"
            disabled={busy}
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="font-mono text-[10px] uppercase text-white/45">
            New password
          </span>
          <EditBox
            password
            value={newPassword}
            onChange={(event) => setNewPassword(event.target.value)}
            autoComplete="new-password"
            disabled={busy}
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="font-mono text-[10px] uppercase text-white/45">
            Confirm new password
          </span>
          <EditBox
            password
            value={confirmPassword}
            onChange={(event) =>
              setConfirmPassword(event.target.value)
            }
            autoComplete="new-password"
            disabled={busy}
          />
        </label>
        {message ? (
          <p
            className={
              tone === "success"
                ? "font-mono text-xs text-cyan-300"
                : "font-mono text-xs text-red-300"
            }
            role="status"
          >
            {message}
          </p>
        ) : null}
        <div>
          <Button
            type="submit"
            className={submitButtonClassName}
            disabled={busy}
          >
            {busy ? "SAVING…" : "CHANGE PASSWORD"}
          </Button>
        </div>
      </form>
    </section>
  )
}
