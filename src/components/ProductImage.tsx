import React, { useEffect, useState } from 'react';
import { Package } from 'lucide-react';

interface ProductImageProps {
  src?: string | null;
  alt: string;
  className?: string;
  fallbackIconClassName?: string;
  showPlaceholderLabel?: boolean;
}

/**
 * Clean, consistent studio product image renderer:
 * - Always uses `object-contain` centered inside pure white containers (never stretches or crops).
 * - Displays a clean neutral placeholder if the image is unavailable or fails to load.
 */
export const ProductImage: React.FC<ProductImageProps> = ({
  src,
  alt,
  className = '',
  fallbackIconClassName = 'h-7 w-7 text-[#9EA29A]',
  showPlaceholderLabel = false,
}) => {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || !src.trim() || failed) {
    return (
      <div
        className="flex h-full w-full flex-col items-center justify-center gap-1 bg-white text-center"
        role="img"
        aria-label={alt}
      >
        <Package className={fallbackIconClassName} />
        {showPlaceholderLabel && (
          <span className="text-[10px] font-medium text-[#8E938B]">
            Image pending
          </span>
        )}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`product-image ${className}`.trim()}
    />
  );
};
