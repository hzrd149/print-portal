import type { ComponentProps } from 'react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { Button } from '@/components/ui/button';

/**
 * A button with a tooltip, for icon buttons and toolbar buttons whose label
 * hides in compact frames. The tip doubles as the accessible name unless an
 * aria-label is given.
 */
export function TipButton({ tip, children, ...props }: ComponentProps<typeof Button> & { tip: string }) {
  return (
    <Tooltip>
      <TooltipTrigger render={<Button aria-label={tip} {...props} />}>{children}</TooltipTrigger>
      <TooltipContent>{tip}</TooltipContent>
    </Tooltip>
  );
}
