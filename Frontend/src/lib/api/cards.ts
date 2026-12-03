/**
 * Card catalog API (search / library browse / lookup).
 * Pass an auth token when available so admin / subscriber JWTs unlock
 * unpublished or preview cards (server-side publish gate).
 *
 * Receive-model map (keep this small):
 * - CardSummary — shared catalogue projection (THE receive core)
 * - CardLibraryItem — summary + set/rarity/text for library/admin
 * - CardDetail — Pick<> of summary for deck-builder lookups (not a parallel schema)
 * - CardSearchHit — intentionally slim autocomplete row
 * Playtester PlayingCardInstance stays separate (runtime instance, not catalogue).
 */

import { apiBaseUrl, authHeaders, readJsonOrThrow,
  apiFetch,
} from "@/lib/api/client"

/** Slim search/autocomplete row — not a second full card schema. */
export type CardSearchHit = {
  id: number
  card_name: string
  card_set_name: string
  rarity: string
  card_art_path: string | null
  card_thumbnail_path?: string | null
  card_grid_path?: string | null
  card_art_version?: number | null
}

/**
 * Shared catalogue projection — nested under deck entries, base of library rows.
 * Keep aligned with Backend ``app.cards.schemas.CardSummary``.
 */
export type CardSummary = {
  id: number
  card_name: string
  card_art_path: string | null
  card_thumbnail_path?: string | null
  /** Small WebP grid face for library / deck tiles. */
  card_grid_path?: string | null
  /** Illustration-only WebP (no card frame). */
  card_art_webp_path?: string | null
  /** Epoch seconds — changes when card art is re-uploaded. */
  card_art_version?: number | null
  invoke_cost?: number
  /**
   * When false, UI leaves invoke-cost blank (list icons / detail INVOKE COST).
   * Stored cost values may still exist for filters / play rules.
   */
  has_invoke_cost?: boolean
  /** Invoke-cost icon tokens (LIF, MET, GEN2, …). */
  cost?: string[]
  /** Printed threat level (TLV). */
  threat_level?: string
  types_line?: string
  super_types?: string[]
  sub_types?: string[]
  is_pilot?: boolean
  is_augment?: boolean
  /** When true, UI shows printed threat level (TLV). */
  has_tlv?: boolean
  /** Pilot opening hand size (0 on non-pilots). */
  hand_size?: number
  /** Starting stockpile resource counts printed on the pilot. */
  ram_capacity?: number
  power_capacity?: number
  metal_capacity?: number
  spirit_capacity?: number
  steel_capacity?: number
  time_capacity?: number
  /** Starting life total on pilots (not a resource token). */
  lif_capacity?: number
  /** Printed keyword abilities (Blitz, Stealth, and the rest). */
  keywords?: string[]
}

/**
 * Fields deck builder needs from GET /cards/:id.
 * Derived from CardSummary — do not grow a parallel hand-written struct.
 */
export type CardDetail = Required<
  Pick<
    CardSummary,
    | "id"
    | "card_name"
    | "is_pilot"
    | "is_augment"
    | "card_art_path"
    | "super_types"
    | "sub_types"
    | "types_line"
  >
>

/** Library browse row = shared summary + set/rarity/text metadata. */
export type CardLibraryItem = CardSummary & {
  card_set_name: string
  rarity: string
  description: string
  keywords: string[]
  show_help_text: boolean
  /** Library always returns these; tighten vs optional CardSummary fields. */
  invoke_cost: number
  has_invoke_cost: boolean
  has_tlv: boolean
  cost: string[]
  super_types: string[]
  sub_types: string[]
  types_line: string
  threat_level: string
  /** publish_cards.published — "preview" drives the PREVIEW ribbon. */
  published?: string | null
  /** Illustration-only WebP (no card frame). */
  card_art_webp_path?: string | null
}

/** Slim library grid row — detail loads via fetchCatalogueCard. */
export type CardLibraryTile = {
  id: number
  card_name: string
  card_grid_path?: string | null
  card_art_version?: number | null
  published?: string | null
}

export type CardLibraryResponse = {
  items: CardLibraryItem[]
  total: number
  limit: number
  offset: number
}

export type CardLibraryTilesResponse = {
  items: CardLibraryTile[]
  total: number
  limit: number
  offset: number
}

export type CardLibraryFacets = {
  colors: string[]
  super_types: string[]
  sub_types: string[]
  types_lines: string[]
  invoke_cost_min: number
  invoke_cost_max: number
}

export type CardLibrarySortMode =
  | "name"
  | "name_desc"
  | "invoke"
  | "invoke_desc"
  | "relevance"

export type CardLibraryQuery = {
  q?: string
  description?: string
  invokeCostMin?: number | null
  invokeCostMax?: number | null
  colors?: string[]
  typesLine?: string
  superType?: string
  subType?: string
  /**
   * Card finishes (`card_printing`). Multi-select is OR on the server.
   * Use ids: standard | full_art | alt_art | alt_art_bordered |
   * alt_art_stamped (or numeric codes 1/4/7/8/10).
   */
  printings?: string[]
  /** Result order: A–Z, Z–A, invoke ↑/↓, or name-search relevance. */
  sort?: CardLibrarySortMode
  limit?: number
  offset?: number
  /** Playtest room code — seated Resource fetches can see unpublished pip tokens. */
  room?: string | null
}

export async function searchCards(
  query: string,
  limit = 12,
  token?: string | null
): Promise<CardSearchHit[]> {
  const q = query.trim()
  if (!q) return []

  const url = new URL(`${apiBaseUrl()}/cards/search`)
  url.searchParams.set("q", q)
  url.searchParams.set("limit", String(limit))

  const response = await apiFetch(url, { headers: authHeaders(token) })
  return readJsonOrThrow<CardSearchHit[]>(response, "card_search_failed")
}

function applyCardLibraryQueryParams(
  url: URL,
  query: CardLibraryQuery
): void {
  const q = query.q?.trim()
  if (q) url.searchParams.set("q", q)
  const description = query.description?.trim()
  if (description) {
    url.searchParams.set("description", description)
  }
  if (query.invokeCostMin != null) {
    url.searchParams.set(
      "invoke_cost_min",
      String(query.invokeCostMin)
    )
  }
  if (query.invokeCostMax != null) {
    url.searchParams.set(
      "invoke_cost_max",
      String(query.invokeCostMax)
    )
  }
  for (const color of query.colors ?? []) {
    const colorToken = color.trim()
    if (colorToken) url.searchParams.append("color", colorToken)
  }
  const typesLine = query.typesLine?.trim()
  if (typesLine) url.searchParams.set("types_line", typesLine)
  const superType = query.superType?.trim()
  if (superType) url.searchParams.set("super_type", superType)
  const subType = query.subType?.trim()
  if (subType) url.searchParams.set("sub_type", subType)
  for (const printing of query.printings ?? []) {
    const printingToken = printing.trim()
    if (printingToken) {
      url.searchParams.append("card_printing", printingToken)
    }
  }
  if (query.sort) url.searchParams.set("sort", query.sort)
  const room = query.room?.trim()
  if (room) url.searchParams.set("room", room)
  url.searchParams.set("limit", String(query.limit ?? 48))
  url.searchParams.set("offset", String(query.offset ?? 0))
}

/** Full catalogue browse with filters; name (`q`) uses the same ranking as search. */
export async function fetchCardLibrary(
  query: CardLibraryQuery = {},
  token?: string | null
): Promise<CardLibraryResponse> {
  const url = new URL(`${apiBaseUrl()}/cards/library`)
  applyCardLibraryQueryParams(url, query)
  const response = await apiFetch(url, { headers: authHeaders(token) })
  return readJsonOrThrow<CardLibraryResponse>(
    response,
    "card_library_failed"
  )
}

/** Slim grid browse — id + WebP + preview flag only. */
export async function fetchCardLibraryTiles(
  query: CardLibraryQuery = {},
  token?: string | null
): Promise<CardLibraryTilesResponse> {
  const url = new URL(`${apiBaseUrl()}/cards/library/tiles`)
  applyCardLibraryQueryParams(url, query)
  const response = await apiFetch(url, { headers: authHeaders(token) })
  return readJsonOrThrow<CardLibraryTilesResponse>(
    response,
    "card_library_tiles_failed"
  )
}

export async function fetchCardFacets(
  token?: string | null
): Promise<CardLibraryFacets> {
  const response = await apiFetch(`${apiBaseUrl()}/cards/facets`, {
    headers: authHeaders(token),
  })
  return readJsonOrThrow<CardLibraryFacets>(response, "card_facets_failed")
}

/** Card-by-id payload uses serialization alias `ID`. */
export async function fetchCardById(
  cardId: number,
  token?: string | null
): Promise<CardDetail> {
  const response = await apiFetch(`${apiBaseUrl()}/cards/${cardId}`, {
    headers: authHeaders(token),
  })
  const raw = await readJsonOrThrow<{
    ID?: number
    id?: number
    card_name: string
    is_pilot: boolean
    is_augment: boolean
    card_art_path: string | null
    super_types?: string[] | null
    sub_types?: string[] | null
    types_line?: string | null
  }>(response, "card_fetch_failed")

  const id = raw.ID ?? raw.id
  if (id == null) throw new Error("card_fetch_failed")

  return {
    id,
    card_name: raw.card_name,
    is_pilot: Boolean(raw.is_pilot),
    is_augment: Boolean(raw.is_augment),
    card_art_path: raw.card_art_path,
    super_types: Array.isArray(raw.super_types)
      ? raw.super_types.map(String)
      : [],
    sub_types: Array.isArray(raw.sub_types)
      ? raw.sub_types.map(String)
      : [],
    types_line: typeof raw.types_line === "string" ? raw.types_line : "",
  }
}

function asStringList(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.map((item) => String(item))
}

function asNumber(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value
  }
  const parsed = Number(value)
  if (Number.isFinite(parsed)) return parsed
  return 0
}

/**
 * Full catalogue row for the card-detail overlay.
 * GET /cards/:id uses alias `ID` and illustration art as card_art_path.
 */
export async function fetchCatalogueCard(
  cardId: number,
  token?: string | null
): Promise<CardLibraryItem> {
  if (cardId <= 0) {
    throw new Error("card_fetch_failed")
  }
  const response = await apiFetch(`${apiBaseUrl()}/cards/${cardId}`, {
    headers: authHeaders(token),
  })
  const raw = await readJsonOrThrow<Record<string, unknown>>(
    response,
    "card_fetch_failed"
  )
  const idRaw = raw.ID ?? raw.id
  const id = asNumber(idRaw)
  if (id <= 0) {
    throw new Error("card_fetch_failed")
  }
  const cost = asStringList(raw.cost)
  const invokeCost = asNumber(raw.invoke_cost)
  return {
    id,
    card_name: String(raw.card_name ?? `Card #${id}`),
    card_art_path:
      typeof raw.card_art_path === "string" ? raw.card_art_path : null,
    card_thumbnail_path:
      typeof raw.card_thumbnail_path === "string"
        ? raw.card_thumbnail_path
        : null,
    card_grid_path:
      typeof raw.card_grid_path === "string"
        ? raw.card_grid_path
        : null,
    card_art_webp_path:
      typeof raw.card_art_webp_path === "string"
        ? raw.card_art_webp_path
        : null,
    card_art_version:
      typeof raw.card_art_version === "number"
        ? raw.card_art_version
        : asNumber(raw.card_art_version) || undefined,
    card_set_name: String(raw.card_set_name ?? ""),
    rarity: String(raw.rarity ?? ""),
    description: String(raw.description ?? ""),
    keywords: asStringList(raw.keywords),
    show_help_text: raw.show_help_text !== false,
    invoke_cost: invokeCost,
    has_invoke_cost: Boolean(raw.has_invoke_cost),
    has_tlv: Boolean(raw.has_tlv),
    cost,
    super_types: asStringList(raw.super_types),
    sub_types: asStringList(raw.sub_types),
    types_line: String(raw.types_line ?? ""),
    threat_level: String(raw.threat_level ?? "0"),
    is_pilot: Boolean(raw.is_pilot),
    is_augment: Boolean(raw.is_augment),
    hand_size: asNumber(raw.hand_size),
    ram_capacity: asNumber(raw.ram_capacity),
    power_capacity: asNumber(raw.power_capacity),
    metal_capacity: asNumber(raw.metal_capacity),
    spirit_capacity: asNumber(raw.spirit_capacity),
    steel_capacity: asNumber(raw.steel_capacity),
    time_capacity: asNumber(raw.time_capacity),
    lif_capacity: asNumber(raw.lif_capacity),
  }
}
