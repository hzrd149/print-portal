import { SearchIcon, XIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@/components/ui/input-group';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { hasFilters, STATUS_GROUPS, type JobFilters, type StatusGroup } from './job-model';

export interface JobFiltersBarProps {
  filters: JobFilters;
  onChange(change: Partial<JobFilters>): void;
  printers: string[];
  servers: { pubkey: string; name: string }[];
}

/** Search, status chips, and printer, server and date filters. */
export function JobFiltersBar({ filters, onChange, printers, servers }: JobFiltersBarProps) {
  const printerItems = [{ value: '', label: 'All printers' }, ...printers.map((p) => ({ value: p, label: p }))];
  const serverItems = [
    { value: '', label: 'All servers' },
    ...servers.map((s) => ({ value: s.pubkey, label: s.name })),
  ];
  return (
    <section className="flex flex-col gap-3" aria-label="Filter jobs">
      <InputGroup className="h-10 bg-card">
        <InputGroupAddon>
          <SearchIcon aria-hidden />
        </InputGroupAddon>
        <InputGroupInput
          type="search"
          placeholder="Search by file name, printer or job id"
          aria-label="Search jobs"
          value={filters.q}
          onChange={(e) => onChange({ q: e.target.value })}
        />
        {filters.q && (
          <InputGroupAddon align="inline-end">
            <InputGroupButton size="icon-xs" aria-label="Clear search" onClick={() => onChange({ q: '' })}>
              <XIcon />
            </InputGroupButton>
          </InputGroupAddon>
        )}
      </InputGroup>
      <div className="-mx-4 overflow-x-auto px-4 md:mx-0 md:px-0">
        <ToggleGroup
          variant="outline"
          size="sm"
          value={filters.status ? [filters.status] : ['all']}
          onValueChange={(values) => {
            const next = values.find((v) => v !== (filters.status ?? 'all'));
            if (next === undefined) return;
            onChange({ status: next === 'all' ? undefined : (next as StatusGroup) });
          }}
          aria-label="Status"
          className="w-max"
        >
          <ToggleGroupItem value="all" className="rounded-full px-3">
            All
          </ToggleGroupItem>
          {STATUS_GROUPS.map((g) => (
            <ToggleGroupItem key={g.value} value={g.value} className="rounded-full px-3">
              {g.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-end">
        {printers.length > 1 && (
          <Field label="Printer">
            <Select
              items={printerItems}
              value={filters.printer ?? ''}
              onValueChange={(v) => onChange({ printer: (v as string) || undefined })}
            >
              <SelectTrigger className="w-full sm:w-44" aria-label="Printer">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {printerItems.map((i) => (
                  <SelectItem key={i.value} value={i.value}>
                    {i.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        )}
        {servers.length > 1 && (
          <Field label="Server">
            <Select
              items={serverItems}
              value={filters.server ?? ''}
              onValueChange={(v) => onChange({ server: (v as string) || undefined })}
            >
              <SelectTrigger className="w-full sm:w-44" aria-label="Server">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {serverItems.map((i) => (
                  <SelectItem key={i.value} value={i.value}>
                    {i.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        )}
        <Field label="From">
          <Input
            type="date"
            className="w-full sm:w-40"
            value={filters.from ?? ''}
            max={filters.to}
            onChange={(e) => onChange({ from: e.target.value || undefined })}
          />
        </Field>
        <Field label="To">
          <Input
            type="date"
            className="w-full sm:w-40"
            value={filters.to ?? ''}
            min={filters.from}
            onChange={(e) => onChange({ to: e.target.value || undefined })}
          />
        </Field>
        {hasFilters(filters) && (
          <Button
            variant="ghost"
            className="col-span-2 justify-self-start"
            onClick={() =>
              onChange({
                q: '',
                status: undefined,
                printer: undefined,
                server: undefined,
                from: undefined,
                to: undefined,
              })
            }
          >
            <XIcon />
            Clear filters
          </Button>
        )}
      </div>
    </section>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Label className="flex min-w-0 flex-col items-stretch gap-1 text-xs font-medium text-muted-foreground">
      {label}
      {children}
    </Label>
  );
}
