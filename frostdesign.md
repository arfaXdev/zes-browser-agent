---
category: Dashboard

name: ZES-frost-design
description: Use when implementing glassmorphic UI components — 4-color glass card palette, backdrop blur, and Frost design patterns
metadata:
  origin: ZES
  version: 1.0.0
  source-repo: https://github.com/ZESCODE/Zes-Dashboard
  showcase-url: https://zes-dashboard-showcase.vercel.app/showcase
---


# ZES Frost Design System

Frost glassmorphic design language for all ZES UI surfaces. Built on `backdrop-filter: blur()` with a 4-color semantic palette.

## Frost Color Palette

Four glass color variants, each with light/dark mode support, hover states, and inset shadow polish.

| Variant | Intent | CSS Class | Gradient (dark) | Border |
|---------|--------|-----------|------------------|--------|
| **Blue** | Default / Primary | `.glass-frost-blue` | `rgba(59,130,246,0.12)→(37,99,235,0.06)` | `rgba(59,130,246,0.25)` |
| **Green** | Active / Success | `.glass-frost-green` | `rgba(34,197,94,0.12)→(16,185,129,0.06)` | `rgba(34,197,94,0.25)` |
| **Orange** | Warning | `.glass-frost-orange` | `rgba(249,115,22,0.12)→(234,88,12,0.06)` | `rgba(249,115,22,0.25)` |
| **Red** | Error / Destructive | `.glass-frost-red` | `rgba(239,68,68,0.12)→(220,38,38,0.06)` | `rgba(239,68,68,0.25)` |

### Light Mode Overrides

Each frost class has a `:root:not(.dark)` variant with higher opacity and white inset highlight:

```
:root:not(.dark) .glass-frost-green  → bg rgba(34,197,94,0.14), border rgba(34,197,94,0.3), white inset shine
:root:not(.dark) .glass-frost-blue   → bg rgba(59,130,246,0.12), border rgba(59,130,246,0.28), white inset shine
:root:not(.dark) .glass-frost-orange → bg rgba(249,115,22,0.12), border rgba(249,115,22,0.28), white inset shine
:root:not(.dark) .glass-frost-red    → bg rgba(239,68,68,0.12),  border rgba(239,68,68,0.28),  white inset shine
```

### Hover States

All frost cards intensify on hover: background opacity +50%, border opacity +60%, shadow depth doubles (4px→8px spread).

## Glass Utility Classes

All classes defined in `app/globals.css` from ZESCODE/Zes-Dashboard.

| Class | `backdrop-filter` | Use Case |
|-------|-------------------|----------|
| `.glass` | `blur(12px)` | Base glass panel |
| `.glass-strong` | `blur(16px)` | Elevated panels, modals |
| `.glass-card` | `blur(20px)` | Cards (with white inset highlight) |
| `.glass-btn` | `blur(8px)` | Neutral button surface |
| `.glass-btn-primary` | `blur(8px)` + indigo→violet gradient | Primary action |
| `.glass-btn-success` | `blur(8px)` + emerald→teal gradient | Success action |
| `.glass-btn-destructive` | `blur(8px)` + rose→red gradient | Destructive action |
| `.glass-badge` | `blur(4px)` | Tag / chip |
| `.glass-input` | `blur(8px)` | Text input field |
| `.glass-divider` | — | Gradient `transparent→fg/10→transparent` |

### Dark Mode Behavior

All glass classes have `.dark` overrides that reduce opacity and lighten borders:
- Glass backgrounds → `rgba(255,255,255,0.06–0.14)`
- Frost backgrounds → `linear-gradient` at 12–18% opacity
- Borders → `rgba(255,255,255,0.1–0.15)`
- Shadows → deeper `rgba(0,0,0,0.3–0.35)`

## CSS Variables

```css
/* Tailwind @theme tokens from app/globals.css */
--color-success: oklch(0.7775 0.2447 144.9);   /* green */
--color-warning: oklch(0.769 0.188 70.08);     /* orange/amber */
--color-destructive: oklch(0.5961 0.2006 36.48); /* red (dark) */
--color-primary: oklch(0.4703 0.2364 263.19);   /* blue (dark) */
```

These are mapped in `@theme inline { }` so Tailwind classes like `bg-success`, `text-warning`, `border-destructive` work directly.

## React Components

### GlassCard (from Zesco Dashboard showcase)

```tsx
function GlassCard({
  children, className, glow = "none"
}: {
  children: React.ReactNode;
  className?: string;
  glow?: "none" | "indigo" | "emerald" | "rose" | "amber" | "cyan" | "violet";
}) {
  const glowStyles: Record<string, string> = {
    none: "",
    indigo: "shadow-indigo-500/10 hover:shadow-indigo-500/20 border-indigo-500/20 hover:border-indigo-500/30",
    emerald: "shadow-emerald-500/10 hover:shadow-emerald-500/20 border-emerald-500/20 hover:border-emerald-500/30",
    rose: "shadow-rose-500/10 hover:shadow-rose-500/20 border-rose-500/20 hover:border-rose-500/30",
    amber: "shadow-amber-500/10 hover:shadow-amber-500/20 border-amber-500/20 hover:border-amber-500/30",
    cyan: "shadow-cyan-500/10 hover:shadow-cyan-500/20 border-cyan-500/20 hover:border-cyan-500/30",
    violet: "shadow-violet-500/10 hover:shadow-violet-500/20 border-violet-500/20 hover:border-violet-500/30",
  };
  return (
    <div className={cn("glass-card rounded-xl p-5 transition-all duration-300", glowStyles[glow], className)}>
      {children}
    </div>
  );
}
```

### GlassStatCard (frost variant stat block)

```tsx
const statFrost: Record<string, {
  card: string; iconBg: string; iconText: string; accent: string; badgeBg: string; badgeText: string;
}> = {
  blue: { card: "glass-frost-blue", iconBg: "bg-blue-500/15", iconText: "text-blue-300",
          accent: "text-blue-300", badgeBg: "bg-blue-500/15", badgeText: "text-blue-300" },
  green: { card: "glass-frost-green", iconBg: "bg-emerald-500/15", iconText: "text-emerald-300",
           accent: "text-emerald-300", badgeBg: "bg-emerald-500/15", badgeText: "text-emerald-300" },
  orange: { card: "glass-frost-orange", iconBg: "bg-orange-500/15", iconText: "text-orange-300",
            accent: "text-orange-300", badgeBg: "bg-orange-500/15", badgeText: "text-orange-300" },
  red: { card: "glass-frost-red", iconBg: "bg-red-500/15", iconText: "text-red-300",
         accent: "text-red-300", badgeBg: "bg-red-500/15", badgeText: "text-red-300" },
};

function GlassStatCard({ label, value, change, icon: Icon, frost, trend }: {
  label: string; value: string; change: string; icon: React.ElementType;
  frost: "blue" | "green" | "orange" | "red"; trend?: "up" | "down";
}) {
  const t = statFrost[frost];
  return (
    <div className={cn("rounded-xl p-5 transition-all duration-300", t.card)}>
      <div className="flex items-start justify-between mb-3">
        <div className={cn("size-9 rounded-lg flex items-center justify-center backdrop-blur-sm", t.iconBg)}>
          <Icon className={cn("size-4", t.iconText)} />
        </div>
        <span className={cn("text-[10px] font-semibold px-2 py-0.5 rounded-full flex items-center gap-0.5",
          t.badgeBg, t.badgeText)}>
          {trend === "up" ? "↑" : "↓"} {change}
        </span>
      </div>
      <div className={cn("text-2xl font-display mb-0.5", t.accent)}>{value}</div>
      <div className="text-[11px] text-foreground/70">{label}</div>
    </div>
  );
}
```

### DashboardCard (ZES Cyber Dashboard)

```tsx
const frostBg = {
  default: "bg-primary/5",       /* blue tint */
  success: "bg-success/5",      /* green tint */
  warning: "bg-warning/5",      /* orange tint */
  destructive: "bg-destructive/5", /* red tint */
};
<Card className={cn(frostBg[intent], className)}>
```

### DashboardStat (ZES Cyber Dashboard)

```tsx
const getFrostBg = () => {
  if (intent === "positive") return "bg-success/5";
  if (intent === "negative") return "bg-destructive/5";
  if (intent === "warning") return "bg-warning/5";
  return "bg-primary/5";
};
```

### Bullet (color indicator dot)

```tsx
const bulletVariants = {
  default: "bg-primary",       /* blue dot */
  success: "bg-success",       /* green dot */
  warning: "bg-warning",       /* orange dot */
  destructive: "bg-destructive", /* red dot */
};
```

## Tailwind Configuration

Tailwind CSS v4 is used across all ZES projects. The `@theme inline` directive maps CSS variables to utility classes:

```css
@import "tailwindcss";
@import "tw-animate-css";

@theme inline {
  --color-success: var(--success);
  --color-warning: var(--warning);
  --color-primary: var(--primary);
  --color-destructive: var(--destructive);
}
```

## File Locations

| File | Purpose |
|------|---------|
| `app/globals.css` | All glass + frost CSS classes, CSS variables, @theme tokens |
| `app/showcase/page.tsx` | Full component showcase with GlassCard, GlassStatCard, color palette demo |
| `components/dashboard/card/index.tsx` | DashboardCard component using frostBg Tailwind |
| `components/dashboard/stat/index.tsx` | DashboardStat component using getFrostBg |
| `components/ui/bullet.tsx` | Bullet indicator with 4-color variants |
| `components/ui/card.tsx` | Base Card shadcn component |

## Usage Guidelines

1. **Frost cards** → Use `.glass-frost-{color}` for stat cards, feature panels, and callout blocks
2. **Glass panels** → Use `.glass-card` for generic content cards, `.glass` for sidebars/backgrounds
3. **Buttons** → Use `.glass-btn-{variant}` for action buttons in glass contexts
4. **Semantic intent** maps color → meaning: `blue=default`, `green=success/active`, `orange=warning`, `red=destructive/error`
5. **Always pair** frost cards with the matching `Bullet` component and tinted icon backgrounds
6. **Accessibility** → Ensure sufficient contrast: frost cards use `text-{color}-300` (dark mode) and inherit body text in light mode
7. **Performance** → `backdrop-filter: blur()` can be GPU-intensive; use `will-change: transform` on animated variants
8. **Tailwind v4** → Use `@theme inline` for custom color tokens, not `tailwind.config.ts` (Tailwind CSS v4 drops the legacy config file)
