/**
 * ZES Frost Design System — React component library.
 *
 * Implements the components described in `frostdesign.md`:
 *   GlassCard, GlassStatCard, GlassPanel, GlassButton, GlassBadge,
 *   GlassInput, Bullet, GlassDivider, GlassEmpty, GlassSectionTitle.
 *
 * Semantic intent maps color → meaning:
 *   blue = default · green = success/active · orange = warning · red = error
 */
import React from "react"

/* -------------------------------------------------------------------------- */
/* utils                                                                       */
/* -------------------------------------------------------------------------- */

export const cn = (...classes: (string | false | null | undefined)[]) =>
  classes.filter(Boolean).join(" ")

export type FrostVariant = "blue" | "green" | "orange" | "red"

export type FrostGlow =
  | "none"
  | "indigo"
  | "emerald"
  | "rose"
  | "amber"
  | "cyan"
  | "violet"

/* -------------------------------------------------------------------------- */
/* frost token tables                                                          */
/* -------------------------------------------------------------------------- */

export const frostTokens: Record<
  FrostVariant,
  {
    card: string
    iconBg: string
    iconText: string
    accent: string
    badgeBg: string
    badgeText: string
    bullet: string
    ring: string
  }
> = {
  blue: {
    card: "glass-frost-blue",
    iconBg: "bg-blue-500/15",
    iconText: "text-blue-600 dark:text-blue-300",
    accent: "text-blue-600 dark:text-blue-300",
    badgeBg: "bg-blue-500/15",
    badgeText: "text-blue-700 dark:text-blue-300",
    bullet: "bg-blue-500",
    ring: "ring-blue-500/30"
  },
  green: {
    card: "glass-frost-green",
    iconBg: "bg-emerald-500/15",
    iconText: "text-emerald-600 dark:text-emerald-300",
    accent: "text-emerald-600 dark:text-emerald-300",
    badgeBg: "bg-emerald-500/15",
    badgeText: "text-emerald-700 dark:text-emerald-300",
    bullet: "bg-emerald-500",
    ring: "ring-emerald-500/30"
  },
  orange: {
    card: "glass-frost-orange",
    iconBg: "bg-orange-500/15",
    iconText: "text-orange-600 dark:text-orange-300",
    accent: "text-orange-600 dark:text-orange-300",
    badgeBg: "bg-orange-500/15",
    badgeText: "text-orange-700 dark:text-orange-300",
    bullet: "bg-orange-500",
    ring: "ring-orange-500/30"
  },
  red: {
    card: "glass-frost-red",
    iconBg: "bg-red-500/15",
    iconText: "text-red-600 dark:text-red-300",
    accent: "text-red-600 dark:text-red-300",
    badgeBg: "bg-red-500/15",
    badgeText: "text-red-700 dark:text-red-300",
    bullet: "bg-red-500",
    ring: "ring-red-500/30"
  }
}

const glowStyles: Record<FrostGlow, string> = {
  none: "",
  indigo:
    "shadow-indigo-500/10 hover:shadow-indigo-500/20 border-indigo-500/20 hover:border-indigo-500/30",
  emerald:
    "shadow-emerald-500/10 hover:shadow-emerald-500/20 border-emerald-500/20 hover:border-emerald-500/30",
  rose: "shadow-rose-500/10 hover:shadow-rose-500/20 border-rose-500/20 hover:border-rose-500/30",
  amber:
    "shadow-amber-500/10 hover:shadow-amber-500/20 border-amber-500/20 hover:border-amber-500/30",
  cyan: "shadow-cyan-500/10 hover:shadow-cyan-500/20 border-cyan-500/20 hover:border-cyan-500/30",
  violet:
    "shadow-violet-500/10 hover:shadow-violet-500/20 border-violet-500/20 hover:border-violet-500/30"
}

/* -------------------------------------------------------------------------- */
/* GlassCard                                                                   */
/* -------------------------------------------------------------------------- */

export const GlassCard: React.FC<{
  children: React.ReactNode
  className?: string
  glow?: FrostGlow
  as?: keyof JSX.IntrinsicElements
  onClick?: () => void
}> = ({ children, className, glow = "none", as: Tag = "div", onClick }) => (
  <Tag
    onClick={onClick}
    className={cn(
      "glass-card rounded-xl p-5 transition-all duration-300",
      glowStyles[glow],
      className
    )}>
    {children}
  </Tag>
)

/* -------------------------------------------------------------------------- */
/* GlassPanel — sidebars, toolbars, background surfaces                        */
/* -------------------------------------------------------------------------- */

export const GlassPanel: React.FC<{
  children: React.ReactNode
  className?: string
  strong?: boolean
}> = ({ children, className, strong }) => (
  <div className={cn(strong ? "glass-strong" : "glass", "rounded-xl", className)}>
    {children}
  </div>
)

/* -------------------------------------------------------------------------- */
/* GlassStatCard                                                               */
/* -------------------------------------------------------------------------- */

export const GlassStatCard: React.FC<{
  label: string
  value: string | number
  change?: string
  icon: React.ElementType
  frost: FrostVariant
  trend?: "up" | "down"
  onClick?: () => void
  active?: boolean
  className?: string
}> = ({
  label,
  value,
  change,
  icon: Icon,
  frost,
  trend,
  onClick,
  active,
  className
}) => {
  const t = frostTokens[frost]
  return (
    <div
      role={onClick ? "button" : undefined}
      tabIndex={onClick ? 0 : undefined}
      onClick={onClick}
      onKeyDown={(e) => {
        if (onClick && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault()
          onClick()
        }
      }}
      className={cn(
        "rounded-xl p-4 transition-all duration-300",
        t.card,
        onClick && "cursor-pointer",
        active && `ring-2 ${t.ring}`,
        className
      )}>
      <div className="flex items-start justify-between mb-3">
        <div
          className={cn(
            "size-9 h-9 w-9 rounded-lg flex items-center justify-center backdrop-blur-sm",
            t.iconBg
          )}>
          <Icon className={cn("h-4 w-4", t.iconText)} />
        </div>
        {change ? (
          <span
            className={cn(
              "text-[10px] font-semibold px-2 py-0.5 rounded-full flex items-center gap-0.5",
              t.badgeBg,
              t.badgeText
            )}>
            {trend === "up" ? "↑" : trend === "down" ? "↓" : ""} {change}
          </span>
        ) : null}
      </div>
      <div className={cn("text-2xl font-semibold leading-none mb-1", t.accent)}>
        {value}
      </div>
      <div className="text-[11px] text-gray-600 dark:text-gray-400">{label}</div>
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* Bullet — color indicator dot                                                */
/* -------------------------------------------------------------------------- */

export const Bullet: React.FC<{
  variant?: FrostVariant
  pulse?: boolean
  className?: string
}> = ({ variant = "blue", pulse, className }) => (
  <span
    className={cn(
      "inline-block h-2 w-2 rounded-full shrink-0",
      frostTokens[variant].bullet,
      pulse && "frost-pulse",
      className
    )}
  />
)

/* -------------------------------------------------------------------------- */
/* GlassBadge                                                                  */
/* -------------------------------------------------------------------------- */

export const GlassBadge: React.FC<{
  children: React.ReactNode
  variant?: FrostVariant | "neutral"
  className?: string
}> = ({ children, variant = "neutral", className }) => {
  const tone =
    variant === "neutral"
      ? "text-gray-700 dark:text-gray-300"
      : cn(frostTokens[variant].badgeBg, frostTokens[variant].badgeText)
  return (
    <span
      className={cn(
        "glass-badge inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide",
        tone,
        className
      )}>
      {children}
    </span>
  )
}

/* -------------------------------------------------------------------------- */
/* GlassButton                                                                 */
/* -------------------------------------------------------------------------- */

export const GlassButton: React.FC<
  React.ButtonHTMLAttributes<HTMLButtonElement> & {
    variant?: "neutral" | "primary" | "success" | "destructive"
    size?: "sm" | "md"
    icon?: React.ElementType
  }
> = ({
  variant = "neutral",
  size = "md",
  icon: Icon,
  className,
  children,
  ...props
}) => {
  const base =
    variant === "primary"
      ? "glass-btn-primary"
      : variant === "success"
        ? "glass-btn-success"
        : variant === "destructive"
          ? "glass-btn-destructive"
          : "glass-btn"
  return (
    <button
      {...props}
      className={cn(
        base,
        "inline-flex items-center justify-center gap-1.5 rounded-lg font-medium",
        size === "sm" ? "px-2.5 py-1 text-xs" : "px-3.5 py-2 text-sm",
        className
      )}>
      {Icon ? <Icon className={size === "sm" ? "h-3.5 w-3.5" : "h-4 w-4"} /> : null}
      {children}
    </button>
  )
}

/* -------------------------------------------------------------------------- */
/* GlassInput / GlassSelect                                                    */
/* -------------------------------------------------------------------------- */

export const GlassInput = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement>
>(({ className, ...props }, ref) => (
  <input
    ref={ref}
    {...props}
    className={cn(
      "glass-input rounded-lg px-3 py-1.5 text-sm w-full",
      className
    )}
  />
))
GlassInput.displayName = "GlassInput"

export const GlassSelect = React.forwardRef<
  HTMLSelectElement,
  React.SelectHTMLAttributes<HTMLSelectElement>
>(({ className, children, ...props }, ref) => (
  <select
    ref={ref}
    {...props}
    className={cn(
      "glass-input rounded-lg px-2.5 py-1.5 text-sm cursor-pointer",
      className
    )}>
    {children}
  </select>
))
GlassSelect.displayName = "GlassSelect"

/* -------------------------------------------------------------------------- */
/* Misc                                                                        */
/* -------------------------------------------------------------------------- */

export const GlassDivider: React.FC<{ className?: string }> = ({ className }) => (
  <hr className={cn("glass-divider my-3", className)} />
)

export const GlassSectionTitle: React.FC<{
  children: React.ReactNode
  variant?: FrostVariant
  right?: React.ReactNode
  className?: string
}> = ({ children, variant = "blue", right, className }) => (
  <div className={cn("flex items-center justify-between mb-2", className)}>
    <div className="flex items-center gap-2">
      <Bullet variant={variant} />
      <h3 className="text-xs font-semibold uppercase tracking-wider text-gray-600 dark:text-gray-400">
        {children}
      </h3>
    </div>
    {right}
  </div>
)

export const GlassEmpty: React.FC<{
  icon?: React.ElementType
  title: string
  description?: string
  action?: React.ReactNode
}> = ({ icon: Icon, title, description, action }) => (
  <div className="flex flex-col items-center justify-center py-12 px-6 text-center">
    {Icon ? (
      <div className="glass-badge mb-3 flex h-12 w-12 items-center justify-center rounded-xl">
        <Icon className="h-5 w-5 text-gray-500 dark:text-gray-400" />
      </div>
    ) : null}
    <p className="text-sm font-medium text-gray-700 dark:text-gray-300">{title}</p>
    {description ? (
      <p className="mt-1 max-w-sm text-xs text-gray-500 dark:text-gray-500">
        {description}
      </p>
    ) : null}
    {action ? <div className="mt-4">{action}</div> : null}
  </div>
)
