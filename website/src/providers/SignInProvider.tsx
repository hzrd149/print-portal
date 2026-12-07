import { useState, type ReactNode } from 'react';
import { SignInDialog } from '@/components/auth/SignInDialog';
import { SignInContext } from './sign-in-context';

/** One sign-in dialog for the whole app, opened through `useSignIn()`. */
export function SignInProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <SignInContext value={{ openSignIn: () => setOpen(true) }}>
      {children}
      <SignInDialog open={open} onOpenChange={setOpen} />
    </SignInContext>
  );
}
