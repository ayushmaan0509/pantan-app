import { StubScreen } from '../../../components/StubScreen';

// Open decision in spec/ui/screens.yaml — a clear "Coming soon" rather than a dead tap.
export default function Screen() {
  return <StubScreen title="Terms & Conditions" edges={['top']} />;
}
