/*
 * Letter Forge's few additions (copied from the print napplet) to the website's shadcn kit (`@/components/ui`).
 * Inputs keep the compact 32px height and 14px text at every frame size.
 * Selects and checkboxes stay native: small, keyboard- and touch-friendly at
 * any frame size, and a disabled <fieldset> disables them while the napplet
 * is busy.
 */
import type { ComponentProps } from 'react';
import { ChevronDownIcon } from 'lucide-react';
import { Input as WebInput } from '@/components/ui/input';
import { Textarea as WebTextarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';

/** The website's Input at applet density: 32px tall, 14px text at every frame size. */
export function Input({ className, ...props }: ComponentProps<typeof WebInput>) {
  return <WebInput className={cn('h-8 text-sm md:text-sm', className)} {...props} />;
}

/** The website's Textarea with 14px text at every frame size. */
export function Textarea({ className, ...props }: ComponentProps<typeof WebTextarea>) {
  return <WebTextarea className={cn('text-sm md:text-sm', className)} {...props} />;
}

/** A native <select> drawn like the website's inputs (shadcn's native-select). */
export function NativeSelect({ className, children, ...props }: ComponentProps<'select'>) {
  return (
    <div
      className={cn('group/native-select relative w-full min-w-0 has-[select:disabled]:opacity-50', className)}
      data-slot="native-select-wrapper"
    >
      <select
        data-slot="native-select"
        className="h-8 w-full min-w-0 appearance-none rounded-md border border-input bg-transparent py-1 pr-8 pl-2.5 text-sm shadow-xs transition-[color,box-shadow] outline-none select-none selection:bg-primary selection:text-primary-foreground placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:cursor-not-allowed aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 dark:bg-input/30 dark:hover:bg-input/50 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40"
        {...props}
      >
        {children}
      </select>
      <ChevronDownIcon
        className="pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2 text-muted-foreground select-none"
        aria-hidden
      />
    </div>
  );
}

/** One `<input type="checkbox">` drawn like the website's checkbox (`.checkbox` in styles.css). */
export function CheckBox({ className, ...props }: Omit<ComponentProps<'input'>, 'type'>) {
  return <input type="checkbox" className={cn('checkbox', className)} {...props} />;
}
