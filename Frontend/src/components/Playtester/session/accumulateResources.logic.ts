/**
 * Accumulate Resources — parse invoke-cost icons into gainable pips,
 * map solid colours to Resource Token catalog cards.
 *
 * Token identity = super type Resource + invoke-cost colour pips (`cost`),
 * not card name. Name matching caused false hits (e.g. Spirit Wire for LIF).
 */

import type { CardLibraryItem } from "@/lib/api/cards"
import {
  LOCAL_SEAT,
  type PlayerSlot,
  type PlayingCardInstance,
} from "@/components/Playtester/types"

export const RESOURCE_COLORS = [
  "LIF",
  "MET",
  "POW",
  "RAM",
  "TIM",
  "STL",
] as const

export type ResourceColor = (typeof RESOURCE_COLORS)[number]

/** Max coloured invoke-cost pips gainable from one Accumulate action (rule 602.1). */
export const ACCUMULATE_MAX_PIPS = 2

export type GainablePip =
  | { kind: "solid"; token: string; color: ResourceColor }
  | { kind: "hybrid"; token: string; colors: [ResourceColor, ResourceColor] }
  | { kind: "multi"; token: string }

const SOLID = new Set<string>(RESOURCE_COLORS)

function isGeneric(token: string): boolean {
  const key = token.trim().toUpperCase()
  return key === "GEN" || /^GEN\d+$/.test(key) || key === "GENX"
}

function asSolid(part: string): ResourceColor | null {
  const key = part.trim().toUpperCase()
  return SOLID.has(key) ? (key as ResourceColor) : null
}

function cardIsResource(item: CardLibraryItem): boolean {
  const supers = (item.super_types ?? []).map((t) =>
    String(t).trim().toLowerCase()
  )
  const typesLine = String(item.types_line ?? "").toLowerCase()
  return supers.includes("resource") || typesLine.includes("resource")
}

function costTokens(item: CardLibraryItem): string[] {
  return (item.cost ?? []).map((t) => String(t).trim().toUpperCase())
}

/** Solid colour pips on the card (GEN / MULTI stripped). */
function solidCostColors(item: CardLibraryItem): ResourceColor[] {
  const out: ResourceColor[] = []
  for (const raw of costTokens(item)) {
    if (isGeneric(raw) || raw === "MULTI") continue
    const solid = asSolid(raw)
    if (solid) {
      out.push(solid)
      continue
    }
    if (raw.includes("-")) {
      for (const part of raw.split("-")) {
        const c = asSolid(part)
        if (c) out.push(c)
      }
    }
  }
  return out
}

function isSoleGenericResource(item: CardLibraryItem): boolean {
  const tokens = costTokens(item)
  return tokens.length > 0 && tokens.every(isGeneric)
}

/**
 * Turn one invoke-cost icon into a gainable pip.
 * Bare GEN is steel (STL); numbered GEN / GENX stay non-gainable.
 */
export function classifyCostToken(raw: string): GainablePip | null {
  const token = raw.trim().toUpperCase()
  if (!token) return null
  // Unity: bare GEN = steel pip (same as icon map). Catalog Steel still uses GEN.
  if (token === "GEN") {
    return { kind: "solid", token, color: "STL" }
  }
  if (isGeneric(token)) return null
  if (token === "MULTI") return { kind: "multi", token }
  if (SOLID.has(token)) {
    return { kind: "solid", token, color: token as ResourceColor }
  }
  if (token.includes("-")) {
    const parts = token
      .split("-")
      .map((p) => asSolid(p))
      .filter(Boolean) as ResourceColor[]
    const unique = [...new Set(parts)]
    if (unique.length === 2) {
      return { kind: "hybrid", token, colors: [unique[0]!, unique[1]!] }
    }
    if (unique.length === 1) {
      return { kind: "solid", token, color: unique[0]! }
    }
  }
  return null
}

export function extractGainablePips(
  cost: string[] | undefined | null
): GainablePip[] {
  if (!cost?.length) return []
  const out: GainablePip[] = []
  for (const raw of cost) {
    const pip = classifyCostToken(String(raw))
    if (pip) out.push(pip)
  }
  return out
}

function solidPipColors(pips: GainablePip[]): ResourceColor[] | null {
  if (pips.length === 0 || pips.some((p) => p.kind !== "solid")) return null
  return pips.map(
    (p) => (p as Extract<GainablePip, { kind: "solid" }>).color
  )
}

/**
 * Skip the chooser when the gained colours cannot change:
 * - all solid and count ≤ ACCUMULATE_MAX_PIPS (take them all), or
 * - all solid and the same colour (take ACCUMULATE_MAX_PIPS of that colour).
 */
export function canAutoResolvePips(pips: GainablePip[]): boolean {
  const colors = solidPipColors(pips)
  if (!colors) return false
  if (colors.length <= ACCUMULATE_MAX_PIPS) return true
  return new Set(colors).size === 1
}

export function autoResolveColors(pips: GainablePip[]): ResourceColor[] {
  return pips
    .filter(
      (p): p is Extract<GainablePip, { kind: "solid" }> => p.kind === "solid"
    )
    .map((p) => p.color)
    .slice(0, ACCUMULATE_MAX_PIPS)
}

/**
 * Find the Resource token whose invoke-cost colour matches `color`.
 *
 * Rules:
 * 1. Must be super type Resource
 * 2. Prefer exact single solid pip === colour (e.g. cost: ["LIF"])
 * 3. Else Resource whose solid pips include the colour
 * 4. STL only: Resource whose cost is only GEN (catalogue Steel)
 */
export function findResourceTokenByCost(
  items: CardLibraryItem[],
  color: ResourceColor
): CardLibraryItem | null {
  const resources = items.filter(cardIsResource)

  const exact = resources.find((item) => {
    const solids = solidCostColors(item)
    return solids.length === 1 && solids[0] === color
  })
  if (exact) return exact

  const loose = resources.find((item) => solidCostColors(item).includes(color))
  if (loose) return loose

  if (color === "STL") {
    return resources.find(isSoleGenericResource) ?? null
  }

  return null
}

/**
 * Build colour → Resource Token catalog card from Resource + invoke cost.
 */
export function buildResourceTokenMap(
  items: CardLibraryItem[]
): Map<ResourceColor, CardLibraryItem> {
  const map = new Map<ResourceColor, CardLibraryItem>()
  for (const color of RESOURCE_COLORS) {
    const card = findResourceTokenByCost(items, color)
    if (card) map.set(color, card)
  }
  return map
}

/** One library page of Resource tokens. */
export const RESOURCE_LIBRARY_PAGE_SIZE = 200
const RESOURCE_LIBRARY_MAX_PAGES = 25

export function catalogueCoversColors(
  map: Map<ResourceColor, unknown>,
  needed: readonly ResourceColor[]
): boolean {
  for (const color of needed) {
    if (!map.has(color)) return false
  }
  return true
}

export type ResourceLibraryPage = {
  items: CardLibraryItem[]
  total: number
}

function mergeLibraryItems(
  into: Map<number, CardLibraryItem>,
  items: CardLibraryItem[]
) {
  for (const item of items) into.set(item.id, item)
}

/**
 * Page Resource catalogue until `needed` colours are in the token map,
 * or the catalogue is exhausted. Optional TIM pip shortcut is identity
 * (`colors=TIM`), never a card name.
 */
export async function collectResourceCatalogue(args: {
  needed: readonly ResourceColor[]
  pageSize?: number
  fetchPage: (offset: number, limit: number) => Promise<ResourceLibraryPage>
  fetchTimShortcut?: () => Promise<{ items: CardLibraryItem[] }>
}): Promise<{
  tokens: CardLibraryItem[]
  exhausted: boolean
  covered: boolean
}> {
  const pageSize = args.pageSize ?? RESOURCE_LIBRARY_PAGE_SIZE
  const byId = new Map<number, CardLibraryItem>()

  const [first, shortcut] = await Promise.all([
    args.fetchPage(0, pageSize),
    args.fetchTimShortcut?.() ?? Promise.resolve({ items: [] }),
  ])
  mergeLibraryItems(byId, first.items)
  mergeLibraryItems(byId, shortcut.items)

  let offset = first.items.length
  const total = Math.max(0, Number(first.total) || 0)
  let pages = 1

  while (true) {
    const map = buildResourceTokenMap([...byId.values()])
    const covered = catalogueCoversColors(map, args.needed)
    const exhausted =
      first.items.length === 0 ||
      total === 0 ||
      offset >= total ||
      pages >= RESOURCE_LIBRARY_MAX_PAGES
    if (covered || exhausted) {
      return { tokens: [...byId.values()], exhausted, covered }
    }

    const page = await args.fetchPage(offset, pageSize)
    pages += 1
    if (page.items.length === 0) {
      const finalMap = buildResourceTokenMap([...byId.values()])
      return {
        tokens: [...byId.values()],
        exhausted: true,
        covered: catalogueCoversColors(finalMap, args.needed),
      }
    }
    mergeLibraryItems(byId, page.items)
    offset += page.items.length
  }
}

export function spawnResourceTokenInstance(
  template: CardLibraryItem,
  x: number | undefined,
  y: number | undefined,
  seq: number,
  owner: PlayerSlot = LOCAL_SEAT
): PlayingCardInstance {
  return {
    // Owner must be in the id — both seats spawn the same template/seq in one
    // deal tick, and Date.now() alone collides (P2P “extra” resources one side).
    instanceId: `${owner}-resource-${template.id}-${seq}`,
    cardId: template.id,
    owner,
    name: template.card_name,
    artPath:
      template.card_grid_path
      ?? template.card_thumbnail_path
      ?? template.card_art_path,
    artVersion: template.card_art_version ?? null,
    cost: Array.isArray(template.cost) ? template.cost.map(String) : [],
    zone: "stockpile",
    x,
    y,
    expended: false,
    selected: false,
    isToken: true,
  }
}
