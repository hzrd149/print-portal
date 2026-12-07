// Copy text with the app's usual toasts.
import { toast } from 'sonner';

/**
 * Copies `text` and toasts `<what> copied` (or `success` when given). On
 * failure it toasts how to copy by hand and resolves false.
 */
export async function copyText(text: string, what: string, success?: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(success ?? `${what} copied`);
    return true;
  } catch {
    toast.error('The browser blocked the clipboard', { description: 'Select the text and copy it by hand.' });
    return false;
  }
}
