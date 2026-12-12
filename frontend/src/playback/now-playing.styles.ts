import { css } from "lit";

export const marqueeStyles = css`
  :host {
    container-type: inline-size;
  }
  .now-playing {
    --accent: #80d5ed;
    --surface: #18232d;
    --line: #ffffff2e;
    --muted: #b5c3cd;
    --primary-text-color: #f3f7fa;
    --secondary-text-color: var(--muted);
    --primary-color: var(--accent);
    --card-background-color: #18232d;
    --secondary-background-color: #223341;
    --divider-color: #ffffff2e;
    --text-primary-color: #092029;
    color: var(--primary-text-color);
    color-scheme: dark;
    isolation: isolate;
    position: relative;
    display: flex;
    flex-direction: column;
    min-width: 0;
    margin: 0;
    padding: var(--gutter);
    gap: clamp(12px, 2.2vh, 24px);
    --gutter: clamp(14px, 3cqi, 36px);
    background:
      radial-gradient(ellipse at 80% 25%, #1b3447 0, transparent 56%),
      linear-gradient(145deg, #16232f 0%, #0a1017 58%, #070c12);
    border-radius: var(--ha-card-border-radius, 12px);
  }
  :host([marquee]) .now-playing {
    min-height: 100dvh;
    min-height: var(--companion-viewport-height, 100dvh);
    border-radius: 0;
    padding: max(12px, env(safe-area-inset-top))
      max(var(--gutter), env(safe-area-inset-right))
      max(12px, env(safe-area-inset-bottom))
      max(var(--gutter), env(safe-area-inset-left));
  }
  :host([compact]) .now-playing {
    --gutter: 14px;
    gap: 10px;
  }
  .backdrop,
  .shade {
    position: absolute;
    inset: 0;
    z-index: -2;
    width: 100%;
    height: 100%;
    object-fit: cover;
    border-radius: inherit;
    pointer-events: none;
  }
  .shade {
    z-index: -1;
    background:
      linear-gradient(90deg, #080e16c9, #080e1680 65%),
      linear-gradient(0deg, #090e16fa, transparent 65%, #080e1680);
  }
  .marquee-toolbar,
  .player-actions,
  .toolbar-title,
  .toolbar-button,
  .state-label,
  .movie-formats,
  .transport {
    display: flex;
    align-items: center;
  }
  .marquee-toolbar {
    position: relative;
    z-index: 2;
    flex-wrap: nowrap;
    justify-content: space-between;
    border: 0;
    padding: 0;
    gap: 8px;
  }
  .toolbar-title,
  .player-actions {
    min-width: 0;
    gap: 8px;
  }
  .toolbar-title h2 {
    font-size: clamp(12px, 1.4cqi, 17px);
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.14em;
    margin: 0;
    white-space: nowrap;
  }
  .target-name {
    color: var(--muted);
    padding-left: 12px;
    border-left: 1px solid var(--line);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .toolbar-button,
  .state-action,
  .transport button,
  .navigation-cluster button,
  .shortcuts button,
  .more-movie summary {
    min-height: 44px;
    transition:
      background-color 0.18s,
      color 0.18s,
      transform 0.18s;
  }
  .toolbar-button,
  .transport button {
    justify-content: center;
    flex: none;
    border: 1px solid transparent;
    border-radius: 50%;
    width: 44px;
    height: 44px;
    padding: 10px;
    background: #101923b3;
  }
  .toolbar-button svg,
  .transport button svg,
  .state-action svg,
  .navigation-cluster svg,
  .shortcuts svg {
    width: 22px;
    height: 22px;
    display: block;
    flex: none;
  }
  .now-options-icon {
    display: inline-flex;
  }
  .toolbar-button.has-label {
    width: auto;
    border-radius: 24px;
    padding-inline: 16px;
    gap: 8px;
  }
  .toolbar-button.power {
    color: var(--accent);
    border-color: var(--line);
  }
  .toolbar-button:disabled,
  .transport button:disabled {
    opacity: 0.44;
  }
  button:not(:disabled):hover,
  .more-movie summary:hover {
    background-color: #273945;
  }
  button:not(:disabled):active {
    transform: scale(0.96);
  }
  .app-menu {
    position: relative;
  }
  .menu-popover {
    position: absolute;
    inset-inline-start: 0;
    inset-block-start: calc(100% + 6px);
    width: min(260px, calc(100cqi - 32px));
    display: grid;
    gap: 2px;
    padding: 8px;
    border: 1px solid var(--line);
    background: #141f29;
    border-radius: 14px;
    box-shadow: 0 18px 48px #0008;
  }
  .menu-popover button {
    min-height: 44px;
    text-align: start;
    border: 0;
    background: transparent;
  }
  .menu-popover [aria-current="page"] {
    color: var(--accent);
    background: #223442;
  }
  ::slotted(.mode-control) {
    padding: 4px 10px;
    color: var(--primary-text-color);
  }
  .stage {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-width: 0;
  }
  .movie {
    justify-content: center;
    gap: clamp(14px, 2.5vh, 32px);
  }
  .movie-hero {
    flex: 1;
    display: flex;
    align-items: center;
    gap: clamp(16px, 4cqi, 72px);
  }
  .poster {
    width: clamp(160px, 28cqi, 460px);
    max-width: 32%;
    height: auto;
    max-height: clamp(160px, 49dvh, 600px);
    object-fit: contain;
    border-radius: 9px;
    box-shadow: 0 12px 48px #0006;
  }
  :host([compact]) .poster {
    max-width: 30%;
    max-height: 180px;
  }
  .movie-copy {
    flex: 1;
    min-width: 0;
  }
  .movie-title,
  .state-screen h2 {
    font-weight: 650;
    letter-spacing: -0.045em;
    line-height: 1.07;
    overflow-wrap: anywhere;
    margin: 0 0 0.28em;
    font-size: clamp(30px, 5.6cqi, 88px);
  }
  .movie-title {
    display: -webkit-box;
    -webkit-line-clamp: 3;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .movie-copy p {
    margin: 0.3em 0;
    color: var(--muted);
    font-size: clamp(14px, 1.7cqi, 23px);
    line-height: 1.45;
  }
  .movie-formats {
    gap: 5px;
    flex-wrap: wrap;
    margin: 10px 0;
  }
  .state-label {
    gap: 8px;
    color: var(--accent);
    font-weight: 650;
  }
  .state-label::before {
    content: "";
    width: 0.55em;
    height: 0.55em;
    border-radius: 50%;
    background: currentColor;
  }
  [data-state="paused"] .state-label,
  [data-state="intermission"] .state-label {
    color: #efc888;
  }
  .movie-copy .synopsis {
    max-width: 65ch;
    margin-top: 0.8em;
    color: #d6dfe5;
    font-size: clamp(14px, 1.6cqi, 21px);
    display: -webkit-box;
    -webkit-line-clamp: 3;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .timeline {
    width: 100%;
    min-width: 0;
  }
  .timeline-times,
  .timeline-meta {
    display: flex;
    justify-content: space-between;
    gap: 6px;
    align-items: baseline;
    font-variant-numeric: tabular-nums;
  }
  .timeline-times {
    font-size: clamp(20px, 2.6cqi, 36px);
    font-weight: 600;
  }
  .timeline-times span:last-child {
    color: var(--muted);
    font-weight: 450;
  }
  progress {
    appearance: none;
    display: block;
    width: 100%;
    height: 8px;
    margin: 9px 0;
    overflow: hidden;
    border: 0;
    border-radius: 8px;
    background: #ffffff35;
    accent-color: var(--accent);
  }
  progress::-webkit-progress-bar {
    background: #ffffff24;
  }
  progress::-webkit-progress-value {
    background: var(--accent);
    border-radius: 8px;
  }
  progress::-moz-progress-bar {
    background: var(--accent);
    border-radius: 8px;
  }
  .timeline-meta {
    display: grid;
    grid-template-columns: 1fr auto 1fr;
    gap: 3px;
    white-space: nowrap;
    font-size: clamp(10px, 2.1cqi, 15px);
    color: var(--muted);
  }
  .timeline-meta span:last-child {
    text-align: end;
  }
  .transport {
    justify-content: center;
    gap: clamp(3px, 2cqi, 26px);
    margin-top: clamp(12px, 2.5vh, 28px);
  }
  .transport button {
    display: grid;
    place-items: center;
    width: 48px;
    height: 48px;
  }
  .transport .primary,
  .state-action.primary {
    background: #a1e2f3;
    color: #092029;
  }
  .transport .primary {
    width: 62px;
    height: 62px;
  }
  .transport .primary svg {
    width: 26px;
    height: 26px;
  }
  .state-screen {
    justify-content: center;
    align-items: center;
    text-align: center;
    padding-block: 24px;
  }
  .state-screen > .state-symbol svg {
    width: clamp(46px, 7cqi, 88px);
    height: auto;
    color: var(--accent);
  }
  .state-screen > p {
    font-size: clamp(15px, 1.7cqi, 23px);
    margin: 0 0 16px;
    color: var(--muted);
  }
  .state-action,
  .shortcuts button,
  .navigation-cluster > button {
    display: inline-flex;
    gap: 8px;
    align-items: center;
    justify-content: center;
    border-radius: 12px;
  }
  .state-action {
    padding: 10px 22px;
  }
  .navigation-cluster {
    --directional-pad-size: clamp(248px, min(35cqi, 44dvh), 352px);
    display: grid;
    grid-template-areas: "menu pad back";
    grid-template-columns: 6rem minmax(0, var(--directional-pad-size)) 6rem;
    width: 100%;
    align-items: center;
    justify-content: center;
    gap: clamp(10px, 2.5cqi, 32px);
  }
  .navigation-cluster .remote-pad {
    grid-area: pad;
  }
  .navigation-cluster .remote-pad svg {
    width: clamp(26px, 3.5cqi, 36px);
    height: auto;
  }
  .navigation-cluster .remote-select {
    color: var(--accent);
    font-size: clamp(17px, 2.2cqi, 23px);
  }
  .navigation-cluster > button {
    min-height: 50px;
    padding: 8px 12px;
    border-radius: 999px;
  }
  .navigation-cluster [data-command="menu"] {
    grid-area: menu;
  }
  .navigation-cluster [data-command="back"] {
    grid-area: back;
  }
  .shortcuts {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 8px;
    width: min(100%, 520px);
    margin-top: clamp(14px, 2.6vh, 26px);
  }
  .shortcuts button {
    flex-direction: column;
    min-height: 60px;
    padding: 8px 4px;
    gap: 4px;
    background: var(--surface);
  }
  .more-movie {
    border-top: 1px solid var(--line);
  }
  .more-movie summary {
    width: fit-content;
    padding: 12px 0;
    cursor: pointer;
    color: var(--muted);
  }
  .tab-list {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .tab-list button {
    border: 0;
    border-radius: 0;
    background: transparent;
    border-bottom: 2px solid transparent;
  }
  .tab-list [aria-selected="true"] {
    color: var(--accent);
    border-color: var(--accent);
  }
  .movie-tabs dl {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(130px, 1fr));
    gap: 12px;
  }
  .movie-tabs dt {
    font-size: 13px;
    color: var(--muted);
  }
  .movie-tabs dd {
    margin: 3px 0 0;
    overflow-wrap: anywhere;
  }
  .command-feedback {
    margin: 0;
    color: var(--accent);
  }
  .command-feedback:not(:empty) {
    padding: 2px 10px;
  }
  .database-dialog {
    color: var(--primary-text-color);
    background: var(--surface);
  }
  .now-playing > kaleidescape-device-controls {
    display: block;
  }
  .stage,
  .backdrop {
    animation: marquee-in 0.25s ease-out;
  }
  @keyframes marquee-in {
    from {
      opacity: 0;
      transform: translateY(3px);
    }
    to {
      opacity: 1;
      transform: none;
    }
  }
  @container (max-width: 640px) {
    .now-playing {
      --gutter: 16px;
    }
    .toolbar-button.has-label {
      width: 44px;
      padding: 10px;
    }
    .button-label,
    .now-options-label,
    .target-name {
      display: none;
    }
    .toolbar-title,
    .player-actions {
      gap: 3px;
    }
    .toolbar-title h2 {
      letter-spacing: 0.06em;
    }
    .movie-hero {
      flex-direction: column;
      justify-content: center;
      text-align: center;
      gap: 12px;
    }
    .poster {
      width: min(58%, 240px);
      max-width: 58%;
      max-height: min(31dvh, 330px);
    }
    .movie-copy {
      flex: 0 1 auto;
    }
    .movie-formats,
    .state-label {
      justify-content: center;
    }
    .movie-copy .synopsis {
      -webkit-line-clamp: 2;
    }
    :host([compact]) .movie-hero {
      flex-direction: row;
      text-align: start;
    }
    :host([compact]) .movie-formats,
    :host([compact]) .state-label {
      justify-content: start;
    }
    .menu-popover {
      width: min(320px, calc(100cqi - 32px));
    }
  }
  @container (max-width: 360px) {
    .now-playing {
      --gutter: 10px;
    }
    .transport {
      gap: 2px;
    }
    .transport button {
      width: 44px;
      height: 44px;
    }
    .transport .primary {
      width: 52px;
      height: 52px;
    }
  }
  @container (max-width: 510px) {
    .navigation-cluster {
      --directional-pad-size: clamp(212px, 70cqi, 288px);
      grid-template-areas: "pad pad" "menu back";
      grid-template-columns: repeat(2, minmax(0, 1fr));
      width: min(100%, var(--directional-pad-size));
    }
  }
  @container (max-width: 370px) {
    .shortcuts {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }
  @container (max-width: 285px) {
    .marquee-toolbar,
    .transport {
      flex-wrap: wrap;
    }
    .player-actions {
      margin-inline-start: auto;
    }
  }
  @media (min-width: 641px) and (orientation: portrait) {
    :host([marquee]) .movie-hero {
      flex-direction: column;
      justify-content: center;
      text-align: center;
      gap: 18px;
    }
    :host([marquee]) .poster {
      max-height: 33dvh;
      max-width: 60%;
    }
    :host([marquee]) .movie-copy {
      flex: 0 1 auto;
    }
    :host([marquee]) .movie-formats,
    :host([marquee]) .state-label {
      justify-content: center;
    }
  }
  @media (max-height: 600px) and (orientation: landscape) {
    .state-screen {
      padding-block: 6px;
    }
    .navigation-cluster {
      --directional-pad-size: clamp(180px, 43dvh, 258px);
    }
    .now-playing {
      gap: 8px;
    }
    .poster {
      max-height: 37dvh;
    }
    .movie-hero {
      gap: 16px;
    }
    .movie-title,
    .state-screen h2 {
      font-size: clamp(26px, 4cqi, 46px);
    }
    .movie-copy .synopsis {
      -webkit-line-clamp: 2;
    }
    .transport {
      margin-top: 8px;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    *,
    *::before,
    *::after {
      animation: none !important;
      transition: none !important;
    }
    button:not(:disabled):active {
      transform: none;
    }
  }
`;
