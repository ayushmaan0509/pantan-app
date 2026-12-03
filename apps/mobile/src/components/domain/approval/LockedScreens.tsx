import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { goHome } from '@/app/navigation/nav';
import { AppBar, TopBar } from '@/components/layout/Bars';
import { ActionBar, Screen } from '@/components/layout/Screen';
import { Button, Hero, InfoBox, Txt } from '@/components/ui';
import { useMyDealerRequest } from '@/hooks/api';
import { colors } from '@/theme';

import { AwaitingApprovalCard } from './AwaitingApprovalCard';

/**
 * A locked place for a guest electrician (ADR-0013 §3): the screen's own title, one line on
 * what unlocks it, and the "Awaiting dealer approval" card. Pull-to-refresh re-reads his
 * request; once approved the session refreshes and the real screen takes over.
 *
 * `tabRoot`: a tab's root screen (Rewards), with the AppBar and a page title instead of a back bar.
 */
export function GuestLockedScreen({ title, message, tabRoot, inTabs }: { title: string; message: string; tabRoot?: boolean; inTabs?: boolean }) {
  const q = useMyDealerRequest();
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await q.refetch();
    } finally {
      setRefreshing(false);
    }
  };
  return (
    <Screen
      header={
        tabRoot ? (
          <>
            <AppBar />
            <View style={styles.titleBar}>
              <Txt s={24} w={800} accessibilityRole="header">
                {title}
              </Txt>
            </View>
          </>
        ) : (
          <TopBar title={title} />
        )
      }
      inTabs={inTabs || tabRoot}
      refreshing={refreshing}
      onRefresh={() => void onRefresh()}
      contentStyle={styles.content}
    >
      <InfoBox icon="lock" tone="amber">
        {message}
      </InfoBox>
      <AwaitingApprovalCard />
    </Screen>
  );
}

/**
 * A feature Pantan's admin has paused (ADR-0012 §4, FEATURE_OFF): the screen's title, a calm
 * "Paused for now" and the way home. The server refuses the feature anyway.
 */
export function PausedScreen({ title, message, inTabs }: { title: string; message?: string; inTabs?: boolean }) {
  const { t } = useTranslation('approval');
  return (
    <Screen
      header={<TopBar title={title} />}
      inTabs={inTabs}
      contentStyle={styles.content}
      footer={
        inTabs ? undefined : (
          <ActionBar>
            <Button label={t('paused.goHome')} variant="secondary" onPress={() => goHome()} />
          </ActionBar>
        )
      }
    >
      <Hero tone="ink" icon="pause" title={t('paused.title')} subtitle={message ?? t('paused.body')} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  titleBar: { paddingTop: 16, paddingHorizontal: 20, paddingBottom: 8, backgroundColor: colors.bg },
  content: { paddingTop: 12, gap: 14, paddingBottom: 20 },
});
