/**
 * Admin — catalogue cards DB: search, multi-select, bulk publish + lagality.
 */

import { useEffect, useMemo, useRef, useState } from "react"

import { useAuth } from "@/app/providers/AuthProvider"
import { useInbox } from "@/app/providers/InboxProvider"
import { CardChangeBanner } from "@/components/cards/CardChangeBanner"
import { CardDetailOverlay } from "@/components/cards/CardDetailOverlay"
import type { CardDetailChange } from "@/lib/cardBanner.logic"
import { costTokenToIcon } from "@/components/cards/constants"
import { CardSearchBar } from "@/components/cards/CardSearchBar"
import { SearchPaginationBar } from "@/components/cards/SearchPaginationBar"
import { CARD_PRINTING_OPTIONS } from "@/lib/cardPrinting"
import { GameIcon } from "@/components/common/GameIcon"
import { GlitchFx } from "@/components/effects/GlitchFx"
import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/ConfirmDialog"
import { EditBox } from "@/components/ui/EditBox"
import { ApiError } from "@/lib/api/client"
import {
  fetchCardFacets,
  type CardLibraryFacets,
} from "@/lib/api/cards"
import {
  LAGALITY_OPTIONS,
  PUBLISH_STATUSES,
  bulkUpdateAdminCards,
  deleteAdminCards,
  fetchAdminCardDetail,
  fetchAdminCardLibrary,
  type AdminCardDetail,
  type AdminCardItem,
  type PublishStatus,
} from "@/lib/api/cards_admin"
import { cardGridUrl } from "@/lib/api/decks"
import { cn } from "@/lib/utils"
import { AdminPageShell } from "@/pages/admin/AdminPageShell"

const PAGE_SIZE = 48
/** Admin library max `limit` (backend `le=200`). */
const LIBRARY_FETCH_CAP = 200

const EMPTY_FACETS: CardLibraryFacets = {
  colors: ["LIF", "MET", "POW", "RAM", "TIM", "STL"],
  super_types: [],
  sub_types: [],
  types_lines: [],
  invoke_cost_min: 0,
  invoke_cost_max: 15,
}

const primaryActionClassName =
  "font-buahs93 h-9 rounded-none bg-cyan-700 px-4 text-sm text-white hover:bg-cyan-900 disabled:opacity-60"

const secondaryActionClassName =
  "font-buahs93 h-9 rounded-none border border-cyan-500/35 bg-black/70 px-3 text-sm text-cyan-100 hover:border-cyan-400/60 hover:bg-cyan-500/10 hover:text-white disabled:opacity-60"

const dangerActionClassName =
  "font-buahs93 h-9 rounded-none border border-red-500/45 bg-red-950/50 px-3 text-sm text-red-100 hover:border-red-400/70 hover:bg-red-950/80 disabled:opacity-60"

const selectClassName =
  "h-9 rounded-none border border-cyan-500/35 bg-black/80 px-2.5 font-mono text-xs text-cyan-50 outline-none focus-visible:border-cyan-300"

const filterSelectClassName = selectClassName

function publishTone(status: string): string {
  if (status === "published") return "text-emerald-300/90"
  if (status === "preview") return "text-amber-300/90"
  return "text-white/45"
}

export function AdminCardsPage() {
  const { token } = useAuth()
  const {
    bannerForCard,
    changeForCard,
    markCardsSeen,
  } = useInbox()

  const [facets, setFacets] = useState<CardLibraryFacets>(EMPTY_FACETS)
  const [nameQuery, setNameQuery] = useState("")
  const [debouncedName, setDebouncedName] = useState("")
  const [descriptionQuery, setDescriptionQuery] = useState("")
  const [debouncedDescription, setDebouncedDescription] = useState("")
  const [colors, setColors] = useState<string[]>([])
  const [invokeMin, setInvokeMin] = useState("")
  const [invokeMax, setInvokeMax] = useState("")
  const [typesLine, setTypesLine] = useState("")
  const [superType, setSuperType] = useState("")
  const [subType, setSubType] = useState("")
  const [printings, setPrintings] = useState<string[]>([])
  const [publishedFilter, setPublishedFilter] = useState<PublishStatus | "">(
    ""
  )
  const [items, setItems] = useState<AdminCardItem[]>([])
  const [total, setTotal] = useState(0)
  const [offset, setOffset] = useState(0)
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading")
  const [errorText, setErrorText] = useState("")
  const [selectedIds, setSelectedIds] = useState<Set<number>>(() => new Set())
  const [bulkPublish, setBulkPublish] = useState<PublishStatus | "">("")
  const [bulkLagality, setBulkLagality] = useState<string>("")
  const [busy, setBusy] = useState(false)
  const [actionMessage, setActionMessage] = useState("")
  const [detail, setDetail] = useState<AdminCardDetail | null>(null)
  const [detailChange, setDetailChange] =
    useState<CardDetailChange | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const itemsRef = useRef<AdminCardItem[]>([])
  itemsRef.current = items
  const [advancedOpen, setAdvancedOpen] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedName(nameQuery.trim()), 200)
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
    if (!token) return
    let cancelled = false
    fetchCardFacets(token)
      .then((data) => {
        if (!cancelled) setFacets(data)
      })
      .catch(() => {
        /* keep EMPTY_FACETS fallback */
      })
    return () => {
      cancelled = true
    }
  }, [token])

  useEffect(() => {
    setOffset(0)
    setSelectedIds(new Set())
  }, [
    debouncedName,
    debouncedDescription,
    colors,
    invokeMin,
    invokeMax,
    typesLine,
    superType,
    subType,
    printings,
    publishedFilter,
  ])

  useEffect(() => {
    if (!token) return

    let cancelled = false
    setStatus("loading")
    setErrorText("")

    void fetchAdminCardLibrary(token, currentLibraryQuery(PAGE_SIZE, offset))
      .then((result) => {
        if (cancelled) return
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
            ? error.status === 403
              ? "Admin access required."
              : "Could not load the cards database."
            : "Could not reach the server."
        )
      })

    return () => {
      cancelled = true
    }
  }, [
    token,
    debouncedName,
    debouncedDescription,
    colors,
    invokeMin,
    invokeMax,
    typesLine,
    superType,
    subType,
    printings,
    publishedFilter,
    offset,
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
    typesLine,
    superType,
    subType,
    printings,
    publishedFilter,
    offset,
    markCardsSeen,
  ])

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
    setDescriptionQuery("")
    setColors([])
    setInvokeMin("")
    setInvokeMax("")
    setTypesLine("")
    setSuperType("")
    setSubType("")
    setPrintings([])
    setPublishedFilter("")
    setOffset(0)
  }

  function currentLibraryQuery(limit: number, pageOffset: number) {
    const min =
      invokeMin.trim() === "" ? null : Number.parseInt(invokeMin, 10)
    const max =
      invokeMax.trim() === "" ? null : Number.parseInt(invokeMax, 10)
    return {
      q: debouncedName || undefined,
      description: debouncedDescription || undefined,
      colors,
      invokeCostMin: Number.isFinite(min) ? min : null,
      invokeCostMax: Number.isFinite(max) ? max : null,
      typesLine: typesLine || undefined,
      superType: superType || undefined,
      subType: subType || undefined,
      printings,
      published: publishedFilter || undefined,
      limit,
      offset: pageOffset,
    }
  }

  const pageIds = useMemo(() => items.map((item) => item.id), [items])
  const allPageSelected =
    pageIds.length > 0 && pageIds.every((id) => selectedIds.has(id))
  const somePageSelected = pageIds.some((id) => selectedIds.has(id))
  const selectedCount = selectedIds.size
  const allMatchingSelected = total > 0 && selectedCount >= total
  const selectedItems = useMemo(
    () => items.filter((item) => selectedIds.has(item.id)),
    [items, selectedIds]
  )

  function toggleOne(id: number) {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function togglePage() {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (allPageSelected) {
        for (const id of pageIds) next.delete(id)
      } else {
        for (const id of pageIds) next.add(id)
      }
      return next
    })
  }

  async function selectAllMatching() {
    if (!token) return
    if (total === 0) return
    if (busy) return
    if (allMatchingSelected) {
      clearSelection()
      return
    }

    setBusy(true)
    setActionMessage("")
    const collected = new Set<number>()
    let pageOffset = 0
    try {
      for (;;) {
        const result = await fetchAdminCardLibrary(
          token,
          currentLibraryQuery(LIBRARY_FETCH_CAP, pageOffset)
        )
        if (result.items.length === 0) break
        for (const item of result.items) collected.add(item.id)
        pageOffset += result.items.length
        if (pageOffset >= result.total) break
      }
      setSelectedIds(collected)
      setActionMessage(`Selected ${collected.size} card(s).`)
    } catch (error: unknown) {
      setActionMessage(
        error instanceof ApiError
          ? "Could not select all matching cards."
          : "Could not reach the server."
      )
    } finally {
      setBusy(false)
    }
  }

  function clearSelection() {
    setSelectedIds(new Set())
  }

  async function openDetail(cardId: number) {
    if (!token || detailLoading) return
    const change = changeForCard(cardId)
    markCardsSeen([cardId])
    setDetailChange(change)
    setDetailLoading(true)
    setActionMessage("")
    try {
      const data = await fetchAdminCardDetail(token, cardId)
      setDetail(data)
    } catch (error) {
      setActionMessage(
        error instanceof ApiError
          ? "Could not load card details."
          : "Could not reach the server."
      )
    } finally {
      setDetailLoading(false)
    }
  }

  async function applyBulk() {
    if (!token || selectedCount === 0) return
    if (!bulkPublish && !bulkLagality) {
      setActionMessage("Choose a publish status and/or lagality first.")
      return
    }

    setBusy(true)
    setActionMessage("")
    try {
      const result = await bulkUpdateAdminCards(token, {
        card_ids: [...selectedIds],
        published: bulkPublish || undefined,
        lagality: bulkLagality || undefined,
      })

      setItems((prev) =>
        prev.map((item) => {
          if (!selectedIds.has(item.id)) return item
          return {
            ...item,
            published: bulkPublish || item.published,
            lagality: bulkLagality || item.lagality,
          }
        })
      )
      setActionMessage(`Updated ${result.updated} row(s).`)
      setBulkPublish("")
      setBulkLagality("")
      clearSelection()
    } catch (error: unknown) {
      setActionMessage(
        error instanceof ApiError
          ? "Bulk update failed."
          : "Could not reach the server."
      )
    } finally {
      setBusy(false)
    }
  }

  async function performDelete() {
    if (!token || selectedCount === 0) return

    setBusy(true)
    setActionMessage("")
    try {
      const ids = [...selectedIds]
      const result = await deleteAdminCards(token, { card_ids: ids })
      setItems((prev) => prev.filter((item) => !selectedIds.has(item.id)))
      setTotal((prev) => Math.max(0, prev - result.deleted))
      if (detail && selectedIds.has(detail.id)) setDetail(null)
      setDeleteOpen(false)
      clearSelection()
      if (result.deleted === 0 && result.skipped > 0) {
        setActionMessage(
          `${result.skipped} selected card(s) were already removed from the catalogue.`
        )
      } else if (result.skipped > 0) {
        setActionMessage(
          `Deleted ${result.deleted} card(s). Skipped ${result.skipped} that were already removed.`
        )
      } else {
        setActionMessage(`Deleted ${result.deleted} card(s).`)
      }
    } catch (error: unknown) {
      setActionMessage(
        error instanceof ApiError
          ? "Could not delete the selected cards."
          : "Could not reach the server."
      )
    } finally {
      setBusy(false)
    }
  }

  const deletePreviewNames = selectedItems.slice(0, 5).map((item) => item.card_name)
  const deleteDescription =
    selectedCount === 1
      ? `Delete “${deletePreviewNames[0] ?? "this card"}”? It will be removed from the catalogue and every deck that contains it. This cannot be undone.`
      : `Delete ${selectedCount} cards? They will be removed from the catalogue and every deck that contains them. This cannot be undone.${
          deletePreviewNames.length > 0
            ? ` Includes: ${deletePreviewNames.join(", ")}${
                selectedCount > deletePreviewNames.length ? ", …" : ""
              }.`
            : ""
        }`

  const pageStart = total === 0 ? 0 : offset + 1
  const pageEnd = Math.min(offset + items.length, total)
  const canPrev = offset > 0
  const canNext = offset + PAGE_SIZE < total
  const advancedActive =
    descriptionQuery.trim() !== "" ||
    invokeMin.trim() !== "" ||
    invokeMax.trim() !== "" ||
    typesLine !== "" ||
    superType !== "" ||
    subType !== "" ||
    printings.length > 0 ||
    publishedFilter !== ""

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

  return (
    <AdminPageShell
      wide
      title="CARDS DB"
      description="Search and filter the catalogue like the public library, multi-select cards (kept as you change pages), then set publish status or lagality in bulk."
    >
      <div className="mb-4 border border-cyan-500/25 bg-black/55 p-4">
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
              <div className="mt-2 grid gap-3 border border-cyan-500/20 border-t-0 bg-black/40 p-3 sm:grid-cols-2">
                <label className="block sm:col-span-2">
                  <span className="mb-1 block font-buahs93 text-xs text-cyan-200/70">
                    DESCRIPTION
                  </span>
                  <EditBox
                    value={descriptionQuery}
                    onChange={(e) => setDescriptionQuery(e.target.value)}
                    placeholder="Rules text contains…"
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
                    TYPE LINE
                  </span>
                  <select
                    value={typesLine}
                    onChange={(e) => setTypesLine(e.target.value)}
                    className={filterSelectClassName}
                  >
                    <option value="">Any</option>
                    {facets.types_lines.map((line) => (
                      <option key={line} value={line}>
                        {line}
                      </option>
                    ))}
                  </select>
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

                <label className="block sm:col-span-2">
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

                <div className="block sm:col-span-2">
                  <span className="mb-1 block font-buahs93 text-xs text-cyan-200/70">
                    PRINTING
                  </span>
                  <p className="mb-2 font-mono text-[10px] text-cyan-300/50">
                    Multi-select matches any selected finish.
                  </p>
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
                </div>

                <label className="block sm:col-span-2">
                  <span className="mb-1 block font-buahs93 text-xs text-cyan-200/70">
                    PUBLISH STATUS
                  </span>
                  <select
                    value={publishedFilter}
                    onChange={(e) =>
                      setPublishedFilter(e.target.value as PublishStatus | "")
                    }
                    className={filterSelectClassName}
                  >
                    <option value="">Any</option>
                    {PUBLISH_STATUSES.map((value) => (
                      <option key={value} value={value}>
                        {value}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            ) : null}
          </div>
        </div>
      </div>

      <div className="mb-4 flex flex-col gap-3 border border-cyan-500/25 bg-black/55 p-4 sm:flex-row sm:items-end sm:justify-between">
        <p className="font-mono text-xs text-cyan-300/60 sm:pb-2">
          {status === "loading"
            ? "Loading…"
            : `${pageStart}–${pageEnd} of ${total}`}
        </p>
      </div>

      <div className="mb-4 flex flex-col gap-3 border border-cyan-500/25 bg-black/55 p-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="flex flex-wrap items-end gap-3">
          <label className="block">
            <span className="mb-1 block font-buahs93 text-xs text-cyan-200/70">
              PUBLISH
            </span>
            <select
              className={selectClassName}
              value={bulkPublish}
              onChange={(e) =>
                setBulkPublish(e.target.value as PublishStatus | "")
              }
              disabled={busy || selectedCount === 0}
            >
              <option value="">— leave unchanged —</option>
              {PUBLISH_STATUSES.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="mb-1 block font-buahs93 text-xs text-cyan-200/70">
              LAGALITY
            </span>
            <select
              className={selectClassName}
              value={bulkLagality}
              onChange={(e) => setBulkLagality(e.target.value)}
              disabled={busy || selectedCount === 0}
            >
              <option value="">— leave unchanged —</option>
              {LAGALITY_OPTIONS.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
          </label>

          <Button
            type="button"
            className={primaryActionClassName}
            disabled={busy || selectedCount === 0}
            onClick={() => void applyBulk()}
          >
            APPLY TO {selectedCount || 0}
          </Button>

          <Button
            type="button"
            className={dangerActionClassName}
            disabled={busy || selectedCount === 0}
            onClick={() => setDeleteOpen(true)}
          >
            DELETE {selectedCount || 0}
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            className={secondaryActionClassName}
            disabled={busy || pageIds.length === 0}
            onClick={togglePage}
          >
            {allPageSelected ? "CLEAR PAGE" : "SELECT PAGE"}
          </Button>
          <Button
            type="button"
            className={secondaryActionClassName}
            disabled={busy || total === 0}
            onClick={() => void selectAllMatching()}
          >
            {allMatchingSelected
              ? "CLEAR ALL"
              : `SELECT ALL ${total || 0}`}
          </Button>
          <Button
            type="button"
            className={secondaryActionClassName}
            disabled={busy || selectedCount === 0}
            onClick={clearSelection}
          >
            CLEAR SELECTION
          </Button>
          {selectedCount > 0 ? (
            <span className="font-mono text-[11px] text-cyan-200/70">
              {selectedCount} selected
              {selectedCount > pageIds.filter((id) => selectedIds.has(id)).length
                ? " (kept across pages)"
                : ""}
            </span>
          ) : null}
        </div>
      </div>

      {actionMessage ? (
        <p className="mb-3 font-mono text-xs text-cyan-200/80">{actionMessage}</p>
      ) : null}

      {status === "error" ? (
        <p className="mb-4 border border-red-500/40 bg-red-950/40 px-4 py-3 font-mono text-sm text-red-200">
          {errorText}
        </p>
      ) : null}

      <SearchPaginationBar
        variant="plain"
        className="mb-3"
        canPrev={canPrev}
        canNext={canNext}
        disabled={busy || status === "loading"}
        onPrev={() => setOffset((o) => Math.max(0, o - PAGE_SIZE))}
        onNext={() => setOffset((o) => o + PAGE_SIZE)}
      />

      <div className="overflow-x-auto border border-cyan-500/25 bg-black/55">
        <table className="w-full min-w-[44rem] border-collapse text-left">
          <thead>
            <tr className="border-b border-cyan-500/25 font-buahs93 text-xs tracking-wide text-cyan-300/80">
              <th className="w-10 px-3 py-2">
                <input
                  type="checkbox"
                  checked={allPageSelected}
                  ref={(node) => {
                    if (!node) return
                    node.indeterminate = somePageSelected && !allPageSelected
                  }}
                  onChange={togglePage}
                  disabled={pageIds.length === 0 || busy}
                  aria-label="Select all on page"
                />
              </th>
              <th className="px-2 py-2">CARD</th>
              <th className="px-2 py-2">SUPER TYPE</th>
              <th className="px-2 py-2">SET</th>
              <th className="px-2 py-2">PUBLISH</th>
              <th className="px-2 py-2">LAGALITY</th>
            </tr>
          </thead>
          <tbody>
            {status === "loading" && items.length === 0 ? (
              <tr>
                <td
                  colSpan={6}
                  className="px-4 py-10 text-center font-mono text-xs text-cyan-300/50"
                >
                  Loading catalogue…
                </td>
              </tr>
            ) : null}
            {status === "ready" && items.length === 0 ? (
              <tr>
                <td
                  colSpan={6}
                  className="px-4 py-10 text-center font-mono text-xs text-white/40"
                >
                  No cards match this search.
                </td>
              </tr>
            ) : null}
            {items.map((item) => {
              const art = cardGridUrl(item)
              const checked = selectedIds.has(item.id)
              const superTypes = item.super_types ?? []
              const superTypeLabel =
                superTypes.length === 0 ? "—" : superTypes.join(" · ")
              const banner = bannerForCard(item.id)
              return (
                <tr
                  key={item.id}
                  className={cn(
                    "border-b border-cyan-500/10",
                    checked ? "bg-cyan-500/10" : "hover:bg-cyan-500/5"
                  )}
                  onPointerEnter={() => markCardsSeen([item.id])}
                >
                  <td className="px-3 py-2 align-middle">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleOne(item.id)}
                      disabled={busy}
                      aria-label={`Select ${item.card_name}`}
                    />
                  </td>
                  <td className="px-2 py-2">
                    <button
                      type="button"
                      className="flex w-full items-center gap-3 text-left"
                      disabled={busy || detailLoading}
                      title={`View details for ${item.card_name}`}
                      onClick={() => void openDetail(item.id)}
                    >
                      {art ? (
                        <img
                          src={art}
                          alt=""
                          loading="lazy"
                          width={40}
                          height={56}
                          className="h-14 w-10 shrink-0 border border-cyan-500/25 object-cover"
                        />
                      ) : (
                        <span className="flex h-14 w-10 shrink-0 items-center justify-center border border-dashed border-cyan-500/20 bg-black/60 font-mono text-[8px] text-cyan-500/40">
                          N/A
                        </span>
                      )}
                      <div className="min-w-0">
                        <p className="truncate font-buahs93 text-sm text-white underline-offset-2 hover:underline">
                          {item.card_name}
                        </p>
                        {banner ? (
                          <CardChangeBanner
                            kind={banner}
                            className="relative left-0 top-0 mt-1 inline-block"
                          />
                        ) : null}
                        <p className="truncate font-mono text-[10px] text-cyan-400/55">
                          #{item.id}
                          {item.is_deprecated ? " · deprecated" : ""}
                          {" · "}
                          {item.rarity}
                        </p>
                      </div>
                    </button>
                  </td>
                  <td className="px-2 py-2 font-mono text-xs text-cyan-100/80">
                    {superTypeLabel}
                  </td>
                  <td className="px-2 py-2 font-mono text-xs text-white/60">
                    {item.card_set_name}
                  </td>
                  <td
                    className={cn(
                      "px-2 py-2 font-mono text-xs",
                      publishTone(item.published)
                    )}
                  >
                    {item.published}
                  </td>
                  <td className="px-2 py-2 font-mono text-xs text-cyan-100/80">
                    {item.lagality}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      <SearchPaginationBar
        variant="plain"
        className="mt-4"
        canPrev={canPrev}
        canNext={canNext}
        disabled={busy || status === "loading"}
        onPrev={() => setOffset((o) => Math.max(0, o - PAGE_SIZE))}
        onNext={() => setOffset((o) => o + PAGE_SIZE)}
      />

      <CardDetailOverlay
        card={
          detail
            ? {
                ...detail,
                metaLine: `#${detail.id} · ${detail.published} · ${detail.lagality}${
                  detail.is_deprecated ? " · deprecated" : ""
                }`,
              }
            : null
        }
        change={detailChange}
        onClose={() => {
          setDetail(null)
          setDetailChange(null)
        }}
      />

      <ConfirmDialog
        open={deleteOpen}
        title={
          selectedCount === 1
            ? "Delete this card?"
            : `Delete ${selectedCount} cards?`
        }
        description={deleteDescription}
        confirmLabel={selectedCount === 1 ? "Delete card" : "Delete cards"}
        cancelLabel="Keep cards"
        tone="danger"
        busy={busy}
        onCancel={() => {
          if (!busy) setDeleteOpen(false)
        }}
        onConfirm={() => {
          void performDelete()
        }}
      />
    </AdminPageShell>
  )
}
