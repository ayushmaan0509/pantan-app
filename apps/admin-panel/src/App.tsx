import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';

import { useAuth } from '@/auth/AuthProvider';
import { Login } from '@/auth/Login';
import { Layout } from '@/Layout';
import { ActivityPage } from '@/pages/Activity';
import { ApplicationsPage } from '@/pages/Applications';
import { ApprovalRequestsPage } from '@/pages/ApprovalRequests';
import { BannersPage } from '@/pages/Banners';
import { ContentPage } from '@/pages/Content';
import { ClaimsPage } from '@/pages/Claims';
import { DashboardPage } from '@/pages/Dashboard';
import { DealerRequestsPage } from '@/pages/DealerRequests';
import { DisputesPage } from '@/pages/Disputes';
import { FeatureSwitchesPage } from '@/pages/FeatureSwitches';
import { GiftsPage } from '@/pages/Gifts';
import { PdfsPage } from '@/pages/Pdfs';
import { ProductsPage } from '@/pages/Products';
import { QrBatchesPage } from '@/pages/QrBatches';
import { QrPrintPage } from '@/pages/QrPrint';
import { TransactionsPage } from '@/pages/Transactions';
import { UserDetailPage } from '@/pages/UserDetail';
import { UsersPage } from '@/pages/Users';
import { Loading } from '@/ui';

export function App() {
  const { session } = useAuth();
  if (session === undefined) return <Loading />;
  if (!session) return <Login />;
  return (
    <BrowserRouter>
      <Routes>
        {/* Print sheets have no sidebar. */}
        <Route path="/qr-batches/:batchId/print" element={<QrPrintPage />} />
        <Route element={<Layout />}>
          <Route index element={<DashboardPage />} />
          <Route path="applications" element={<ApplicationsPage />} />
          <Route path="approval-requests" element={<ApprovalRequestsPage />} />
          {/* The page's name before ADR-0014, for old bookmarks. */}
          <Route path="electrician-requests" element={<Navigate to="/approval-requests" replace />} />
          {/* ADR-0025: Pantan approves new dealers. */}
          <Route path="dealer-requests" element={<DealerRequestsPage />} />
          <Route path="claims" element={<ClaimsPage />} />
          <Route path="disputes" element={<DisputesPage />} />
          <Route path="users" element={<UsersPage />} />
          <Route path="users/:uid" element={<UserDetailPage />} />
          <Route path="transactions" element={<TransactionsPage />} />
          <Route path="qr-batches" element={<QrBatchesPage />} />
          <Route path="activity" element={<ActivityPage />} />
          <Route path="banners" element={<BannersPage />} />
          <Route path="pdfs" element={<PdfsPage />} />
          <Route path="products" element={<ProductsPage />} />
          <Route path="feature-switches" element={<FeatureSwitchesPage />} />
          <Route path="gifts" element={<GiftsPage />} />
          {/* ADR-0022 replaced the Milestones page with Gifts. */}
          <Route path="milestones" element={<Navigate to="/gifts" replace />} />
          <Route path="content" element={<ContentPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}
