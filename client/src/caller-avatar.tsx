import { useMemo } from 'react';
import './caller-avatar.css';

/**
 * Static avatar for a fictional voice caller (avatars lane, ticket 06/07).
 *
 * Purely presentational: maps an opaque encounter ID to a pre-generated
 * static image in client/public/avatars/. No runtime generation, no
 * network, no audio. The mapping carries NO truth: every encounter —
 * scam or legitimate — gets an equally friendly, equally goofy portrait,
 * so the image can never hint at the caller's classification.
 *
 * Alt text stays fictional ("Fictional caller portrait") — no spoiler.
 */

/** Opaque encounter ID → static asset path. Unknown IDs get the neutral fallback. */
const AVATAR_BY_ENCOUNTER: Record<string, string> = {
  'call-a': '/avatars/caller-a.webp',
  'call-b': '/avatars/caller-b.webp',
  'call-c': '/avatars/caller-c.webp',
  'call-d': '/avatars/caller-d.webp',
};

const FALLBACK_AVATAR = '/avatars/caller-neutral.webp';

export interface CallerAvatarProps {
  /** Opaque scheduler encounter ID (e.g. 'call-a'); never treated as truth. */
  encounterId: string | null | undefined;
  /** Display label from the scheduler view; rendered verbatim next to the avatar. */
  callerName?: string | null;
  /** True while the call is ringing — adds the bouncing ring accent. */
  ringing?: boolean;
}

export function avatarSrcForEncounter(encounterId: string | null | undefined): string {
  if (!encounterId) return FALLBACK_AVATAR;
  return AVATAR_BY_ENCOUNTER[encounterId] ?? FALLBACK_AVATAR;
}

export function CallerAvatar({ encounterId, callerName, ringing = false }: CallerAvatarProps) {
  const src = useMemo(() => avatarSrcForEncounter(encounterId), [encounterId]);
  return (
    <div
      className={ringing ? 'caller-avatar caller-avatar--ringing' : 'caller-avatar'}
      data-testid="caller-avatar"
      data-ringing={ringing ? 'true' : 'false'}
    >
      <img
        className="caller-avatar__img"
        src={src}
        alt="Fictional caller portrait"
        width={72}
        height={72}
        draggable={false}
      />
      {callerName ? (
        <span className="caller-avatar__name" data-testid="caller-avatar-name">
          {callerName}
        </span>
      ) : null}
    </div>
  );
}
