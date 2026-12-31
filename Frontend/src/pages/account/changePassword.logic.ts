export const PASSWORD_MIN_LENGTH = 8

export function changePasswordClientError(
  currentPassword: string,
  newPassword: string,
  confirmPassword: string
): string | null {
  if (currentPassword.length < 1) {
    return "Enter your current password."
  }
  if (newPassword.length < PASSWORD_MIN_LENGTH) {
    return "Password must be at least 8 characters."
  }
  if (newPassword !== confirmPassword) {
    return "New password and confirmation do not match."
  }
  if (newPassword === currentPassword) {
    return "Choose a password that is different from the current one."
  }
  return null
}

export function changePasswordErrorText(detail: string): string {
  if (detail === "invalid_credentials") {
    return "Current password is wrong."
  }
  if (detail === "rate_limited") {
    return "Too many attempts. Wait a few minutes and try again."
  }
  if (detail === "password_unchanged") {
    return "Choose a password that is different from the current one."
  }
  if (detail === "password_not_set") {
    return "This account signs in with Google and has no password to change."
  }
  return "Could not change the password."
}
