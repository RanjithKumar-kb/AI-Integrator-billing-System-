import React, { useState } from 'react';
import { SWATCH_STYLES, SwatchColor } from '../types/pos';
import { getInitials } from '../utils/billing';

interface ProductMediaTileProps {
  name: string;
  imageUrl?: string;
  color: SwatchColor;
  className?: string;
  showImage?: boolean;
  compact?: boolean;
}

export const ProductMediaTile: React.FC<ProductMediaTileProps> = ({
  name,
  imageUrl,
  color,
  className = '',
  showImage = true,
  compact = false,
}) => {
  const [failed, setFailed] = useState(false);
  const swatch = SWATCH_STYLES[color] ?? SWATCH_STYLES.slate;

  if (showImage && imageUrl && !failed) {
    return (
      <div className={`relative overflow-hidden bg-slate-100 dark:bg-slate-800 ${className}`}>
        <img
          src={imageUrl}
          alt={name}
          referrerPolicy="no-referrer"
          loading="lazy"
          onError={() => setFailed(true)}
          className="h-full w-full object-cover"
        />
      </div>
    );
  }

  return (
    <div
      className={`relative flex items-center justify-center overflow-hidden ${swatch.tileBg} ${swatch.tileText} ${className}`}
    >
      <span
        aria-hidden="true"
        className={`absolute inset-x-0 top-0 h-1 ${swatch.bar}`}
      />
      <span
        className={`font-display font-semibold tracking-tight opacity-85 ${
          compact ? 'text-xs' : 'text-lg'
        }`}
      >
        {getInitials(name)}
      </span>
    </div>
  );
};
