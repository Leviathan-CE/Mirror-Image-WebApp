/**
 * Build a letter-size print-and-play PDF from deck card art.
 *
 * Optional duplex: each face sheet is followed by a mirrored back sheet
 * (pass `cardBackUrl` — free public back for users, or staff premium).
 *
 * Faces use grid WebP (~1000px). All embeds are print-DPI JPEGs so
 * jsPDF stays light; the UI yields between stamps so the bar can paint.
 */

import { jsPDF } from "jspdf"

import {
  PRINTOUT_COLS,
  PRINTOUT_GAP_MM,
  PRINTOUT_MARGIN_DEFAULT_MM,
  PRINTOUT_PAGE_H_MM,
  PRINTOUT_PAGE_W_MM,
  PRINTOUT_PER_PAGE,
  computePrintoutGridLayout,
  duplexBackIndex,
  resolvePrintoutFileName,
  type DeckPrintoutPhase,
  type DeckPrintoutProgress,
  type DeckPrintoutSlot,
  type PrintoutGridLayout,
} from "@/components/decks/deckPrintout.logic"
import { cardGridUrl } from "@/lib/api/decks"

/** Home-print density — ~1000px source WebP stamped at this DPI. */
export const PRINTOUT_DPI = 150
const PRINT_JPEG_QUALITY = 0.82

export type DeckPrintoutPdfResult = {
  missingArt: number
  fileName: string
}

export type { DeckPrintoutPhase, DeckPrintoutProgress }

export type DeckPrintoutProgressHandler = (
  progress: DeckPrintoutProgress
) => void

function reportProgress(
  onProgress: DeckPrintoutProgressHandler | undefined,
  done: number,
  total: number,
  phase: DeckPrintoutPhase
) {
  if (!onProgress) return
  onProgress({ done, total, phase })
}

async function yieldToUi() {
  await new Promise<void>((resolve) => {
    requestAnimationFrame(() => resolve())
  })
}

export function printPixelSize(
  cardWmm: number,
  cardHmm: number,
  dpi = PRINTOUT_DPI
): { w: number; h: number } {
  const w = Math.max(1, Math.round((cardWmm / 25.4) * dpi))
  const h = Math.max(1, Math.round((cardHmm / 25.4) * dpi))
  return { w, h }
}

function slotPosition(
  layout: PrintoutGridLayout,
  indexOnPage: number
): { x: number; y: number } {
  const col = indexOnPage % PRINTOUT_COLS
  const row = Math.floor(indexOnPage / PRINTOUT_COLS)
  return {
    x: layout.originX + col * (layout.cardW + PRINTOUT_GAP_MM),
    y: layout.originY + row * (layout.cardH + PRINTOUT_GAP_MM),
  }
}

function drawCardBorder(
  doc: jsPDF,
  x: number,
  y: number,
  w: number,
  h: number
) {
  doc.setDrawColor(200, 200, 200)
  doc.setLineWidth(0.1)
  doc.rect(x, y, w, h)
}

function drawPlaceholder(
  doc: jsPDF,
  x: number,
  y: number,
  w: number,
  h: number,
  label: string
) {
  doc.setDrawColor(120, 120, 120)
  doc.setLineWidth(0.2)
  doc.rect(x, y, w, h)
  doc.setFont("helvetica", "normal")
  doc.setFontSize(8)
  doc.setTextColor(40, 40, 40)
  const lines = doc.splitTextToSize(label, w - 4)
  doc.text(lines, x + 2, y + 6)
}

async function loadImageDataUrl(url: string): Promise<string | null> {
  try {
    const response = await fetch(url)
    if (!response.ok) return null
    const blob = await response.blob()
    return await new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result))
      reader.onerror = () => reject(reader.error)
      reader.readAsDataURL(blob)
    })
  } catch {
    return null
  }
}

function loadHtmlImage(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error("image_decode_failed"))
    image.src = dataUrl
  })
}

/** Fit source into print pixels and re-encode as JPEG for jsPDF. */
async function toPrintJpeg(
  dataUrl: string,
  widthPx: number,
  heightPx: number,
  quality = PRINT_JPEG_QUALITY
): Promise<string | null> {
  try {
    const image = await loadHtmlImage(dataUrl)
    const canvas = document.createElement("canvas")
    canvas.width = widthPx
    canvas.height = heightPx
    const context = canvas.getContext("2d")
    if (!context) return null
    context.fillStyle = "#000000"
    context.fillRect(0, 0, widthPx, heightPx)
    context.drawImage(image, 0, 0, widthPx, heightPx)
    return canvas.toDataURL("image/jpeg", quality)
  } catch {
    return null
  }
}

async function loadPrintImageCached(
  url: string,
  cache: Map<string, string | null>,
  widthPx: number,
  heightPx: number
): Promise<string | null> {
  if (cache.has(url)) {
    return cache.get(url) ?? null
  }
  const raw = await loadImageDataUrl(url)
  if (!raw) {
    cache.set(url, null)
    return null
  }
  const jpeg = await toPrintJpeg(raw, widthPx, heightPx)
  cache.set(url, jpeg)
  return jpeg
}

export async function generateDeckPrintoutPdf(opts: {
  deckName: string
  slots: DeckPrintoutSlot[]
  /**
   * When set and `includeBacks` is true, append duplex back sheets.
   * When omitted, faces only.
   */
  cardBackUrl?: string | null
  includeBacks?: boolean
  marginMm?: number
  fileName?: string
  /** Face / back stamps + final save step. */
  onProgress?: DeckPrintoutProgressHandler
}): Promise<DeckPrintoutPdfResult> {
  const { deckName, slots, cardBackUrl } = opts
  const includeBacks = opts.includeBacks ?? Boolean(cardBackUrl)
  const layout = computePrintoutGridLayout(
    opts.marginMm ?? PRINTOUT_MARGIN_DEFAULT_MM
  )
  const fileName = resolvePrintoutFileName(opts.fileName, deckName)
  const doc = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: [PRINTOUT_PAGE_W_MM, PRINTOUT_PAGE_H_MM],
  })
  const printPx = printPixelSize(layout.cardW, layout.cardH)

  if (slots.length === 0) {
    reportProgress(opts.onProgress, 0, 0, "saving")
    doc.save(fileName)
    return { missingArt: 0, fileName }
  }

  const stampSteps = includeBacks
    ? slots.length * 2
    : slots.length
  const totalSteps = stampSteps + 1
  let doneSteps = 0
  reportProgress(opts.onProgress, doneSteps, totalSteps, "faces")

  const imageCache = new Map<string, string | null>()
  const backDataUrl =
    includeBacks && cardBackUrl
      ? await loadPrintImageCached(
          cardBackUrl,
          imageCache,
          printPx.w,
          printPx.h
        )
      : null
  let missingArt = 0

  try {
    for (
      let pageStart = 0;
      pageStart < slots.length;
      pageStart += PRINTOUT_PER_PAGE
    ) {
      if (pageStart > 0) doc.addPage()

      const pageSlots = slots.slice(
        pageStart,
        pageStart + PRINTOUT_PER_PAGE
      )

      for (let i = 0; i < pageSlots.length; i++) {
        const slot = pageSlots[i]!
        const { x, y } = slotPosition(layout, i)
        const artUrl = cardGridUrl(slot)
        let drawn = false

        if (artUrl) {
          const dataUrl = await loadPrintImageCached(
            artUrl,
            imageCache,
            printPx.w,
            printPx.h
          )
          if (dataUrl) {
            doc.addImage(
              dataUrl,
              "JPEG",
              x,
              y,
              layout.cardW,
              layout.cardH
            )
            drawn = true
          }
        }

        if (!drawn) {
          missingArt += 1
          drawPlaceholder(
            doc,
            x,
            y,
            layout.cardW,
            layout.cardH,
            slot.card_name
          )
        }

        drawCardBorder(doc, x, y, layout.cardW, layout.cardH)
        doneSteps += 1
        reportProgress(
          opts.onProgress,
          doneSteps,
          totalSteps,
          "faces"
        )
        await yieldToUi()
      }

      if (!includeBacks) continue

      doc.addPage()
      for (let i = 0; i < pageSlots.length; i++) {
        const { x, y } = slotPosition(
          layout,
          duplexBackIndex(i, PRINTOUT_COLS)
        )
        if (backDataUrl) {
          doc.addImage(
            backDataUrl,
            "JPEG",
            x,
            y,
            layout.cardW,
            layout.cardH
          )
        } else {
          drawPlaceholder(
            doc,
            x,
            y,
            layout.cardW,
            layout.cardH,
            "Card back"
          )
        }
        drawCardBorder(doc, x, y, layout.cardW, layout.cardH)
        doneSteps += 1
        reportProgress(
          opts.onProgress,
          doneSteps,
          totalSteps,
          "backs"
        )
        await yieldToUi()
      }
    }

    reportProgress(
      opts.onProgress,
      doneSteps,
      totalSteps,
      "saving"
    )
    await yieldToUi()
    doc.save(fileName)
    doneSteps = totalSteps
    reportProgress(
      opts.onProgress,
      doneSteps,
      totalSteps,
      "saving"
    )
    return { missingArt, fileName }
  } finally {
    imageCache.clear()
  }
}
