import { useLocalSearchParams } from 'expo-router';

import { ProductDetailScreen } from '../../features/catalogue/ProductDetailScreen';

export default function Screen() {
  const { productId } = useLocalSearchParams<{ productId: string }>();
  return <ProductDetailScreen productId={productId} />;
}
