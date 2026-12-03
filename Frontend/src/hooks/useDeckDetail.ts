import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react"

import { ApiError } from "@/lib/api/client"
import {
  fetchDeckCards,
  fetchDeckDetail,
  type DeckDetail,
} from "@/lib/api/decks"

export type DeckLoadStatus = "loading" | "ready" | "error"

export type UseDeckDetailResult = {
  deck: DeckDetail | null
  setDeck: Dispatch<SetStateAction<DeckDetail | null>>
  status: DeckLoadStatus
  errorText: string
  setErrorText: Dispatch<SetStateAction<string>>
  loadDeck: (opts?: { silent?: boolean }) => Promise<DeckDetail | null>
}

/**
 * Deck detail loader. Meta and cards fetch in parallel.
 * `room` is a playtest room code — passing it pools card visibility
 * across the two seated players, so a refetch is triggered when the
 * room changes.
 */
export function useDeckDetail(
  deckId: number,
  token?: string | null,
  room?: string | null
): UseDeckDetailResult {
  const [deck, setDeck] = useState<DeckDetail | null>(null)
  const [status, setStatus] = useState<DeckLoadStatus>("loading")
  const [errorText, setErrorText] = useState("")
  /** Deck id currently held in state — reload vs new deck. */
  const loadedIdRef = useRef<number | null>(null)

  const loadDeck = useCallback(
    async (opts?: { silent?: boolean }): Promise<DeckDetail | null> => {
      if (!Number.isFinite(deckId) || deckId <= 0) {
        loadedIdRef.current = null
        setStatus("loading")
        setErrorText("")
        setDeck(null)
        return null
      }

      if (!opts?.silent) setStatus("loading")
      try {
        const [detail, cards] = await Promise.all([
          fetchDeckDetail(deckId, token, room),
          fetchDeckCards(deckId, token, room),
        ])
        const merged: DeckDetail = {
          ...detail,
          cards,
        }
        loadedIdRef.current = deckId
        setDeck(merged)
        setStatus("ready")
        return merged
      } catch (error) {
        loadedIdRef.current = null
        setDeck(null)
        setStatus("error")
        if (error instanceof ApiError) {
          setErrorText(
            error.status === 404
              ? "Deck not found or you do not have access."
              : "Could not load this deck."
          )
        } else {
          setErrorText("Could not reach the server.")
        }
        return null
      }
    },
    [deckId, token, room]
  )

  useEffect(() => {
    // Re-resolving the same deck (room pooling / token) must not flash
    // "loading": the playtester clears the table when deck stops ready.
    void loadDeck({ silent: loadedIdRef.current === deckId })
  }, [deckId, loadDeck])

  return {
    deck,
    setDeck,
    status,
    errorText,
    setErrorText,
    loadDeck,
  }
}
