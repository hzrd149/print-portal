import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';

const ALL = '__all__';

/** A compact select for a list filter; `undefined` means "all". */
export function FilterSelect({
  label,
  allLabel,
  value,
  options,
  onChange,
  className,
}: {
  label: string;
  allLabel: string;
  value: string | undefined;
  options: { value: string; label: string }[];
  onChange(value: string | undefined): void;
  className?: string;
}) {
  const items = [{ value: ALL, label: allLabel }, ...options];
  // A value from the URL that the list does not know still shows (and can be cleared).
  if (value && !options.some((o) => o.value === value)) items.push({ value, label: value });
  return (
    <Select
      items={items}
      value={value ?? ALL}
      onValueChange={(next) => onChange(next === ALL || next == null ? undefined : String(next))}
    >
      <SelectTrigger size="sm" aria-label={label} className={cn('min-w-36', className)}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {items.map((item) => (
          <SelectItem key={item.value} value={item.value}>
            {item.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
