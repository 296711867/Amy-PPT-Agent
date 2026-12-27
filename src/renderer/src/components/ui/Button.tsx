import { cn } from '@renderer/lib/utils'
import React from 'react'

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'default' | 'secondary' | 'destructive' | 'outline' | 'ghost'
  size?: 'sm' | 'md' | 'lg'
}

export function Button({
  className,
  variant = 'default',
  size = 'md',
  ...props
}: ButtonProps): React.JSX.Element {
  return (
    <button
      className={cn(
        'inline-flex items-center justify-center whitespace-nowrap rounded-xl font-medium leading-none transition-all',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        'disabled:pointer-events-none disabled:opacity-50 disabled:grayscale',
        '[&_svg]:shrink-0',
        'cursor-pointer',
        {
          'bg-primary text-primary-foreground shadow-[0_4px_12px_-2px_rgb(var(--ui-shadow-color)/0.22),inset_0_1px_0_rgb(255_255_255/0.16)] hover:bg-[var(--ui-action-hover)]':
            variant === 'default',
          'border border-border/80 bg-[var(--ui-surface-muted)] text-foreground hover:border-[var(--ui-border-strong)] hover:bg-[var(--ui-hover)]':
            variant === 'secondary',
          'bg-destructive text-destructive-foreground shadow-[0_4px_12px_-2px_rgb(var(--ui-shadow-color)/0.2)] hover:bg-[var(--ui-danger-hover)]':
            variant === 'destructive',
          'soft-btn text-foreground': variant === 'outline',
          'bg-transparent text-muted-foreground hover:bg-[var(--ui-hover)] hover:text-accent-foreground shadow-none':
            variant === 'ghost'
        },
        {
          'h-9 px-4 text-sm': size === 'sm',
          'h-11 px-5 text-sm': size === 'md',
          'h-12 px-7 text-base': size === 'lg'
        },
        className
      )}
      {...props}
    />
  )
}
