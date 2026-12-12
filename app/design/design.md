---
name: ProjectSpec Workbench
colors:
  background: '#F6F6F3'
  surface: '#FFFFFF'
  surface-container-low: '#F1F1ED'
  surface-container: '#EBEBE6'
  surface-container-high: '#E4E4DE'
  on-surface: '#17181C'
  on-surface-variant: '#555A63'
  outline: '#C9C9C2'
  outline-variant: '#E2E2DC'
  primary: '#0F766E'
  on-primary: '#FFFFFF'
  primary-container: '#D6F1EC'
  on-primary-container: '#0B4F4A'
  secondary: '#D97706'
  on-secondary: '#FFFFFF'
  error: '#DC2626'
  on-error: '#FFFFFF'
  info: '#2563EB'
  success: '#16A34A'
typography:
  display:
    fontFamily: Geist
    fontSize: 28px
    fontWeight: '600'
    lineHeight: 36px
    letterSpacing: -0.02em
  headline:
    fontFamily: Geist
    fontSize: 20px
    fontWeight: '600'
    lineHeight: 28px
    letterSpacing: -0.01em
  title:
    fontFamily: Geist
    fontSize: 16px
    fontWeight: '600'
    lineHeight: 24px
    letterSpacing: '0'
  body:
    fontFamily: Geist
    fontSize: 14px
    fontWeight: '400'
    lineHeight: 22px
    letterSpacing: '0'
  body-sm:
    fontFamily: Geist
    fontSize: 13px
    fontWeight: '400'
    lineHeight: 20px
    letterSpacing: '0'
  label:
    fontFamily: Geist
    fontSize: 12px
    fontWeight: '500'
    lineHeight: 16px
    letterSpacing: 0.01em
  micro:
    fontFamily: Geist
    fontSize: 11px
    fontWeight: '500'
    lineHeight: 16px
    letterSpacing: 0.02em
  mono:
    fontFamily: Geist Mono
    fontSize: 12px
    fontWeight: '400'
    lineHeight: 18px
    letterSpacing: '0'
rounded:
  sm: 6px
  DEFAULT: 8px
  md: 10px
  lg: 12px
  xl: 16px
  full: 9999px
spacing:
  unit: 4px
  xs: 4px
  sm: 8px
  md: 12px
  lg: 16px
  xl: 24px
  xxl: 32px
  gutter: 16px
  sidebar: 240px
---

## Brand & Style

ProjectSpec Workbench is a local-first desktop tool for video post-production
teams. It brings order to project folders, file versions, and naming rules used
across After Effects, Cinema 4D, Blender, and Premiere Pro.

The personality is **calm, precise, and tactile** — a well-organized cutting
room, not a marketing dashboard. The interface should feel like a native
professional desktop application (Notion, Linear, Raycast) rather than an
admin panel: quiet surfaces, confident typography, generous but controlled
spacing, and one decisive accent.

The signature is **"slate + jade"**: warm neutral paper surfaces, near-black ink,
and a deep jade primary that reads as craft and precision. Amber is reserved for
stars, warnings, and time-sensitive metadata. Never use gradients, glassmorphism,
or decorative illustration in the workspace.

## Colors

### Light theme (default)

- **Paper Canvas** `#F6F6F3` — app background; warm, never blue-white.
- **Pure Surface** `#FFFFFF` — cards, panels, menus, inputs.
- **Recessed Surface** `#F1F1ED` — table headers, inactive tabs, drop zones.
- **Sunken Surface** `#EBEBE6` — page background behind split panes.
- **Ink** `#17181C` — primary text; never pure black.
- **Steel** `#555A63` — secondary text, descriptions.
- **Muted** `#8A8F98` — timestamps, placeholders, disabled.
- **Hairline** `#E2E2DC` — 1px borders and dividers.
- **Jade Signal** `#0F766E` — primary actions, active navigation, focus rings.
- **Jade Wash** `#D6F1EC` — selected rows, active nav pill, subtle emphasis.
- **Slate Amber** `#D97706` — ★ main project, warnings.
- **Signal Blue** `#2563EB` — ☆ key project, links.
- **Test Gray** `#64748B` — test/draft state.

### Theme behavior (light only)

- Stitch mockups and the first Electron build are **light theme only**.
- The app follows the OS appearance setting. If Windows is in dark mode, a
  neutral auto-dark fallback is applied later; it is not a separately
  art-directed theme and is out of scope for the Stitch screens.
- Fallback tokens if auto-dark is needed: canvas `#0B0C0E`, surface `#131417`,
  border `#26282D`, ink `#F2F3F5`, jade `#2DD4BF`.

### Color rules

- One primary action per screen. All other actions are secondary or ghost.
- Jade is for action and selection only — never for large backgrounds.
- Star colors carry meaning: amber = main, blue = key, gray = test.
- Danger red is only for destructive confirmation dialogs and inline errors.

## Typography

- **Latin and numerals:** Geist. **Chinese:** Noto Sans SC / MiSans / PingFang SC
  / Microsoft YaHei UI fallback.
- **Monospace:** Geist Mono or JetBrains Mono for file paths, versions, dates,
  and template strings.
- Use **tabular numerals** for version numbers, dates, counts, and file sizes.
- Type scale is deliberately small and functional: 11 / 12 / 13 / 14 / 16 / 20 / 28.
  Body text never below 13px; table text 13px; metadata 11–12px.
- Weight carries hierarchy: 400 body, 500 labels/interactive, 600 titles.
  Headlines are tight (`-0.02em`); body is neutral.
- Chinese UI copy must never be letter-spaced.

## Layout

- **App shell:** fixed 240px left sidebar + fluid workspace. Optional collapsed
  sidebar at 64px. Custom 44px title bar, draggable, with window controls on the
  right and a centered command/search trigger (`Ctrl K`).
- **Workspace:** page header 64px; content area scrolls independently; optional
  right detail panel 360–400px; optional bottom status bar 32px.
- **Content max-width:** none for tables; forms cap at 720px.
- **Spacing:** 4px base. Section gaps 24px; card padding 20px; table row 44px;
  dense rows 36px.
- **Grid:** use CSS grid for structure; no overlapping absolute layers.
- **Split panes:** list/detail uses a 1px divider, not a card inside a card.
- Avoid stacked page-level cards on a canvas. Use one surface for the main
  content region and dividers inside it; cards are for discrete objects
  (project, integration, preset), not for wrapping entire pages.

## Components

- **Sidebar:** 240px, surface background with a right hairline. Nav item 36px
  tall, 8px radius, 18px Lucide icon, 8px icon gap. Active = Jade Wash fill +
  Jade text + 3px left indicator. Section labels 11px uppercase muted.
- **Title bar:** 44px; app mark (clapperboard glyph) + product name; drag region;
  command search button (pill, 280px) with `⌘K` hint; window controls.
- **Buttons:** height 32px (sm 28, lg 36), radius 8px, 12px horizontal padding.
  Primary = Jade fill, white text. Secondary = white surface, hairline border,
  ink text. Ghost = transparent, steel text, surface hover. Destructive = red
  text/border, red fill only in final confirmation. No shadows.
- **Inputs:** height 32px, radius 8px, hairline border, white surface. Focus =
  Jade border + 2px Jade Wash ring. Labels sit above inputs, 6px gap. Placeholder
  muted. Never use floating labels.
- **Selects:** same as inputs; chevron 16px; menu radius 10px with soft shadow
  in light theme.
- **Tables:** sticky header 36px, recessed background, 11px uppercase labels;
  rows 44px, hairline dividers, hover Recessed, selected Jade Wash. First column
  supports a 4px left accent for star state. Numeric columns right-aligned and
  tabular.
- **Cards:** white surface, 1px hairline, 12px radius, 20px padding. Hover raises
  border contrast only. No drop shadows except modals and menus.
- **Badges/chips:** 20px tall, 999px radius, 11px medium. Star chips use amber/
  blue/gray washes. Status dots are 6px.
- **Empty states:** 48px Lucide icon in a Jade Wash circle, 16px title, 13px
  description, one primary action. Never a bare "No data".
- **Toasts:** bottom-right, 360px, surface, hairline, 12px radius, 4s auto-dismiss,
  icon + message + optional action.
- **Modals:** 520–640px wide, 16px radius, backdrop `rgba(9,10,12,0.4)` with 4px
  blur. Header 20px title, footer right-aligned actions.
- **Command palette:** centered 640px, 12px radius, backdrop blur, grouped results,
  keyboard hints on the right, 48px rows.
- **Detail panel:** 380px, surface, left hairline; header with title + overflow
  menu; metadata rows 32px with label left, value right; note editor with
  autosave indicator.
- **Tooltips:** 240ms delay, 12px radius, ink background, 12px text.

## Motion

- 120–180ms ease-out for hover, focus, selection, and panel transitions.
- Sidebar collapse 200ms; modal enter 160ms scale 0.98→1 + fade.
- Lists use a 30ms stagger on first mount only; never animate on every filter.
- Respect `prefers-reduced-motion`. No parallax, no perpetual decorative loops.

## Content & Tone

- Chinese UI, concise and operational. Verb-first buttons: 新建项目, 关联老项目,
  打开文件夹, 执行归档.
- Prefer concrete nouns over internal jargon. Replace "门牌状态" with
  "项目标记"; explain destructive actions inline.
- Every destructive or irreversible action states exactly what will change,
  where, and how many files.
- File paths always use monospace and are copyable.
