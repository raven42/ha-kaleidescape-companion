/** Positive format badges supplied by the server, review, or matched Store data. */
import { css, html, nothing, svg } from "lit";
import type { LibrarySummary } from "../core/api";
export const formatBadgeStyles = css`
  .format-badge {
    display: inline-flex;
    align-items: center;
    white-space: nowrap;
    border-radius: 4px;
    padding: 2px 5px;
    font-size: 11px;
    font-weight: 750;
    line-height: 1.3;
  }
  .format-badge {
    background: #e0ebf6;
    color: #164f7b;
    border: 1px solid #92b4d6;
  }
  .format-four-k,
  .format-cinematic,
  .format-eight-k {
    background: #ffbd18;
    color: #171400;
    border-color: #ffbd18;
  }
  .cinematic-label {
    background: #242018;
    color: #ffc329;
    padding: 0 3px;
    margin-left: 3px;
    border-radius: 2px;
  }
  .format-hd,
  .format-hd-cinematic {
    background: #236d9e;
    color: #fff;
    border-color: #236d9e;
  }
  .format-sdr {
    background: #176d68;
    color: #fff;
    border-color: #176d68;
  }
  .format-vision,
  .format-atmos {
    font-weight: 500;
    gap: 3px;
  }
  .format-atmos,
  .format-dtsx {
    background: #161616;
    color: #fff;
    border-color: #aaa;
  }
  .dolby-symbol {
    width: 16px;
    height: 11px;
    flex: none;
  }
  .format-hdr10 {
    gap: 3px;
    background: #f1f3f7;
    color: #181d27;
    border-color: #aeb9c8;
    letter-spacing: 0.02em;
  }
  .hdr-symbol {
    width: 19px;
    height: 12px;
    flex: none;
  }
`;
type VideoMetadata = { formats?: string[] | null; edition?: string | null };
export const EDITABLE_FORMATS = [
  "8K",
  "4K Cinematic",
  "4K",
  "HD Cinematic",
  "HD",
  "SD",
  "SDR",
  "HDR10",
  "Dolby Vision",
  "Dolby Atmos",
  "DTS:X",
] as const;
export type MovieStatusLabels = "modern" | "kaleidescape";
export type LibraryBadgeStyle = "icons" | "text";
export function movieStatuses(row: LibrarySummary): string[] {
  return (
    row.movie_statuses ??
    (["unwatched", "watched", "in_progress"].includes(row.watched_status)
      ? [row.watched_status]
      : [])
  );
}
export function movieStatusLabel(
  status: string,
  style: MovieStatusLabels = "modern",
) {
  return (
    (
      {
        unwatched: style === "modern" ? "Unwatched" : "New",
        watched: style === "modern" ? "Watched" : "Played",
        in_progress: style === "modern" ? "In progress" : "Paused",
        unknown: "Unknown",
        none: "No status",
      } as Record<string, string>
    )[status] ?? "Unknown"
  );
}
export function statusBadges(
  row: LibrarySummary,
  style: MovieStatusLabels = "modern",
) {
  const watchSoon =
    row.is_watch_soon ??
    row.collections.some(
      (name) => name.toLowerCase().replace(/[\s_-]+/g, "") === "watchsoon",
    );
  const statuses = movieStatuses(row);
  return [
    ...(statuses.includes("in_progress")
      ? [
          {
            key: "progress",
            label: movieStatusLabel("in_progress", style),
            symbol: "◔",
          },
        ]
      : []),
    ...(statuses.includes("watched")
      ? [
          {
            key: "watched",
            label: movieStatusLabel("watched", style),
            symbol: "✓",
          },
        ]
      : []),
    ...(!statuses.includes("in_progress") &&
    !statuses.includes("watched") &&
    watchSoon
      ? [{ key: "watch-soon", label: "Watch Soon", symbol: "" }]
      : []),
    ...(statuses.includes("unwatched")
      ? [
          {
            key: "unwatched",
            label: movieStatusLabel("unwatched", style),
            symbol: movieStatusLabel("unwatched", style),
          },
        ]
      : []),
    ...(row.is_recently_added
      ? [{ key: "recent", label: "Recently Added", symbol: "Recently Added" }]
      : []),
    ...(row.is_favorite
      ? [{ key: "favorite", label: "Favorites", symbol: "★" }]
      : []),
  ];
}
export function formatBadges(row: VideoMetadata) {
  const formats = (row.formats ?? [row.edition ?? ""]).map((value) =>
    value.toLowerCase(),
  );
  const has = (pattern: RegExp) => formats.some((value) => pattern.test(value));
  const badges: { key: string; label: string }[] = [];
  if (has(/\b8k\b/)) badges.push({ key: "eight-k", label: "8K" });
  if (
    formats.some(
      (value) => /\b4k\b/.test(value) && !/\bcinematic\b/.test(value),
    )
  )
    badges.push({ key: "four-k", label: "4K" });
  if (
    formats.some((value) => /\b4k\b/.test(value) && /\bcinematic\b/.test(value))
  )
    badges.push({ key: "cinematic", label: "4K Cinematic" });
  if (
    formats.some((value) => /\bhd\b/.test(value) && /\bcinematic\b/.test(value))
  )
    badges.push({ key: "hd-cinematic", label: "HD Cinematic" });
  if (
    formats.some(
      (value) => /\bhd\b|\b1080p\b/.test(value) && !/\bcinematic\b/.test(value),
    )
  )
    badges.push({ key: "hd", label: "HD" });
  if (has(/\bsd\b|\b(?:480|576)[pi]\b/))
    badges.push({ key: "sd", label: "SD" });
  if (has(/\bsdr\b/)) badges.push({ key: "sdr", label: "SDR" });
  if (has(/\bhdr10\b/)) badges.push({ key: "hdr10", label: "HDR10" });
  if (has(/\bdolby\s*vision\b/))
    badges.push({ key: "vision", label: "Dolby Vision" });
  if (has(/\bdolby\s*atmos\b/))
    badges.push({ key: "atmos", label: "Dolby Atmos" });
  if (has(/\bdts\s*[:-]\s*x\b/)) badges.push({ key: "dtsx", label: "DTS:X" });
  return badges;
}
export function highestVideoFormat(row: VideoMetadata) {
  const badges = formatBadges(row);
  return ["eight-k", "cinematic", "four-k", "hd-cinematic", "hd", "sd"]
    .map((key) => badges.find((badge) => badge.key === key))
    .find(Boolean);
}
export function isAudioFormatBadge(key: string) {
  return key === "atmos" || key === "dtsx";
}
const dolbySymbol = svg`<svg class="dolby-symbol" viewBox="0 0 24 16" aria-hidden="true" focusable="false">
  <path fill="currentColor" d="M1 1h3.1c4.1 0 7 2.9 7 7s-2.9 7-7 7H1V1Zm22 0h-3.1c-4.1 0-7 2.9-7 7s2.9 7 7 7H23V1Z" />
</svg>`;
const watchSoonSymbol = svg`<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
  <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2" />
  <path d="M12 6v6h5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
</svg>`;
const recentSymbol = svg`<svg viewBox="0 0 32 32" aria-hidden="true" focusable="false">
  <path fill="currentColor" d="M13 3c.6 0 1 .4 1.2 1l1.4 5.2a5.8 5.8 0 0 0 4.1 4.1l5.2 1.4c.6.2 1 .6 1 1.2s-.4 1-1 1.2l-5.2 1.4a5.8 5.8 0 0 0-4.1 4.1l-1.4 5.2c-.2.6-.6 1-1.2 1s-1-.4-1.2-1l-1.4-5.2a5.8 5.8 0 0 0-4.1-4.1L1 17.1c-.6-.2-1-.6-1-1.2s.4-1 1-1.2l5.2-1.4a5.8 5.8 0 0 0 4.1-4.1L11.8 4c.2-.6.6-1 1.2-1Z" />
  <path fill="currentColor" d="M26 1c.5 0 .8.3.9.7l.6 2.1a2.7 2.7 0 0 0 1.9 1.9l2.1.6c.3.1.5.4.5.8s-.2.7-.5.8l-2.1.6a2.7 2.7 0 0 0-1.9 1.9l-.6 2.1c-.1.4-.4.7-.9.7s-.8-.3-.9-.7l-.6-2.1a2.7 2.7 0 0 0-1.9-1.9l-2.1-.6c-.3-.1-.5-.4-.5-.8s.2-.7.5-.8l2.1-.6a2.7 2.7 0 0 0 1.9-1.9l.6-2.1c.1-.4.4-.7.9-.7Z" />
  <path fill="currentColor" d="M5 23c.5 0 .8.3.9.7l.5 1.7a2.3 2.3 0 0 0 1.6 1.6l1.7.5c.4.1.6.4.6.8s-.2.7-.6.8l-1.7.5a2.3 2.3 0 0 0-1.6 1.6l-.5 1.7c-.1.4-.4.6-.9.6s-.8-.2-.9-.6l-.5-1.7A2.3 2.3 0 0 0 2 29.6l-1.7-.5c-.4-.1-.6-.4-.6-.8s.2-.7.6-.8L2 27a2.3 2.3 0 0 0 1.6-1.6l.5-1.7c.1-.4.4-.7.9-.7Z" />
</svg>`;
const hdrSymbol = svg`<svg class="hdr-symbol" viewBox="0 0 27 16" aria-hidden="true" focusable="false">
  <path fill="#e94637" d="M1 4 7 3v10l-6-1z" />
  <path fill="#f28c28" d="M6 3 12 2v12l-6-1z" />
  <path fill="#edc13b" d="M11 2 17 1v14l-6-1z" />
  <path fill="#72ad69" d="M16 1 22 0v16l-6-1z" />
  <path fill="#298a98" d="M21 1 26 0v16l-5-1z" />
</svg>`;
export function renderFormatBadges(
  row: VideoMetadata,
  cover = false,
  select?: (value: string) => void,
  disabled = false,
  visibility: { video: boolean; audio: boolean } = { video: true, audio: true },
) {
  const best = cover ? highestVideoFormat(row) : undefined;
  return (
    cover
      ? [
          ...(best ? [best] : []),
          ...formatBadges(row).filter((badge) => isAudioFormatBadge(badge.key)),
        ]
      : formatBadges(row)
  )
    .filter((badge) =>
      isAudioFormatBadge(badge.key) ? visibility.audio : visibility.video,
    )
    .map((badge) => {
      const content =
        badge.key === "cinematic" || badge.key === "hd-cinematic"
          ? html`<b>${badge.key === "cinematic" ? "4K" : "HD"}</b
              ><span class="cinematic-label">Cinematic</span>`
          : badge.key === "vision" || badge.key === "atmos"
            ? html`${dolbySymbol}<span>${badge.label}</span>`
            : badge.key === "hdr10"
              ? html`${hdrSymbol}<b>HDR10</b>`
              : badge.label;
      return select
        ? html`<button
            type="button"
            class=${`format-badge format-${badge.key}`}
            aria-label=${`Filter by format: ${badge.label}`}
            ?disabled=${disabled}
            @click=${() => select(badge.label)}
          >
            ${content}
          </button>`
        : html`<span
            class=${`format-badge format-${badge.key}`}
            aria-label=${badge.label}
            >${content}</span
          >`;
    });
}
export function renderStatusBadges(
  row: LibrarySummary,
  flags = false,
  exclude: readonly string[] = [],
  style: MovieStatusLabels = "modern",
  badgeStyle: LibraryBadgeStyle = "icons",
) {
  const badges = statusBadges(row, style);
  const corner = flags
    ? ["progress", "watched", "watch-soon", "recent"]
        .map((key) => badges.find((badge) => badge.key === key))
        .find(Boolean)
    : undefined;
  if (flags && badgeStyle === "text") {
    const primary =
      corner && !exclude.includes(corner.key) ? corner : undefined;
    const recent = badges.find((badge) => badge.key === "recent");
    const showRecent =
      primary &&
      primary.key !== "recent" &&
      recent &&
      !exclude.includes("recent");
    const favorite = badges.find(
      (badge) => badge.key === "favorite" && !exclude.includes("favorite"),
    );
    const textBadge = (badge: (typeof badges)[number]) =>
      html`<span
        class=${`cover-text-flag flag-${badge.key}`}
        role="img"
        aria-label=${badge.label}
        title=${badge.label}
        >${badge.label}</span
      >`;
    return html`<div class="cover-text-badges">
      <div class="cover-text-stack">
        ${primary ? textBadge(primary) : nothing}${showRecent ? textBadge(recent) : nothing}
      </div>
      ${favorite ? textBadge(favorite) : nothing}
    </div>`;
  }
  return (
    flags
      ? badges.filter((badge) => badge === corner || badge.key === "favorite")
      : badges
  )
    .filter((badge) => !exclude.includes(badge.key))
    .map((badge) => {
      const recentBehind =
        flags &&
        badge === corner &&
        badge.key !== "recent" &&
        !exclude.includes("recent") &&
        badges.some((item) => item.key === "recent");
      return html`${recentBehind ? html`<span class="cover-recent-edge" role="img" aria-label="Recently Added" title="Recently Added"></span>` : nothing}<span
          class=${flags ? `cover-flag flag-${badge.key}` : `status-badge collection-badge collection-${collectionKind(badge.label)}${badge.key === "recent" ? " status-recent" : ""}${badgeStyle === "text" ? " status-text" : ""}`}
          title=${badge.label}
          aria-label=${badge.label}
          role="img"
          >${flags ? html`<span class="badge-symbol" aria-hidden="true">${badge.key === "watch-soon" ? watchSoonSymbol : badge.key === "recent" ? recentSymbol : badge.symbol}</span>` : html`${badgeStyle === "icons" ? collectionSymbol(badge.label) : nothing}<span>${badge.label}</span>`}</span
        >`;
    });
}

export function renderRatingBadge(
  value: string | null | undefined,
  select?: (value: string) => void,
  disabled = false,
) {
  if (!value?.trim()) return nothing;
  const rating = value.trim();
  const normalized = rating.toUpperCase().replaceAll(" ", "");
  const kind =
    (
      {
        G: "general",
        PG: "parental",
        "PG-13": "teen",
        PG13: "teen",
        R: "restricted",
        "NC-17": "adult",
        NC17: "adult",
      } as Record<string, string>
    )[normalized] ?? "unrated";
  if (select)
    return html`<button
      type="button"
      class=${`rating-badge rating-${kind}`}
      aria-label=${`Filter by rating: ${rating}`}
      ?disabled=${disabled}
      @click=${() => select(rating)}
    >
      ${rating}
    </button>`;
  return html`<span
    class=${`rating-badge rating-${kind}`}
    title=${`Rating: ${rating}`}
    >${rating}</span
  >`;
}

export function collectionLabel(value: string) {
  const key = value.toLowerCase().replace(/[\s_-]+/g, "");
  return key === "played"
    ? "Watched"
    : key === "watchsoon"
      ? "Watch Soon"
      : value;
}

export function collectionKind(value: string) {
  const key = value.toLowerCase();
  if (key.replace(/[\s_-]+/g, "") === "watchsoon") return "watch-soon";
  return (
    (
      {
        all: "all",
        new: "new",
        "recently added": "new",
        unwatched: "unwatched",
        watched: "watched",
        played: "watched",
        favorites: "favorite",
        favorite: "favorite",
        paused: "progress",
        "in progress": "progress",
      } as Record<string, string>
    )[key] ?? "all"
  );
}

export function collectionSymbol(value: string) {
  const kind = collectionKind(value);
  const shapes = {
    all: svg`<path d="m2 7 10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5"/>`,
    new: svg`<path d="m12 1 3 2 4 1 1 4 3 4-3 3-1 4-4 1-3 3-3-3-4-1-1-4-3-3 3-4 1-4 4-1z"/><text x="12" y="14.5" text-anchor="middle" fill="currentColor" stroke="none" font-size="6" font-weight="800">NEW</text>`,
    unwatched: svg`<circle cx="12" cy="12" r="10"/><path fill="currentColor" stroke="none" d="m9 6 9 6-9 6z"/>`,
    watched: svg`<circle cx="12" cy="12" r="10"/><path d="m6 12 4 4 8-8"/>`,
    favorite: svg`<path d="M12 21 3 12C-3 4 6-1 12 6c6-7 15-2 9 6z"/>`,
    progress: svg`<circle cx="12" cy="12" r="10"/><path d="M9 7v10M15 7v10"/>`,
    "watch-soon": svg`<circle cx="12" cy="12" r="10"/><path d="M12 6v6h5"/>`,
  };
  return svg`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${shapes[kind as keyof typeof shapes]}</svg>`;
}

export function renderCollectionBadge(
  value: string,
  select?: () => void,
  disabled = false,
  actionLabel?: string,
) {
  const content = html`${collectionSymbol(value)}<span
      >${collectionLabel(value)}</span
    >`;
  const className = `collection-badge collection-${collectionKind(value)}${value.toLowerCase() === "recently added" ? " status-recent" : ""}`;
  return select
    ? html`<button
        type="button"
        class=${className}
        aria-label=${actionLabel ?? `Filter by collection: ${collectionLabel(value)}`}
        ?disabled=${disabled}
        @click=${select}
      >
        ${content}
      </button>`
    : html`<span class=${className}>${content}</span>`;
}
