import { ChevronRightIcon } from 'lucide-react';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { formatOf } from '../../../../napplet/src/formats';
import { cn } from '@/lib/utils';
import { formatBytes } from '@/lib/format';
import { formatWhen, statusGroup, type JobRow } from './job-model';
import { FormatIcon, JobStatusBadge } from './JobStatusBadge';

export interface JobListProps {
  rows: JobRow[];
  onOpen(key: string): void;
  /** Show the server name on each job (when there is more than one server). */
  showServer: boolean;
}

const fileLine = (row: JobRow) =>
  row.record ? `${formatOf(row.record.format)?.label ?? row.record.format} · ${formatBytes(row.record.size)}` : '';

/** Cards on phones, a table on wider screens. */
export function JobList({ rows, onOpen, showServer }: JobListProps) {
  return (
    <>
      <ul className="flex flex-col gap-2 md:hidden" aria-label="Jobs">
        {rows.map((row) => (
          <li key={row.key}>
            <button
              type="button"
              onClick={() => onOpen(row.key)}
              className="paper flex w-full items-start gap-3 p-3 text-left transition-shadow outline-none hover:shadow-lifted focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              <FormatIcon format={row.record?.format} />
              <span className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="flex items-start justify-between gap-2">
                  <span className="truncate font-medium">{row.name}</span>
                  <JobStatusBadge status={row.job.status} className="shrink-0" />
                </span>
                <span className="truncate text-xs text-muted-foreground">
                  {formatWhen(row.job.created)} · {row.job.printer}
                  {showServer && ` · ${row.serverName}`}
                </span>
                {(row.optionsText || row.record) && (
                  <span className="truncate text-xs text-muted-foreground">
                    {[fileLine(row), row.optionsText].filter(Boolean).join(' · ')}
                  </span>
                )}
                {row.job.reason && (
                  <span
                    className={cn(
                      'line-clamp-2 text-xs',
                      statusGroup(row.job.status) === 'failed' ? 'text-destructive' : 'text-muted-foreground',
                    )}
                  >
                    {row.job.reason}
                  </span>
                )}
              </span>
            </button>
          </li>
        ))}
      </ul>
      <div className="paper hidden overflow-hidden md:block">
        <Table className="table-fixed">
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="w-[42%] pl-4">Document</TableHead>
              <TableHead className="w-[26%]">Status</TableHead>
              <TableHead>Printer</TableHead>
              <TableHead>Sent</TableHead>
              <TableHead className="w-8">
                <span className="sr-only">Open</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.key} className="cursor-pointer" onClick={() => onOpen(row.key)}>
                <TableCell className="max-w-0 py-2.5 pl-4">
                  <div className="flex min-w-0 items-center gap-3">
                    <FormatIcon format={row.record?.format} className="size-9" />
                    <div className="flex min-w-0 flex-col">
                      <button
                        type="button"
                        className="truncate rounded text-left font-medium outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpen(row.key);
                        }}
                      >
                        {row.name}
                      </button>
                      <span className="truncate text-xs text-muted-foreground">
                        {[fileLine(row), row.optionsText].filter(Boolean).join(' · ') || 'Printer defaults'}
                      </span>
                    </div>
                  </div>
                </TableCell>
                <TableCell className="whitespace-normal">
                  <div className="flex flex-col items-start gap-1">
                    <JobStatusBadge status={row.job.status} />
                    {row.job.reason && (
                      <span className="line-clamp-2 text-xs text-muted-foreground" title={row.job.reason}>
                        {row.job.reason}
                      </span>
                    )}
                  </div>
                </TableCell>
                <TableCell>
                  <div className="flex flex-col">
                    <span>{row.job.printer}</span>
                    {showServer && <span className="text-xs text-muted-foreground">{row.serverName}</span>}
                  </div>
                </TableCell>
                <TableCell className="text-muted-foreground">{formatWhen(row.job.created)}</TableCell>
                <TableCell>
                  <ChevronRightIcon className="size-4 text-muted-foreground" aria-hidden />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </>
  );
}
