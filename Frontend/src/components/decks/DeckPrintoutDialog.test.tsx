import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"

import { DeckPrintoutDialog } from "@/components/decks/DeckPrintoutDialog"
import type { DeckPrintoutSlot } from "@/components/decks/deckPrintout.logic"
import { FREE_CARD_BACK_OPTION } from "@/lib/api/assets"

const slots: DeckPrintoutSlot[] = [
  {
    card_id: 1,
    card_name: "Pilot",
    card_art_path: null,
    section: "pilot",
  },
]

describe("DeckPrintoutDialog", () => {
  it("offers preview, backs, margin, and file name then submits them", async () => {
    const user = userEvent.setup()
    const onGenerate = vi.fn()

    render(
      <DeckPrintoutDialog
        open
        slots={slots}
        deckName="Core Set"
        cardBackOptions={[FREE_CARD_BACK_OPTION]}
        busy={false}
        onCancel={vi.fn()}
        onGenerate={onGenerate}
      />
    )

    expect(
      screen.getByRole("dialog", { name: "Print deck" })
    ).toBeInTheDocument()
    expect(
      screen.getByRole("checkbox", { name: /print card backs/i })
    ).toBeChecked()
    expect(
      screen.getByDisplayValue("Core_Set_printout.pdf")
    ).toBeInTheDocument()
    expect(screen.getByText("Pilot")).toBeInTheDocument()
    expect(
      screen.queryByRole("radio", { name: /free card back/i })
    ).not.toBeInTheDocument()

    await user.click(
      screen.getByRole("checkbox", { name: /print card backs/i })
    )
    await user.click(screen.getByRole("button", { name: "Create PDF" }))

    expect(onGenerate).toHaveBeenCalledWith({
      includeBacks: false,
      marginMm: 10,
      fileName: "Core_Set_printout.pdf",
      cardBackUrl: null,
    })
  })

  it("shows a progress bar while the PDF is building", () => {
    render(
      <DeckPrintoutDialog
        open
        slots={slots}
        deckName="Core Set"
        cardBackOptions={[FREE_CARD_BACK_OPTION]}
        busy
        progress={{ done: 3, total: 10, phase: "faces" }}
        onCancel={vi.fn()}
        onGenerate={vi.fn()}
      />
    )

    expect(
      screen.getByRole("progressbar", {
        name: /printout build progress/i,
      })
    ).toHaveAttribute("aria-valuenow", "3")
    expect(screen.getByText("3 / 10")).toBeInTheDocument()
    expect(
      screen.getAllByText("Adding cards…").length
    ).toBeGreaterThan(0)
  })

  it("labels the backs and saving phases", () => {
    const { rerender } = render(
      <DeckPrintoutDialog
        open
        slots={slots}
        deckName="Core Set"
        cardBackOptions={[FREE_CARD_BACK_OPTION]}
        busy
        progress={{ done: 8, total: 12, phase: "backs" }}
        onCancel={vi.fn()}
        onGenerate={vi.fn()}
      />
    )

    expect(
      screen.getAllByText("Adding card backs…").length
    ).toBeGreaterThan(0)

    rerender(
      <DeckPrintoutDialog
        open
        slots={slots}
        deckName="Core Set"
        cardBackOptions={[FREE_CARD_BACK_OPTION]}
        busy
        progress={{ done: 11, total: 12, phase: "saving" }}
        onCancel={vi.fn()}
        onGenerate={vi.fn()}
      />
    )

    expect(
      screen.getAllByText("Saving PDF…").length
    ).toBeGreaterThan(0)
  })

  it("lets staff pick between free and original backs", async () => {
    const user = userEvent.setup()
    const onGenerate = vi.fn()
    const options = [
      FREE_CARD_BACK_OPTION,
      {
        id: "standard",
        label: "Original card back",
        src: "/media/system/card_back.webp?sig=1",
      },
    ]

    render(
      <DeckPrintoutDialog
        open
        slots={slots}
        deckName="Admin Deck"
        cardBackOptions={options}
        busy={false}
        onCancel={vi.fn()}
        onGenerate={onGenerate}
      />
    )

    const original = screen.getByRole("radio", {
      name: /original card back/i,
    })
    await user.click(original)
    await user.click(screen.getByRole("button", { name: "Create PDF" }))

    expect(onGenerate).toHaveBeenCalledWith({
      includeBacks: true,
      marginMm: 10,
      fileName: "Admin_Deck_printout.pdf",
      cardBackUrl: options[1].src,
    })
  })
})
