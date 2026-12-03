import { useLocalSearchParams } from 'expo-router';

import { BrochureViewerScreen } from '../../../features/catalogue/BrochureViewerScreen';

export default function Screen() {
  const { brochureId } = useLocalSearchParams<{ brochureId: string }>();
  return <BrochureViewerScreen brochureId={brochureId} />;
}
