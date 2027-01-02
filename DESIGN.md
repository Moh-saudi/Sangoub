---
name: Sangoub (سنجوب)
description: Hyperlocal delivery storefront and merchant/courier/admin operations platform (RTL Arabic-first)
colors:
  primary: "#FF5900"
  primary-hover: "#b83f00"
  primary-soft: "#fff0e7"
  on-primary: "#2D3142"
  ink: "#0F172A"
  muted: "#64748B"
  canvas: "#F8FAFC"
  surface: "#FFFFFF"
  subtle: "#edf2f3"
  line: "#E2E8F0"
  teal: "#08766b"
  focus: "#007d92"
  success: "#047857"
  success-soft: "#ECFDF5"
  warning: "#B45309"
  warning-ink: "#92400E"
  warning-soft: "#FFFBEB"
  danger: "#BE123C"
  danger-soft: "#FFF1F2"
typography:
  display:
    fontFamily: "Cairo, system-ui, -apple-system, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 800
    lineHeight: 1.35
    letterSpacing: "-0.02em"
  headline:
    fontFamily: "Cairo, system-ui, -apple-system, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 800
    lineHeight: 1.4
  title:
    fontFamily: "Cairo, system-ui, -apple-system, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 700
    lineHeight: 1.45
  body:
    fontFamily: "Tajawal, system-ui, -apple-system, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 500
    lineHeight: 1.8
  label:
    fontFamily: "Tajawal, system-ui, -apple-system, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 700
    lineHeight: 1.4
rounded:
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "20px"
  pill: "9999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "24px"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.surface}"
    rounded: "{rounded.md}"
    height: "40px"
    padding: "0 16px"
  button-primary-hover:
    backgroundColor: "{colors.primary-hover}"
  button-secondary:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    height: "40px"
    padding: "0 14px"
  card-operate:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.lg}"
    padding: "{spacing.lg}"
  input-control:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    height: "40px"
---

## Overview

Sangoub (سنجوب) is an Arabic-first (`dir="rtl"`) local commerce and delivery platform operating across two distinct surface modes:

- **Storefront (Persuade / Browse):** Warm, food-and-grocery-forward mobile-first storefront (`src/storefront/`) with high-clarity product imagery, instant cart controls, and real-time delivery zone validation.
- **Merchant, Courier & Admin Portals (Operate):** Crisp, high-scanability operational dashboards (`src/components/RestaurantPortal.tsx`, `OffersManager.tsx`, `MerchantOrdersKanban.tsx`, `AdminWorkspace.tsx`) designed for fast pricing, stock, offer, and order execution.

## Colors

- **Primary Accent:** `#FF5900` (`--color-primary`), hover `#b83f00` (`--color-primary-hover`), soft tint `#fff0e7` (`--color-primary-soft`). Used strictly for primary CTAs, active selection highlights, and brand anchors.
- **Neutrals & Surfaces:** Slate-anchored light surfaces — canvas `#F8FAFC`, elevated card surface `#FFFFFF`, hairline border `#E2E8F0`, primary ink `#0F172A`, muted secondary copy `#64748B`.
- **Semantic Roles:** Emerald (`emerald-700` / `emerald-50`) for live/in-stock/approved states; Amber (`amber-700` / `amber-50`) for pending review or low stock; Rose (`rose-700` / `rose-50`) for out-of-stock, rejected, or destructive actions; Teal `#08766b` and Focus `#007d92` for focus rings (`3px solid #007d92`, `outline-offset: 4px`) and text selection.

## Typography

- **Arabic-first Dual Stack:** `Cairo` (`--font-heading`) for headings, titles, and numeric badges; `Tajawal` (`--font-body` / `--font-ui`) for body copy, form labels, and table cells.
- **Tabular Numerals:** Prices (`EGP` / `ج.م`), quantities, discount percentages, and order counters use `font-mono` / tabular alignment so columns scan cleanly.
- **Scale & Readability:** Avoid sub-`10px` operational copy; keep card titles at `14px` (`text-sm font-extrabold`), table/control text at `12px–13px`, and line-height `1.4–1.8` for Arabic diacritics and ascenders.

## Layout

- **RTL-First (`dir="rtl"`):** Navigation, search icons, drawers, and table alignment follow right-to-left reading order.
- **Operate Page Structure:** Every merchant management page follows a two-bar top structure maximum:
  1. Compact page header with primary action buttons and inline clickable status filter chips.
  2. Single unified search, filter, and view-mode (`cards` / `table`) toolbar.
  Never stack 3–4 redundant filter/KPI rows above operational content.
- **Responsive Grids:** `grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4` for product/offer cards; horizontal scroll containers (`overflow-x-auto`) for dense tables and category strips on mobile.

## Elevation & Depth

- **Single-Layer Elevation:** Use a clean `1px` border (`border-slate-200`) on white `#FFFFFF` cards over `#F8FAFC` canvas. Avoid stacking wide drop shadows on top of `1px` borders ("ghost cards").
- **Modals & Dialogs:** `rounded-2xl` or `rounded-3xl` with `bg-slate-900/60 backdrop-blur-xs` scrim and `shadow-2xl`.

## Shapes

- **Cards & Containers:** `16px` (`rounded-2xl`) for operational cards and toolbars; `12px` (`rounded-xl`) for buttons, inputs, and media frames; `8px` (`rounded-lg`) for compact status chips and inline badges.
- **Media Frames:** Product and offer thumbnails use `bg-slate-50 border-b border-slate-100` with `object-contain` padding (`p-2.5`) so retail packaging and food items never get cropped awkwardly.

## Components

- **Product & Offer Media (`MerchantProductImage`):** Always render via `MerchantProductImage` with `onError` primary-to-curated fallback and a clean `Package` placeholder when unavailable. Never render raw `<img>` without fallback or emoji placeholders (`🛍️`, `🍽️`).
- **Touch & Click Targets:** Operational action buttons in cards and toolbars maintain at least `36px–40px` (`h-9` / `h-10` / `w-9 h-9`) hit areas. Image edit triggers remain visibly accessible on touch devices instead of hover-only.
- **Inline Editing:** Direct price/stock editors support `Enter` to save, `Escape` to cancel, and explicit Save (`Check`) / Cancel (`X`) buttons.

- **Sections List (`PortalNav`):** The administration and the partners' dashboard share one list: white surface, `Cairo` 14px names (15px on a phone), 20px icons, 40px rows (46px on a phone), the open page on `primary-soft`. Groups fold under their title and a folded group still shows its count. Add a section to the groups, never a second menu; no two sections share an icon.

## Do's and Don'ts

- **Do** use `lucide-react` icons consistently across tabs, status pills, and action buttons.
- **Do** derive filter categories dynamically from the store's actual products with live counts.
- **Do** update React state + `localStorage` cache optimistically alongside Supabase writes so merchant actions reflect immediately.
- **Don't** use Unicode emojis (`🟡`, `🟢`, `🔴`, `⚠️`, `🚫`, `👋`, `⭐`, `📊`) as UI icons in dashboards, tabs, or dropdowns.
- **Don't** place dark gradient vignettes or 4+ stacked badges on top of product photos in operational cards.
- **Don't** hide a merchant's own products or offers when their store is temporarily paused/closed.
