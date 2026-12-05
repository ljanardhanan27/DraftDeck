import React, { useState } from 'react';

interface BrawlerAvatarProps {
  brawlerId: number;
  name: string;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_CLASSES = {
  sm: 'h-10 w-10 text-xs',
  md: 'h-14 w-14 text-sm',
  lg: 'h-16 w-16 text-base',
};

export const BrawlerAvatar: React.FC<BrawlerAvatarProps> = ({
  brawlerId,
  name,
  size = 'md',
  className = '',
}) => {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div
        className={`flex items-center justify-center rounded-xl border-2 border-slate-600 bg-slate-800 font-black uppercase text-slate-200 ${SIZE_CLASSES[size]} ${className}`}
        title={name}
      >
        {name.slice(0, 2)}
      </div>
    );
  }

  return (
    <img
      src={`https://cdn.brawlify.com/brawlers/borders/${brawlerId}.png`}
      alt={name}
      loading="lazy"
      onError={() => setFailed(true)}
      className={`rounded-xl object-cover shadow-md ${SIZE_CLASSES[size]} ${className}`}
    />
  );
};
