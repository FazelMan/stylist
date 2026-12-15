// Adapted from shadcn/ui (new-york-v4/button). See LICENSE.shadcn.
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { isValidElement, type ButtonHTMLAttributes, type ReactNode } from 'react';

export const buttonVariants = cva(
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl text-sm font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        primary: 'bg-brand-600 text-white hover:bg-brand-700',
        secondary: 'border border-gray-300 bg-white text-gray-900 hover:bg-gray-50',
        ghost: 'text-brand-700 hover:bg-brand-50',
        destructive: 'bg-red-700 text-white hover:bg-red-800',
      },
      size: { default: 'px-4 py-2', lg: 'min-h-12 px-6 text-base', icon: 'size-11' },
    },
    defaultVariants: { variant: 'primary', size: 'default' },
  },
);

export interface ButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  loading?: boolean;
  asChild?: boolean;
}

export function Button({
  variant,
  size,
  loading = false,
  asChild = false,
  className,
  children,
  disabled,
  ...props
}: ButtonProps) {
  const styles = twMerge(clsx(buttonVariants({ variant, size }), className));
  if (asChild && !disabled && !loading)
    return (
      <Slot data-slot="button" className={styles} {...props}>
        {children}
      </Slot>
    );
  return (
    <button
      type="button"
      data-slot="button"
      {...props}
      className={styles}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
    >
      {loading && (
        <span
          aria-hidden
          className="size-4 animate-spin rounded-full border-2 border-current border-t-transparent"
        />
      )}
      {asChild && isValidElement<{ children?: ReactNode }>(children)
        ? children.props.children
        : children}
    </button>
  );
}
