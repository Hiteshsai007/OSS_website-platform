"use client";

import Image from "next/image";
import { useState } from "react";

export function TeamAvatar({
  avatarUrl,
  initials,
  name,
}: {
  avatarUrl: string | null;
  initials: string;
  name: string;
}) {
  const [imageFailed, setImageFailed] = useState(false);
  const showImage = Boolean(avatarUrl) && !imageFailed;

  return (
    <div className="grid size-14 shrink-0 place-items-center overflow-hidden rounded-full border border-border bg-surface-elevated font-mono text-sm font-semibold text-foreground">
      {showImage ? (
        <Image
          alt={`${name} public profile avatar`}
          className="size-full object-cover"
          height={56}
          onError={() => setImageFailed(true)}
          referrerPolicy="no-referrer"
          src={avatarUrl!}
          unoptimized
          width={56}
        />
      ) : (
        <span>{initials}</span>
      )}
    </div>
  );
}
