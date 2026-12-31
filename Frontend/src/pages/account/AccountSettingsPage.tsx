/**
 * Account / Settings — deck and library defaults stored on the user.
 */

import { useEffect, useState } from "react"

import { useAuth } from "@/app/providers/AuthProvider"
import { useUserPreferences } from "@/app/providers/PreferencesProvider"
import { sharedImages } from "@/assets"
import { nextNewSectionName } from "@/components/decks/deck.logic"
import { DeckCardSortControls } from "@/components/decks/DeckCardSortControls"
import { DeckCardViewControls } from "@/components/decks/DeckCardViewControls"
import { GlitchFx } from "@/components/effects/GlitchFx"
import { PrivacyNotice } from "@/components/legal/PrivacyNotice"
import { exportAccountRequest } from "@/lib/api/auth"
import { fetchCardFacets } from "@/lib/api/cards"
import { PRIVACY_CONTACT_EMAIL } from "@/lib/privacy"
import { ChangePasswordPanel } from "@/pages/account/ChangePasswordPanel"
import { DeleteAccountPanel } from "@/pages/account/DeleteAccountPanel"
import {
  BROWSE_WIDTH_MAX,
  BROWSE_WIDTH_MIN,
  LIBRARY_PAGE_SIZES,
  LIBRARY_SORT_OPTIONS,
  PREVIEW_PX_MAX,
  PREVIEW_PX_MIN,
  SECTION_COUNT_MAX,
  SECTION_COUNT_MIN,
  SECTION_NAME_MAX,
  clampBrowseWidth,
  clampPreviewPx,
  isLibraryPageSize,
  isLibrarySortMode,
  normalizeUserPreferences,
  type UserPreferences,
} from "@/lib/userPreferences.logic"

type SectionRow = { name: string; types: string[] }

function rowsFromPrefs(prefs: UserPreferences): SectionRow[] {
  return prefs.deck_start_sections.map((name) => ({
    name,
    types: prefs.deck_section_types[name.trim().toLowerCase()] ?? [],
  }))
}

function typeChoicesFrom(superTypes: string[], subTypes: string[]): string[] {
  const seen = new Set<string>()
  const choices: string[] = []
  for (const name of [...superTypes, ...subTypes]) {
    const key = name.trim().toLowerCase()
    if (key === "" || seen.has(key)) continue
    seen.add(key)
    choices.push(name.trim())
  }
  choices.sort((left, right) => left.localeCompare(right))
  return choices
}

function DataExportPanel() {
  const [busy, setBusy] = useState(false)
  const [errorText, setErrorText] = useState("")

  async function onExport() {
    if (busy) return
    setBusy(true)
    setErrorText("")
    try {
      const data = await exportAccountRequest()
      const blob = new Blob(
        [JSON.stringify(data, null, 2)],
        { type: "application/json" }
      )
      const url = URL.createObjectURL(blob)
      const link = document.createElement("a")
      link.href = url
      link.download = "mirror-image-account.json"
      link.click()
      URL.revokeObjectURL(url)
    } catch {
      setErrorText(
        "Could not download your data. Email "
        + PRIVACY_CONTACT_EMAIL
        + "."
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="mb-6 border border-cyan-500/25 bg-black/50 p-5">
      <h2 className="font-buahs93 text-sm tracking-wide text-cyan-100">
        YOUR DATA
      </h2>
      <p className="mt-1 font-mono text-[11px] leading-relaxed text-cyan-100/55">
        Download the profile, preferences, linked sign-in providers, and
        subscription status this site stores. Card numbers are not included.
        To ask a question, email {PRIVACY_CONTACT_EMAIL}.
      </p>
      <div className="mt-3">
        <PrivacyNotice />
      </div>
      <div className="mt-4">
        <GlitchFx
          type="button"
          label={busy ? "PREPARING…" : "DOWNLOAD MY DATA"}
          disabled={busy}
          onClick={() => void onExport()}
        />
      </div>
      {errorText ? (
        <p className="mt-3 font-mono text-xs text-red-300" role="alert">
          {errorText}
        </p>
      ) : null}
    </section>
  )
}

const fieldClassName =
  "font-buahs93 h-8 rounded-none border border-cyan-500/30 bg-black/80 px-2 text-xs tracking-wide text-cyan-100 outline-none hover:border-cyan-400/50 focus-visible:border-cyan-400"

export function AccountSettingsPage() {
  const { user, token } = useAuth()
  const { prefs, patchPrefs } = useUserPreferences()
  const [sectionDraft, setSectionDraft] = useState<SectionRow[]>(() =>
    rowsFromPrefs(prefs)
  )
  const [typeChoices, setTypeChoices] = useState<string[]>([])

  useEffect(() => {
    setSectionDraft(rowsFromPrefs(prefs))
  }, [prefs])

  useEffect(() => {
    let gone = false
    void fetchCardFacets(token)
      .then((facets) => {
        if (gone) return
        setTypeChoices(
          typeChoicesFrom(facets.super_types, facets.sub_types)
        )
      })
      .catch(() => {
        if (!gone) setTypeChoices([])
      })
    return () => {
      gone = true
    }
  }, [token])

  function patchSettings(patch: Parameters<typeof patchPrefs>[0]) {
    patchPrefs(patch, { syncToServer: true })
  }

  function commitRows(next: SectionRow[]) {
    const types: Record<string, string[]> = {}
    for (const row of next) {
      const key = row.name.trim().toLowerCase()
      if (key === "") continue
      types[key] = row.types
    }
    const normalized = normalizeUserPreferences({
      deck_start_sections: next.map((row) => row.name),
      deck_section_types: types,
    })
    setSectionDraft(rowsFromPrefs(normalized))
    patchSettings({
      deck_start_sections: normalized.deck_start_sections,
      deck_section_types: normalized.deck_section_types,
    })
  }

  return (
    <section
      className="relative min-h-screen bg-cover bg-center bg-no-repeat px-4 py-12 sm:px-6 lg:px-8"
      style={{ backgroundImage: `url(${sharedImages.ZONE_BACKGROUND})` }}
    >
      <div className="absolute inset-0 bg-black/70" aria-hidden />
      <div className="relative z-10 mx-auto w-full max-w-3xl pt-14">
        <header className="mb-8 border-b border-cyan-500/20 pb-5">
          <p className="font-buahs93 text-xs tracking-widest text-cyan-400/70">
            ACCOUNT
          </p>
          <h1 className="font-glitch mt-1 text-3xl text-cyan-300 sm:text-4xl">
            SETTINGS
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-white/55">
            Account defaults and starting sections. Signed-in choices follow your
            account
            {user ? ` (${user.user_name})` : ""}.
          </p>
        </header>

        <section className="mb-6 border border-cyan-500/25 bg-black/50 p-5">
          <h2 className="font-buahs93 text-sm tracking-wide text-cyan-100">
            DECKS
          </h2>
          <p className="mt-1 font-mono text-[11px] text-cyan-100/45">
            Used when you open a deck. You can still change view and sort on the
            deck page.
          </p>
          <div className="mt-4 flex flex-wrap gap-4">
            <DeckCardViewControls
              value={prefs.deck_view}
              onChange={(deck_view) => patchSettings({ deck_view })}
            />
            <DeckCardSortControls
              value={prefs.deck_sort}
              onChange={(deck_sort) => patchSettings({ deck_sort })}
            />
            <label className="cliped-angle inline-flex items-center gap-2">
              <span className="font-mono text-[10px] tracking-wide text-cyan-500/70">
                LIBRARY PANEL WIDTH
              </span>
              <input
                type="number"
                min={BROWSE_WIDTH_MIN}
                max={BROWSE_WIDTH_MAX}
                value={prefs.deck_browse_width_px}
                aria-label="Deck library panel width"
                className={fieldClassName}
                onChange={(event) =>
                  patchSettings({
                    deck_browse_width_px: clampBrowseWidth(
                      Number(event.target.value)
                    ),
                  })
                }
              />
              <span className="font-mono text-[10px] text-cyan-100/50">px</span>
            </label>
          </div>

          <div className="mt-6 border-t border-cyan-500/15 pt-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <h3 className="font-buahs93 text-xs tracking-wide text-cyan-100">
                  STARTING SECTIONS
                </h3>
                <p className="mt-1 font-mono text-[11px] text-cyan-100/45">
                  Names and types used when you create a new deck. Entity starts
                  as Entity, and Cyberspell starts as CyberSpell. Pilot stays a
                  reserved slot. You can still change a deck after it exists.
                </p>
              </div>
              <GlitchFx
                type="button"
                label="ADD SECTION"
                disabled={sectionDraft.length >= SECTION_COUNT_MAX}
                className="font-buahs93 h-9 shrink-0 rounded-none bg-cyan-700 px-5 hover:bg-cyan-900 disabled:opacity-60"
                onClick={() =>
                  commitRows([
                    ...sectionDraft,
                    {
                      name: nextNewSectionName(
                        sectionDraft.map((row) => row.name)
                      ),
                      types: [],
                    },
                  ])
                }
              />
            </div>
            <ul className="mt-3 space-y-2">
              {sectionDraft.map((row, index) => (
                <li
                  key={`section-row-${index}`}
                  className="flex flex-wrap items-center gap-2"
                >
                  <label className="cliped-angle inline-flex min-w-0 flex-1 items-center gap-2">
                    <span className="w-6 shrink-0 font-mono text-[10px] text-cyan-500/70">
                      {index + 1}
                    </span>
                    <input
                      type="text"
                      maxLength={SECTION_NAME_MAX}
                      value={row.name}
                      aria-label={`Starting section ${index + 1} name`}
                      className={`${fieldClassName} min-w-0 flex-1`}
                      onChange={(event) => {
                        const next = sectionDraft.map((item) => ({ ...item }))
                        next[index] = {
                          ...next[index],
                          name: event.target.value,
                        }
                        setSectionDraft(next)
                      }}
                      onBlur={(event) => {
                        const next = sectionDraft.map((item) => ({ ...item }))
                        next[index] = {
                          ...next[index],
                          name: event.currentTarget.value,
                        }
                        commitRows(next)
                      }}
                    />
                  </label>
                  <select
                    aria-label={`Type for ${row.name || "section"}`}
                    className={fieldClassName}
                    value=""
                    onChange={(event) => {
                      const picked = event.target.value
                      if (picked === "") return
                      const next = sectionDraft.map((item) => ({
                        ...item,
                        types: [...item.types],
                      }))
                      next[index] = {
                        ...next[index],
                        types: [...next[index].types, picked],
                      }
                      commitRows(next)
                    }}
                  >
                    <option value="">Add type…</option>
                    {typeChoices
                      .filter((choice) => {
                        const key = choice.trim().toLowerCase()
                        return !row.types.some(
                          (item) => item.trim().toLowerCase() === key
                        )
                      })
                      .map((choice) => (
                        <option key={choice} value={choice}>
                          {choice}
                        </option>
                      ))}
                  </select>
                  {row.types.map((typeName) => (
                    <button
                      key={typeName}
                      type="button"
                      className="font-mono text-[10px] text-cyan-200"
                      onClick={() => {
                        const next = sectionDraft.map((item, rowIndex) => {
                          if (rowIndex !== index) return item
                          return {
                            ...item,
                            types: item.types.filter(
                              (itemType) => itemType !== typeName
                            ),
                          }
                        })
                        commitRows(next)
                      }}
                    >
                      {typeName} ✕
                    </button>
                  ))}
                  {sectionDraft.length > SECTION_COUNT_MIN ? (
                    <GlitchFx
                      type="button"
                      label="REMOVE"
                      className="font-buahs93 h-8 shrink-0 rounded-none border border-cyan-500/40 bg-black/70 px-3 text-cyan-100 hover:border-cyan-400/70 hover:bg-cyan-500/10"
                      onClick={() =>
                        commitRows(
                          sectionDraft.filter((_, i) => i !== index)
                        )
                      }
                    />
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className="border border-cyan-500/25 bg-black/50 p-5">
          <h2 className="font-buahs93 text-sm tracking-wide text-cyan-100">
            CARD LIBRARY
          </h2>
          <div className="mt-4 flex flex-wrap gap-4">
            <label className="cliped-angle inline-flex items-center gap-2">
              <span className="font-mono text-[10px] tracking-wide text-cyan-500/70">
                SORT
              </span>
              <select
                value={prefs.library_sort}
                aria-label="Library sort"
                className={fieldClassName}
                onChange={(event) => {
                  const next = event.target.value
                  if (!isLibrarySortMode(next)) return
                  patchSettings({ library_sort: next })
                }}
              >
                {LIBRARY_SORT_OPTIONS.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="cliped-angle inline-flex items-center gap-2">
              <span className="font-mono text-[10px] tracking-wide text-cyan-500/70">
                PAGE SIZE
              </span>
              <select
                value={prefs.library_page_size}
                aria-label="Library page size"
                className={fieldClassName}
                onChange={(event) => {
                  const next = Number(event.target.value)
                  if (!isLibraryPageSize(next)) return
                  patchSettings({ library_page_size: next })
                }}
              >
                {LIBRARY_PAGE_SIZES.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
            <label className="cliped-angle inline-flex items-center gap-2">
              <span className="font-mono text-[10px] tracking-wide text-cyan-500/70">
                CARD SIZE
              </span>
              <input
                type="range"
                min={PREVIEW_PX_MIN}
                max={PREVIEW_PX_MAX}
                step={4}
                value={prefs.library_preview_px}
                aria-label="Library preview card size"
                className="h-2 w-40 cursor-pointer accent-cyan-400"
                onChange={(event) =>
                  patchSettings({
                    library_preview_px: clampPreviewPx(
                      Number(event.target.value)
                    ),
                  })
                }
              />
              <span className="font-mono text-[11px] text-cyan-200/80">
                {prefs.library_preview_px}px
              </span>
            </label>
          </div>
        </section>

        <section className="mb-6 border border-cyan-500/25 bg-black/50 p-5">
          <h2 className="font-buahs93 text-sm tracking-wide text-cyan-100">
            NOTIFICATIONS
          </h2>
          <p className="mt-1 font-mono text-[11px] text-cyan-100/45">
            In-app inbox channels mute without deleting events. Blog email is
            off until you opt in.
          </p>
          <div className="mt-4 flex flex-col gap-3">
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={prefs.notify_blog}
                aria-label="Blog post notifications"
                onChange={(event) =>
                  patchSettings({ notify_blog: event.target.checked })
                }
              />
              <span className="font-buahs93 text-xs tracking-wide text-cyan-100">
                BLOG / UPDATES POSTS (IN-APP)
              </span>
            </label>
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={prefs.notify_cards}
                aria-label="Card change notifications"
                onChange={(event) =>
                  patchSettings({ notify_cards: event.target.checked })
                }
              />
              <span className="font-buahs93 text-xs tracking-wide text-cyan-100">
                CARD CHANGES
              </span>
            </label>
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={prefs.notify_blog_email}
                aria-label="Blog post email notifications"
                onChange={(event) =>
                  patchSettings({
                    notify_blog_email: event.target.checked,
                  })
                }
              />
              <span className="font-buahs93 text-xs tracking-wide text-cyan-100">
                BLOG / UPDATES POSTS (EMAIL)
              </span>
            </label>
          </div>
        </section>

        <DataExportPanel />
        <ChangePasswordPanel />
        <DeleteAccountPanel />
      </div>
    </section>
  )
}
