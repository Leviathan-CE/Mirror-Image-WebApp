/**
 * Reusable card library browser — search + filters + art grid.
 * Used full-page on /cards and as a compact side panel on the deck editor.
 */

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type DragEvent as ReactDragEvent,
} from "react"

import { useInbox } from "@/app/providers/InboxProvider"
import { useUserPreferences } from "@/app/providers/PreferencesProvider"
import { CardChangeBanner } from "@/components/cards/CardChangeBanner"
import { CardPreviewBanner } from "@/components/cards/CardPreviewBanner"
import { CardDetailOverlay } from "@/components/cards/CardDetailOverlay"
import type { CardDetailChange } from "@/lib/cardBanner.logic"
import { costTokenToIcon } from "@/components/cards/constants"
import { CardSearchBar } from "@/components/cards/CardSearchBar"
import { SearchPaginationBar } from "@/components/cards/SearchPaginationBar"
import { CARD_PRINTING_OPTIONS } from "@/lib/cardPrinting"
import { GameIcon } from "@/components/common/GameIcon"
import {
  beginDeckCardDrag,
  DECK_CARD_DRAG_MIME,
  endDeckCardDrag,
  LIBRARY_DRAG_CATEGORY_ID,
  type DeckCardDragPayload,
} from "@/components/decks/deckCardDrag"
import { GlitchFx } from "@/components/effects/GlitchFx"
import { Button } from "@/components/ui/button"
import { EditBox } from "@/components/ui/EditBox"
import { ApiError } from "@/lib/api/client"
import {
  fetchCardFacets,
  fetchCardLibraryTiles,
  fetchCatalogueCard,
  type CardLibraryFacets,
  type CardLibraryItem,
  type CardLibraryTile,
} from "@/lib/api/cards"
import { cardGridUrl } from "@/lib/api/decks"
import { cn } from "@/lib/utils"
import {
  LIBRARY_PAGE_SIZES,
  LIBRARY_SORT_OPTIONS,
  PREVIEW_PX_MAX,
  PREVIEW_PX_MIN,
  clampPreviewPx,
  isLibraryPageSize,
  isLibrarySortMode,
} from "@/lib/userPreferences.logic"

const secondaryActionClassName =
  "font-buahs93 h-9 rounded-none border border-cyan-500/35 bg-black/70 px-4 text-sm text-cyan-100 hover:border-cyan-400/60 hover:bg-cyan-500/10 hover:text-white disabled:opacity-60"

const filterSelectClassName =
  "h-9 w-full rounded-none border border-cyan-500/35 bg-black/80 px-2.5 font-mono text-xs text-cyan-50 outline-none focus-visible:border-cyan-300"

const EMPTY_FACETS: CardLibraryFacets = {
  colors: ["LIF", "MET", "POW", "RAM", "TIM", "STL"],
  super_types: [],
  sub_types: [],
  types_lines: [],
  invoke_cost_min: 0,
  invoke_cost_max: 15,
}

export type CardLibraryBrowserProps = {
  token?: string | null
  /** Tighter filters + denser grid for the deck side panel. */
  compact?: boolean
  /** Enable HTML5 drag with library sentinel payload (deck editor). */
  draggable?: boolean
  className?: string
  /** Optional heading above filters (compact panel). */
  title?: string
  /**
   * When set (deck editor): left-click adds the card.
   * Detail zoom moves to right-click. Without this, left-click opens detail.
   */
  onCardActivate?: (card: CardLibraryItem) => void | Promise<void>
}

export function CardLibraryBrowser({
  token = null,
  compact = false,
  draggable = false,
  className,
  title,
  onCardActivate,
}: CardLibraryBrowserProps) {
  const { prefs, patchPrefs } = useUserPreferences()
  const {
    bannerForCard,
    changeForCard,
    markCardsSeen,
  } = useInbox()
  const pageSize = prefs.library_page_size
  const sortMode = prefs.library_sort
  const previewCardMinPx = prefs.library_preview_px
  const suppressClickRef = useRef(false)
  const [facets, setFacets] = useState<CardLibraryFacets>(EMPTY_FACETS)
  const [items, setItems] = useState<CardLibraryTile[]>([])
  const [total, setTotal] = useState(0)
  const [status, setStatus] = useState<"loading" | "ready" | "error">(
    "loading"
  )
  const [errorText, setErrorText] = useState("")

  const [nameQuery, setNameQuery] = useState("")
  const [debouncedName, setDebouncedName] = useState("")
  const [descriptionQuery, setDescriptionQuery] = useState("")
  const [debouncedDescription, setDebouncedDescription] = useState("")
  const [colors, setColors] = useState<string[]>([])
  const [invokeMin, setInvokeMin] = useState("")
  const [invokeMax, setInvokeMax] = useState("")
  const [superType, setSuperType] = useState("")
  const [subType, setSubType] = useState("")
  const [printings, setPrintings] = useState<string[]>([])
  const [offset, setOffset] = useState(0)
  const [selected, setSelected] = useState<CardLibraryItem | null>(null)
  const [selectedChange, setSelectedChange] =
    useState<CardDetailChange | null>(null)
  const itemsRef = useRef<CardLibraryTile[]>([])
  itemsRef.current = items
  const catalogueCacheRef = useRef<Map<number, CardLibraryItem>>(
    new Map()
  )
  const facetsLoadedRef = useRef(false)
  const [advancedOpen, setAdvancedOpen] = useState(false)
  /** Compact deck panel: keep advanced filters collapsed so the grid stays large. */
  const [filtersOpen, setFiltersOpen] = useState(false)

  useEffect(() => {
    const timer = window.setTimeout(
      () => setDebouncedName(nameQuery.trim()),
      200
    )
    return () => window.clearTimeout(timer)
  }, [nameQuery])

  useEffect(() => {
    const timer = window.setTimeout(
      () => setDebouncedDescription(descriptionQuery.trim()),
      200
    )
    return () => window.clearTimeout(timer)
  }, [descriptionQuery])

  useEffect(() => {
    setOffset(0)
  }, [
    debouncedName,
    debouncedDescription,
    colors,
    invokeMin,
    invokeMax,
    superType,
    subType,
    printings,
    pageSize,
    sortMode,
  ])

  useEffect(() => {
    return () => {
      const visibleIds = itemsRef.current.map((card) => card.id)
      markCardsSeen(visibleIds)
    }
  }, [
    debouncedName,
    debouncedDescription,
    colors,
    invokeMin,
    invokeMax,
    superType,
    subType,
    printings,
    pageSize,
    sortMode,
    offset,
    markCardsSeen,
  ])

  useEffect(() => {
    facetsLoadedRef.current = false
  }, [token])

  useEffect(() => {
    let cancelled = false
    setStatus("loading")
    setErrorText("")

    const min =
      invokeMin.trim() === ""
        ? null
        : Number.parseInt(invokeMin, 10)
    const max =
      invokeMax.trim() === ""
        ? null
        : Number.parseInt(invokeMax, 10)

    const tileQuery = {
      q: debouncedName || undefined,
      description: debouncedDescription || undefined,
      colors,
      invokeCostMin: Number.isFinite(min) ? min : null,
      invokeCostMax: Number.isFinite(max) ? max : null,
      superType: superType || undefined,
      subType: subType || undefined,
      printings,
      sort: sortMode,
      limit: pageSize,
      offset,
    }

    const loadFacets = facetsLoadedRef.current
      ? Promise.resolve(null)
      : fetchCardFacets(token)
          .then((data) => {
            if (cancelled) return null
            setFacets(data)
            facetsLoadedRef.current = true
            return data
          })
          .catch(() => null)

    void Promise.all([
      loadFacets,
      fetchCardLibraryTiles(tileQuery, token),
    ])
      .then(([, result]) => {
        if (cancelled) return
        if (result == null) return
        setItems(result.items)
        setTotal(result.total)
        setStatus("ready")
      })
      .catch((error: unknown) => {
        if (cancelled) return
        setStatus("error")
        setItems([])
        setTotal(0)
        setErrorText(
          error instanceof ApiError
            ? "Could not load the card library."
            : "Could not reach the server."
        )
      })

    return () => {
      cancelled = true
    }
  }, [
    debouncedName,
    debouncedDescription,
    colors,
    invokeMin,
    invokeMax,
    superType,
    subType,
    printings,
    sortMode,
    offset,
    token,
    pageSize,
  ])

  async function resolveCatalogueCard(
    cardId: number
  ): Promise<CardLibraryItem | null> {
    const cached = catalogueCacheRef.current.get(cardId)
    if (cached != null) return cached
    try {
      const full = await fetchCatalogueCard(cardId, token)
      catalogueCacheRef.current.set(cardId, full)
      return full
    } catch {
      return null
    }
  }

  function toggleColor(color: string) {
    setColors((prev) =>
      prev.includes(color) ? prev.filter((c) => c !== color) : [...prev, color]
    )
  }

  function togglePrinting(printing: string) {
    setPrintings((prev) =>
      prev.includes(printing)
        ? prev.filter((value) => value !== printing)
        : [...prev, printing]
    )
  }

  function clearFilters() {
    setNameQuery("")
    setDebouncedName("")
    setDescriptionQuery("")
    setDebouncedDescription("")
    setColors([])
    setInvokeMin("")
    setInvokeMax("")
    setSuperType("")
    setSubType("")
    setPrintings([])
    setOffset(0)
  }

  function onLibraryDragStart(
    event: ReactDragEvent<HTMLButtonElement>,
    card: CardLibraryTile
  ) {
    if (!draggable) {
      event.preventDefault()
      return
    }
    suppressClickRef.current = true
    const payload: DeckCardDragPayload = {
      cardId: card.id,
      fromCategoryId: LIBRARY_DRAG_CATEGORY_ID,
    }
    beginDeckCardDrag(payload)
    const encoded = JSON.stringify(payload)
    event.dataTransfer.setData(DECK_CARD_DRAG_MIME, encoded)
    event.dataTransfer.setData("text/plain", encoded)
    event.dataTransfer.effectAllowed = "copy"
  }

  function openCardDetail(card: CardLibraryTile) {
    const change = changeForCard(card.id)
    markCardsSeen([card.id])
    setSelectedChange(change)
    void resolveCatalogueCard(card.id).then((full) => {
      if (full == null) return
      setSelected(full)
    })
  }

  const closeCardDetail = useCallback(() => {
    setSelected(null)
    setSelectedChange(null)
  }, [])

  function onCardButtonClick(card: CardLibraryTile) {
    if (suppressClickRef.current) return
    if (onCardActivate) {
      void resolveCatalogueCard(card.id).then((full) => {
        if (full == null) return
        void onCardActivate(full)
      })
      return
    }
    openCardDetail(card)
  }

  const pageStart = total === 0 ? 0 : offset + 1
  const pageEnd = Math.min(offset + items.length, total)
  const canPrev = offset > 0
  const canNext = offset + pageSize < total
  const paginationSummary =
    status === "loading"
      ? "Scanning archive…"
      : `${pageStart}–${pageEnd} of ${total}`
  const goPrev = () => setOffset((prev) => Math.max(0, prev - pageSize))
  const goNext = () => setOffset((prev) => prev + pageSize)
  const paginationDisabled = status === "loading"
  const advancedActive =
    descriptionQuery.trim() !== "" ||
    invokeMin.trim() !== "" ||
    invokeMax.trim() !== "" ||
    superType !== "" ||
    subType !== "" ||
    printings.length > 0

  const filtersActive =
    nameQuery.trim() !== "" || colors.length > 0 || advancedActive

  const printingFilters = (
    <div className="flex flex-wrap gap-2">
      {CARD_PRINTING_OPTIONS.map((option) => {
        const on = printings.includes(option.id)
        return (
          <Button
            key={option.id}
            type="button"
            variant="outline"
            size="sm"
            aria-pressed={on}
            aria-label={`Filter ${option.label}`}
            title={option.label}
            className={cn(
              "rounded-none border font-buahs93 text-[10px] tracking-wide",
              on
                ? "border-cyan-400 bg-cyan-700 text-cyan-50 hover:bg-cyan-800"
                : "border-cyan-500/40 bg-black/70 text-cyan-100 hover:border-cyan-400/70 hover:bg-cyan-500/10"
            )}
            onClick={() => togglePrinting(option.id)}
          >
            {option.label}
          </Button>
        )
      })}
    </div>
  )

  const paginationBar = (placement: "top" | "bottom") => (
    <SearchPaginationBar
      className={cn(
        compact ? "shrink-0" : undefined,
        placement === "top" ? (compact ? "mb-2" : "mb-3") : compact ? "mt-2" : "mt-3"
      )}
      summary={paginationSummary}
      canPrev={canPrev}
      canNext={canNext}
      disabled={paginationDisabled}
      compact={compact}
      onPrev={goPrev}
      onNext={goNext}
    />
  )

  const previewSizeControl = (
    <div
      className={cn(
        "flex flex-wrap items-center gap-3 border border-cyan-500/35 bg-black/70 px-3 py-2",
        compact ? "shrink-0" : "mb-3"
      )}
    >
      {/*
        Compact = side panel: always full-width slider row.
        sm: is viewport-based, so a narrow panel on a wide
        screen would otherwise crush slider + SORT together.
      */}
      <div
        className={cn(
          "flex min-w-0 items-center gap-3",
          compact
            ? "w-full basis-full"
            : "order-last w-full sm:order-none sm:w-auto sm:flex-1"
        )}
      >
        <span className="font-buahs93 shrink-0 text-xs tracking-wide text-cyan-100">
          CARD SIZE
        </span>
        <input
          type="range"
          min={PREVIEW_PX_MIN}
          max={PREVIEW_PX_MAX}
          step={4}
          value={previewCardMinPx}
          aria-valuemin={PREVIEW_PX_MIN}
          aria-valuemax={PREVIEW_PX_MAX}
          aria-valuenow={previewCardMinPx}
          aria-label="Preview card size"
          onChange={(event) =>
            patchPrefs({
              library_preview_px: clampPreviewPx(
                Number(event.target.value)
              ),
            })
          }
          className="h-2 min-w-0 flex-1 cursor-pointer accent-cyan-400"
        />
        <span className="w-9 shrink-0 text-right font-mono text-[11px] text-cyan-200/80">
          {previewCardMinPx}px
        </span>
      </div>
      <label
        className={cn(
          "flex shrink-0 items-center gap-2",
          !compact && "border-l border-cyan-500/25 pl-3"
        )}
      >
        <span className="font-buahs93 text-xs tracking-wide text-cyan-100">
          SORT
        </span>
        <select
          value={sortMode}
          aria-label="Sort library results"
          onChange={(event) => {
            const next = event.target.value
            if (!isLibrarySortMode(next)) return
            patchPrefs({ library_sort: next })
            setOffset(0)
          }}
          className={cn(
            "h-8 rounded-none border border-cyan-500/35 bg-black/80 px-2",
            "font-mono text-xs text-cyan-50 outline-none",
            "focus-visible:border-cyan-300"
          )}
        >
          {LIBRARY_SORT_OPTIONS.map((option) => (
            <option key={option.id} value={option.id}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
      <label className="flex shrink-0 items-center gap-2 border-l border-cyan-500/25 pl-3">
        <span className="font-buahs93 text-xs tracking-wide text-cyan-100">
          SHOW
        </span>
        <select
          value={pageSize}
          aria-label="Cards per page"
          onChange={(event) => {
            const next = Number(event.target.value)
            if (!isLibraryPageSize(next)) return
            patchPrefs({ library_page_size: next })
            setOffset(0)
          }}
          className={cn(
            "h-8 rounded-none border border-cyan-500/35 bg-black/80 px-2",
            "font-mono text-xs text-cyan-50 outline-none",
            "focus-visible:border-cyan-300"
          )}
        >
          {LIBRARY_PAGE_SIZES.map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
      </label>
    </div>
  )

  const colorCostFilters = (
    <div className="grid w-fit grid-cols-6 gap-2">
      {facets.colors.map((color) => {
        const on = colors.includes(color)
        const icon = costTokenToIcon(color)
        return (
          <Button
            key={color}
            type="button"
            variant="outline"
            size="icon"
            aria-pressed={on}
            aria-label={`Filter ${color}`}
            title={color}
            className={cn(
              "size-9 overflow-visible rounded-none border",
              on
                ? "border-cyan-400 bg-cyan-700 hover:bg-cyan-800"
                : "border-cyan-500/40 bg-black/70 hover:border-cyan-400/70 hover:bg-cyan-500/10"
            )}
            onClick={() => toggleColor(color)}
          >
            {icon ? (
              <GameIcon
                name={icon}
                className="!h-5 !w-5 shrink-0 object-contain"
              />
            ) : (
              <span className="font-buahs93 text-[10px] text-cyan-100">
                {color}
              </span>
            )}
          </Button>
        )
      })}
    </div>
  )

  const header = title ? (
    <header
      className={cn(
        compact ? "mb-2 shrink-0 border-b border-cyan-500/20 pb-1.5" : "mb-3"
      )}
    >
      <p className="font-buahs93 text-xs tracking-widest text-cyan-400/70">
        ARCHIVE
      </p>
      <h2
        className={cn(
          "font-glitch text-cyan-300",
          compact ? "mt-0.5 text-lg leading-tight" : "mt-1 text-3xl"
        )}
      >
        {title}
      </h2>
      {!compact && onCardActivate ? (
        <p className="mt-1 font-mono text-[10px] text-white/45">
          Click to add · middle/right-click for details
          {draggable ? " · drag onto a section" : ""}
        </p>
      ) : null}
      {!compact && !onCardActivate && draggable ? (
        <p className="mt-1 font-mono text-[10px] text-white/45">
          Drag a card onto a deck section to add it.
        </p>
      ) : null}
    </header>
  ) : null

  const filterFields = (
    <>
      <div className="space-y-3">
        <div className="flex flex-wrap items-end gap-x-3 gap-y-2">
          <div className="min-w-0 flex-1 basis-48">
            <CardSearchBar
              label=""
              value={nameQuery}
              onChange={setNameQuery}
              placeholder="Closest name match…"
            />
          </div>
          <div className="shrink-0">{colorCostFilters}</div>
          <GlitchFx
            type="button"
            label="CLEAR FILTERS"
            disabled={!filtersActive}
            className={cn(secondaryActionClassName, "shrink-0 px-2 text-xs")}
            onClick={clearFilters}
          />
        </div>

        <div>
          <button
            type="button"
            aria-expanded={advancedOpen}
            className={cn(
              "flex w-full items-center justify-between border border-cyan-500/30 bg-black/60 px-3 py-2",
              "font-buahs93 text-xs tracking-wide text-cyan-100 hover:border-cyan-400/50 hover:bg-cyan-500/10"
            )}
            onClick={() => setAdvancedOpen((prev) => !prev)}
          >
            <span className="inline-flex items-center gap-2">
              ADVANCED SEARCH
              {advancedActive ? (
                <span
                  className="inline-block size-1.5 rounded-full bg-cyan-400"
                  title="Filters active"
                  aria-label="Advanced filters active"
                />
              ) : null}
            </span>
            <span className="font-mono text-[10px] text-cyan-300/70">
              {advancedOpen ? "▲" : "▼"}
            </span>
          </button>

          {advancedOpen ? (
            <div
              className={cn(
                "mt-2 grid gap-3 border border-cyan-500/20 border-t-0 bg-black/40 p-3",
                !compact && "sm:grid-cols-2"
              )}
            >
              <label className={cn("block", !compact && "sm:col-span-2")}>
                <span className="mb-1 block font-buahs93 text-xs text-cyan-200/70">
                  DESCRIPTION
                </span>
                <EditBox
                  value={descriptionQuery}
                  onChange={(e) => setDescriptionQuery(e.target.value)}
                  placeholder={
                    compact ? "Rules text…" : "Rules text contains…"
                  }
                  size="sm"
                  autoComplete="off"
                />
              </label>

              <label className="block">
                <span className="mb-1 block font-buahs93 text-xs text-cyan-200/70">
                  INVOKE MIN
                </span>
                <EditBox
                  value={invokeMin}
                  onChange={(e) =>
                    setInvokeMin(e.target.value.replace(/\D/g, ""))
                  }
                  placeholder={`${facets.invoke_cost_min}`}
                  size="sm"
                  inputMode="numeric"
                />
              </label>

              <label className="block">
                <span className="mb-1 block font-buahs93 text-xs text-cyan-200/70">
                  INVOKE MAX
                </span>
                <EditBox
                  value={invokeMax}
                  onChange={(e) =>
                    setInvokeMax(e.target.value.replace(/\D/g, ""))
                  }
                  placeholder={`${facets.invoke_cost_max}`}
                  size="sm"
                  inputMode="numeric"
                />
              </label>

              <label className="block">
                <span className="mb-1 block font-buahs93 text-xs text-cyan-200/70">
                  SUPER TYPE
                </span>
                <select
                  value={superType}
                  onChange={(e) => setSuperType(e.target.value)}
                  className={filterSelectClassName}
                >
                  <option value="">Any</option>
                  {facets.super_types.map((value) => (
                    <option key={value} value={value}>
                      {value}
                    </option>
                  ))}
                </select>
              </label>

              <label className={cn("block", !compact && "sm:col-span-2")}>
                <span className="mb-1 block font-buahs93 text-xs text-cyan-200/70">
                  SUB TYPE
                </span>
                <select
                  value={subType}
                  onChange={(e) => setSubType(e.target.value)}
                  className={filterSelectClassName}
                >
                  <option value="">Any</option>
                  {facets.sub_types.map((value) => (
                    <option key={value} value={value}>
                      {value}
                    </option>
                  ))}
                </select>
              </label>

              <div className={cn("block", !compact && "sm:col-span-2")}>
                <span className="mb-1 block font-buahs93 text-xs text-cyan-200/70">
                  PRINTING
                </span>
                <p className="mb-2 font-mono text-[10px] text-cyan-300/50">
                  Multi-select matches any selected finish.
                </p>
                {printingFilters}
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </>
  )

  const filters = compact ? (
    <div className="mb-2 shrink-0 space-y-3 border border-cyan-500/25 bg-black/55 p-3">
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-0 flex-1 basis-32">
          <CardSearchBar
            label=""
            value={nameQuery}
            onChange={setNameQuery}
            placeholder="Closest name match…"
          />
        </div>
        {colorCostFilters}
        <GlitchFx
          type="button"
          label="CLEAR FILTERS"
          disabled={!filtersActive}
          className={cn(secondaryActionClassName, "shrink-0 px-2 text-xs")}
          onClick={clearFilters}
        />
      </div>
      {previewSizeControl}
      <div>
        <button
          type="button"
          aria-expanded={filtersOpen}
          className={cn(
            "flex w-full items-center justify-between border border-cyan-500/30 bg-black/60 px-3 py-2",
            "font-buahs93 text-xs tracking-wide text-cyan-100 hover:bg-cyan-500/10"
          )}
          onClick={() => setFiltersOpen((prev) => !prev)}
        >
          <span className="inline-flex min-w-0 items-center gap-2">
            ADVANCED FILTERS
            {advancedActive ? (
              <span
                className="inline-block size-1.5 shrink-0 rounded-full bg-cyan-400"
                title="Filters active"
                aria-label="Advanced filters active"
              />
            ) : null}
          </span>
          <span className="font-mono text-[10px] text-cyan-300/70">
            {filtersOpen ? "▲" : "▼"}
          </span>
        </button>
        {filtersOpen ? (
          <div className="mt-2 space-y-3 border border-cyan-500/20 border-t-0 bg-black/40 p-3">
            <div className="grid gap-3">
              <label className="block">
                <span className="mb-1 block font-buahs93 text-xs text-cyan-200/70">
                  DESCRIPTION
                </span>
                <EditBox
                  value={descriptionQuery}
                  onChange={(e) => setDescriptionQuery(e.target.value)}
                  placeholder="Rules text…"
                  size="sm"
                  autoComplete="off"
                />
              </label>
              <label className="block">
                <span className="mb-1 block font-buahs93 text-xs text-cyan-200/70">
                  INVOKE MIN
                </span>
                <EditBox
                  value={invokeMin}
                  onChange={(e) =>
                    setInvokeMin(e.target.value.replace(/\D/g, ""))
                  }
                  placeholder={`${facets.invoke_cost_min}`}
                  size="sm"
                  inputMode="numeric"
                />
              </label>
              <label className="block">
                <span className="mb-1 block font-buahs93 text-xs text-cyan-200/70">
                  INVOKE MAX
                </span>
                <EditBox
                  value={invokeMax}
                  onChange={(e) =>
                    setInvokeMax(e.target.value.replace(/\D/g, ""))
                  }
                  placeholder={`${facets.invoke_cost_max}`}
                  size="sm"
                  inputMode="numeric"
                />
              </label>
              <label className="block">
                <span className="mb-1 block font-buahs93 text-xs text-cyan-200/70">
                  SUPER TYPE
                </span>
                <select
                  value={superType}
                  onChange={(e) => setSuperType(e.target.value)}
                  className={filterSelectClassName}
                >
                  <option value="">Any</option>
                  {facets.super_types.map((value) => (
                    <option key={value} value={value}>
                      {value}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="mb-1 block font-buahs93 text-xs text-cyan-200/70">
                  SUB TYPE
                </span>
                <select
                  value={subType}
                  onChange={(e) => setSubType(e.target.value)}
                  className={filterSelectClassName}
                >
                  <option value="">Any</option>
                  {facets.sub_types.map((value) => (
                    <option key={value} value={value}>
                      {value}
                    </option>
                  ))}
                </select>
              </label>
              <div className="block">
                <span className="mb-1 block font-buahs93 text-xs text-cyan-200/70">
                  PRINTING
                </span>
                <p className="mb-2 font-mono text-[10px] text-cyan-300/50">
                  Multi-select matches any selected finish.
                </p>
                {printingFilters}
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  ) : (
    <div className="mb-6 border border-cyan-500/25 bg-black/55 p-4">
      {filterFields}
    </div>
  )

  const results = (
    <>
      {errorText ? (
        <p className="mb-4 text-sm text-red-400" role="alert">
          {errorText}
        </p>
      ) : null}

      {status === "ready" && items.length === 0 ? (
        <div className="border border-dashed border-cyan-500/30 bg-black/40 px-4 py-8 text-center">
          <p className="font-buahs93 text-lg text-cyan-200/80">NO MATCHES</p>
          <p className="mt-2 text-sm text-white/50">
            Try a shorter name, fewer colors, or clear filters.
          </p>
        </div>
      ) : null}

      <ul
        className="rise-list grid gap-2"
        style={{
          gridTemplateColumns: `repeat(auto-fill, minmax(${previewCardMinPx}px, 1fr))`,
        }}
      >
        {items.map((card) => {
          const art = cardGridUrl(card)
          const banner = bannerForCard(card.id)
          const ariaLabel =
            banner == null
              ? card.card_name
              : `${card.card_name}, ${banner}`
          return (
            <li key={card.id}>
              <button
                type="button"
                aria-label={ariaLabel}
                title={
                  onCardActivate
                    ? `${card.card_name} — click to add · middle/right-click details${draggable ? " · drag to a section" : ""
                    }`
                    : `${card.card_name} — click or middle-click for details`
                }
                className={cn(
                  "group relative w-full",
                  "drop-shadow-[0_0_18px_rgba(125,249,255,0.45)]",
                  draggable && "cursor-grab active:cursor-grabbing"
                )}
                draggable={draggable}
                onPointerEnter={() => markCardsSeen([card.id])}
                onDragStart={(event) => onLibraryDragStart(event, card)}
                onDragEnd={() => {
                  endDeckCardDrag()
                  window.setTimeout(() => {
                    suppressClickRef.current = false
                  }, 0)
                }}
                onClick={() => onCardButtonClick(card)}
                onPointerDown={(event) => {
                  // Middle mouse → zoom/detail (stop scroll pan from stealing it).
                  if (event.button !== 1) return
                  event.preventDefault()
                  event.stopPropagation()
                  openCardDetail(card)
                }}
                onAuxClick={(event) => {
                  if (event.button === 1) event.preventDefault()
                }}
                onContextMenu={(event) => {
                  event.preventDefault()
                  openCardDetail(card)
                }}
              >
                <span
                  className={
                    "clip-angled [--angle:12px] relative block " +
                    "overflow-hidden border border-cyan-500/20 " +
                    "bg-black/50 transition-colors " +
                    "group-hover:border-cyan-400/60"
                  }
                >
                  {banner ? (
                    <CardChangeBanner
                      kind={banner}
                      className="absolute left-1 top-1"
                    />
                  ) : null}
                  {card.published === "preview" ? (
                    <CardPreviewBanner className="absolute right-1 top-1" />
                  ) : null}
                  {art ? (
                    <img
                      src={art}
                      alt=""
                      loading="lazy"
                      width={200}
                      height={300}
                      draggable={false}
                      className={
                        "aspect-[2/3] w-full object-cover " +
                        "transition-transform " +
                        "group-hover:scale-[1.02]"
                      }
                    />
                  ) : (
                    <div
                      className={
                        "flex aspect-[2/3] w-full items-center " +
                        "justify-center font-mono text-[10px] " +
                        "text-cyan-500/40"
                      }
                    >
                      NO ART
                    </div>
                  )}
                </span>
              </button>
            </li>
          )
        })}
      </ul>
    </>
  )

  // Deck side panel: filters stay put; only the card grid scrolls.
  if (compact) {
    return (
      <div
        className={cn(
          "flex max-h-[calc(100vh-8rem)] min-h-0 flex-col",
          className
        )}
      >
        <div className="shrink-0">
          {header}
          {filters}
          {paginationBar("top")}
        </div>
        <div
          className={
            "mi-scrollbar min-h-0 flex-1 overflow-y-auto pr-1"
          }
        >
          {results}
          {paginationBar("bottom")}
        </div>
        <CardDetailOverlay
          card={selected}
          change={selectedChange}
          onClose={closeCardDetail}
        />
      </div>
    )
  }

  return (
    <div className={cn("flex min-h-0 flex-col", className)}>
      {header}
      {filters}
      {paginationBar("top")}
      {previewSizeControl}
      {results}
      {paginationBar("bottom")}
      <CardDetailOverlay
        card={selected}
        change={selectedChange}
        onClose={closeCardDetail}
      />
    </div>
  )
}
