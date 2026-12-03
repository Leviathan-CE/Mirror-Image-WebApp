import { act, renderHook, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { useDeckDetail } from "@/hooks/useDeckDetail"
import {
  fetchDeckCards,
  fetchDeckDetail,
  type DeckCardEntry,
  type DeckDetail,
} from "@/lib/api/decks"

vi.mock("@/lib/api/decks", () => ({
  fetchDeckDetail: vi.fn(),
  fetchDeckCards: vi.fn(),
}))

const fetchDeckDetailMock = vi.mocked(fetchDeckDetail)
const fetchDeckCardsMock = vi.mocked(fetchDeckCards)

function deck(id: number): DeckDetail {
  return { id, cards: [], categories: [] } as unknown as DeckDetail
}

function cardEntry(id: number): DeckCardEntry {
  return {
    quantity: 1,
    category_id: 1,
    category_name: "Entity",
    sort_order: 0,
    card: {
      id,
      card_name: `Card ${id}`,
      card_art_path: null,
      card_grid_path: `media/grid_${id}.webp`,
    },
  }
}

/** Make the next meta fetch hang so the in-flight status is observable. */
function deferFetch(): { resolve: (detail: DeckDetail) => void } {
  let resolve!: (detail: DeckDetail) => void
  fetchDeckDetailMock.mockImplementation(
    () =>
      new Promise<DeckDetail>((res) => {
        resolve = res
      })
  )
  return {
    resolve: (detail) => resolve(detail),
  }
}

describe("useDeckDetail", () => {
  beforeEach(() => {
    fetchDeckDetailMock.mockReset()
    fetchDeckCardsMock.mockReset()
    fetchDeckDetailMock.mockImplementation(async (id: number) => deck(id))
    fetchDeckCardsMock.mockResolvedValue([])
  })

  it("forwards the playtest room code to meta and cards", async () => {
    renderHook(() => useDeckDetail(4, "jwt-token", "AB12CD"))

    await waitFor(() => {
      expect(fetchDeckDetailMock).toHaveBeenCalledWith(
        4,
        "jwt-token",
        "AB12CD"
      )
      expect(fetchDeckCardsMock).toHaveBeenCalledWith(
        4,
        "jwt-token",
        "AB12CD"
      )
    })
  })

  it("merges parallel cards into the deck detail", async () => {
    fetchDeckCardsMock.mockResolvedValue([cardEntry(9)])

    const { result } = renderHook(() =>
      useDeckDetail(4, "jwt-token", null)
    )

    await waitFor(() => {
      expect(result.current.status).toBe("ready")
    })
    expect(result.current.deck?.cards).toHaveLength(1)
    expect(result.current.deck?.cards[0]?.card.id).toBe(9)
  })

  it("refetches when the opponent sits down and pooling turns on", async () => {
    const { rerender } = renderHook(
      ({ room }: { room: string | null }) =>
        useDeckDetail(4, "jwt-token", room),
      { initialProps: { room: null as string | null } }
    )

    await waitFor(() => {
      expect(fetchDeckDetailMock).toHaveBeenCalledWith(
        4,
        "jwt-token",
        null
      )
    })

    rerender({ room: "AB12CD" })

    await waitFor(() => {
      expect(fetchDeckDetailMock).toHaveBeenCalledWith(
        4,
        "jwt-token",
        "AB12CD"
      )
    })
    expect(fetchDeckDetailMock).toHaveBeenCalledTimes(2)
    expect(fetchDeckCardsMock).toHaveBeenCalledTimes(2)
  })

  it("stays ready while re-resolving the same deck", async () => {
    // The playtester wipes its table when status leaves "ready", so pooling
    // must not blank a dealt board.
    const { result, rerender } = renderHook(
      ({ room }: { room: string | null }) =>
        useDeckDetail(4, "jwt-token", room),
      { initialProps: { room: null as string | null } }
    )

    await waitFor(() => {
      expect(result.current.status).toBe("ready")
    })

    const pending = deferFetch()
    rerender({ room: "AB12CD" })
    await waitFor(() => {
      expect(fetchDeckDetailMock).toHaveBeenCalledTimes(2)
    })

    expect(result.current.status).toBe("ready")

    await act(async () => {
      pending.resolve(deck(4))
    })

    await waitFor(() => {
      expect(result.current.status).toBe("ready")
    })
  })
})
