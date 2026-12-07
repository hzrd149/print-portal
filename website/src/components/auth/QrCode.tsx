import qrcode from 'qrcode-generator';
import { cn } from '@/lib/utils';

/** A QR code drawn as one SVG path, dark modules on white for reliable scanning in both themes. */
export function QrCode({ value, label, className }: { value: string; label: string; className?: string }) {
  const qr = qrcode(0, 'L');
  qr.addData(value);
  qr.make();
  const count = qr.getModuleCount();
  let path = '';
  for (let row = 0; row < count; row++)
    for (let col = 0; col < count; col++) if (qr.isDark(row, col)) path += `M${col} ${row}h1v1h-1z`;
  const margin = 2;
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`${-margin} ${-margin} ${count + margin * 2} ${count + margin * 2}`}
      className={cn('rounded-xl bg-white', className)}
      shapeRendering="crispEdges"
    >
      <path d={path} fill="#1f1a15" />
    </svg>
  );
}
