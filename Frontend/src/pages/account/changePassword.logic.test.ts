import { describe, expect, it } from "vitest"

import {
  changePasswordClientError,
  changePasswordErrorText,
} from "./changePassword.logic"

describe("changePasswordClientError", () => {
  it("requires the current password", () => {
    expect(
      changePasswordClientError("", "newpass12", "newpass12")
    ).toBe("Enter your current password.")
  })

  it("requires eight characters", () => {
    expect(
      changePasswordClientError("oldpass12", "short", "short")
    ).toBe("Password must be at least 8 characters.")
  })

  it("requires the confirmation to match", () => {
    expect(
      changePasswordClientError(
        "oldpass12",
        "newpass12",
        "newpass99"
      )
    ).toBe("New password and confirmation do not match.")
  })

  it("rejects an unchanged password", () => {
    expect(
      changePasswordClientError(
        "samepass1",
        "samepass1",
        "samepass1"
      )
    ).toBe(
      "Choose a password that is different from the current one."
    )
  })

  it("accepts a valid change", () => {
    expect(
      changePasswordClientError(
        "oldpass12",
        "newpass12",
        "newpass12"
      )
    ).toBeNull()
  })
})

describe("changePasswordErrorText", () => {
  it("maps known API details", () => {
    expect(
      changePasswordErrorText("invalid_credentials")
    ).toContain("wrong")
    expect(changePasswordErrorText("rate_limited")).toContain(
      "Too many"
    )
    expect(
      changePasswordErrorText("password_not_set")
    ).toContain("Google")
  })
})
