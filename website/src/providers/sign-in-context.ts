import { createContext } from 'react';

export interface SignInControl {
  /** Open the sign-in dialog (also used to switch or add accounts). */
  openSignIn(): void;
}

export const SignInContext = createContext<SignInControl | null>(null);
