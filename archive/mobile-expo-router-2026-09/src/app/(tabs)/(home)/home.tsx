import { ScrollView, StyleSheet } from 'react-native';

import { ScreenContainer } from '../../../components/ScreenContainer';
import { CampaignBanner } from '../../../features/home/CampaignBanner';
import { HomeCarousel } from '../../../features/home/HomeCarousel';
import { HomeFooter } from '../../../features/home/HomeFooter';
import { HomeHeader } from '../../../features/home/HomeHeader';
import { isHomeCampaignActive, mockHomeCampaign } from '../../../features/home/mockCampaign';
import { mockHomeSlides } from '../../../features/home/mockHomeData';
import { PointsCard } from '../../../features/home/PointsCard';
import { QuickAccess } from '../../../features/home/QuickAccess';
import { ScanCta } from '../../../features/home/ScanCta';
import { useMockStore } from '../../../mocks/mockStore';

export default function HomeScreen() {
  const firstName = useMockStore((s) => s.user.firstName);
  const account = useMockStore((s) => s.account);
  const hasUnreadNotifications = useMockStore((s) => s.hasUnreadNotifications);

  return (
    <ScreenContainer edges={['top']}>
      <HomeHeader firstName={firstName} hasUnreadNotifications={hasUnreadNotifications} />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {isHomeCampaignActive(mockHomeCampaign) ? (
          <CampaignBanner promotion={mockHomeCampaign} />
        ) : (
          <HomeCarousel slides={mockHomeSlides} />
        )}
        <PointsCard
          balance={account.balance}
          valueInr={account.valueInr}
          pendingPoints={account.pendingPoints}
        />
        <ScanCta />
        <QuickAccess />
        <HomeFooter />
      </ScrollView>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingHorizontal: 20,
    paddingBottom: 20,
    gap: 16,
  },
});
