import { UserIcon } from 'lucide-react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { useProfile } from '@/hooks/useProfile';

/** A stable warm hue per key, so fallbacks are told apart at a glance. */
function keyHue(pubkey: string) {
  return parseInt(pubkey.slice(0, 6), 16) % 360 || 0;
}

export interface UserAvatarProps {
  pubkey: string;
  size?: 'sm' | 'default' | 'lg';
  className?: string;
}

/** The kind-0 picture, falling back to the first letter of the name on a colored disc. */
export function UserAvatar({ pubkey, size = 'default', className }: UserAvatarProps) {
  const profile = useProfile(pubkey);
  const initial = profile.named ? (profile.name.match(/\p{L}|\p{N}/u)?.[0] ?? '?') : '';
  return (
    <Avatar size={size} className={className}>
      {profile.picture && <AvatarImage src={profile.picture} alt="" referrerPolicy="no-referrer" loading="lazy" />}
      <AvatarFallback
        className="font-heading font-semibold uppercase"
        style={{ background: `oklch(0.86 0.07 ${keyHue(pubkey)})`, color: `oklch(0.32 0.06 ${keyHue(pubkey)})` }}
      >
        {initial || <UserIcon className="size-1/2" aria-hidden />}
      </AvatarFallback>
    </Avatar>
  );
}
