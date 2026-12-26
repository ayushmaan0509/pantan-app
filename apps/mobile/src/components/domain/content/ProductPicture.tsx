import { memo, useState } from 'react';
import { Image } from 'react-native';

import { type ArtInput, ProductArt } from '@/components/illustrations';

/**
 * A product's picture (ADR-0026 §4): the picture Pantan uploaded in the admin panel when there is
 * one, else the drawn graphic (ProductArt), exactly as before. The image loader caches the picture
 * by its URL, and every upload gets a new URL, so a phone downloads each picture once. A picture
 * that fails to load shows the drawing instead, until the URL changes.
 *
 * Uploads are square (200–400 px), so the picture fills the same square the drawing does.
 */
export const ProductPicture = memo(function ProductPicture({
  product,
  size,
}: {
  product: ArtInput & { imageUrl?: string };
  size: number;
}) {
  const url = product.imageUrl;
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  if (!url || failedUrl === url) return <ProductArt product={product} size={size} />;
  return (
    <Image
      source={{ uri: url }}
      resizeMode="contain"
      style={{ width: size, height: size, borderRadius: Math.round(size * 0.12) }}
      onError={() => setFailedUrl(url)}
      accessibilityIgnoresInvertColors
    />
  );
});
