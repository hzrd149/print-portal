import { useContext } from 'react';
import { SignInContext, type SignInControl } from '@/providers/sign-in-context';

export function useSignIn(): SignInControl {
  const value = useContext(SignInContext);
  if (!value) throw Error('useSignIn must be used inside <SignInProvider>');
  return value;
}
