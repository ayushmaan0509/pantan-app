import { call } from './client';
import type {
  AdminBanner,
  AdminContent,
  AdminBrochure,
  AlertsSince,
  AlertsSinceArgs,
  ApplicationRow,
  ApproveDistributorArgs,
  AuditRow,
  BannerIdArgs,
  BatchDetail,
  BatchIdArgs,
  BatchRow,
  BrochureIdArgs,
  ClaimIdArgs,
  ClaimRow,
  ClearGroupPdfArgs,
  CreateGroupArgs,
  CreateProductArgs,
  Dashboard,
  DealerRequestIdArgs,
  DealerRequestRow,
  DisputeRow,
  FaqItem,
  ElectricianRequestIdArgs,
  ElectricianRequestRow,
  FlagRow,
  GenerateBatchArgs,
  GetUserArgs,
  GroupIdArgs,
  GroupRow,
  LegalText,
  ListApplicationsArgs,
  ListAuditArgs,
  ListBatchesArgs,
  ListClaimsArgs,
  ListDealerRequestsArgs,
  ListDisputesArgs,
  ListElectricianRequestsArgs,
  ListProductsArgs,
  ListTransactionsArgs,
  ListUsersArgs,
  Milestones,
  Page,
  PayClaimArgs,
  PdfFile,
  PdfList,
  ProductList,
  ProductRow,
  RejectClaimArgs,
  RejectDealerArgs,
  RejectDistributorArgs,
  RejectElectricianArgs,
  ReorderArgs,
  ResolveDisputeArgs,
  SaveBannerArgs,
  SaveBrochureArgs,
  SaveFaqsArgs,
  SetBatchActiveArgs,
  SetContentArgs,
  SetFlagArgs,
  SetGroupPdfArgs,
  SetGroupPointsArgs,
  SetMilestonesArgs,
  SetSupportArgs,
  SetUserStatusArgs,
  StorageUsage,
  SupportDetails,
  TransactionRow,
  UpdateGroupArgs,
  UpdateProductArgs,
  UserDetail,
  UserRow,
} from './types';

/**
 * Every admin operation, typed (ADR-0011, ADR-0012, ADR-0013, ADR-0014). Pages call these, never
 * `call` directly. Actions return the backend's updated record; pages simply refetch their lists afterwards.
 */
export const adminApi = {
  dashboard: () => call<Dashboard>('admin_dashboard'),
  /** The alarm's poll (ADR-0014 §6): new items waiting for the admin, and what's waiting in all. */
  alertsSince: (a: AlertsSinceArgs) => call<AlertsSince>('admin_alerts_since', a),

  listApplications: (a: ListApplicationsArgs) => call<Page<ApplicationRow>>('admin_list_applications', a),
  approveDistributor: (a: ApproveDistributorArgs) => call<unknown>('admin_approve_distributor', a),
  rejectDistributor: (a: RejectDistributorArgs) => call<unknown>('admin_reject_distributor', a),

  listElectricianRequests: (a: ListElectricianRequestsArgs) =>
    call<Page<ElectricianRequestRow>>('admin_list_electrician_requests', a),
  approveElectrician: (a: ElectricianRequestIdArgs) => call<ElectricianRequestRow>('admin_approve_electrician', a),
  rejectElectrician: (a: RejectElectricianArgs) => call<ElectricianRequestRow>('admin_reject_electrician', a),

  listDealerRequests: (a: ListDealerRequestsArgs) => call<Page<DealerRequestRow>>('admin_list_dealer_requests', a),
  approveDealer: (a: DealerRequestIdArgs) => call<DealerRequestRow>('admin_approve_dealer', a),
  rejectDealer: (a: RejectDealerArgs) => call<DealerRequestRow>('admin_reject_dealer', a),

  listClaims: (a: ListClaimsArgs) => call<Page<ClaimRow>>('admin_list_claims', a),
  reviewClaim: (a: ClaimIdArgs) => call<unknown>('admin_review_claim', a),
  approveClaim: (a: ClaimIdArgs) => call<unknown>('admin_approve_claim', a),
  payClaim: (a: PayClaimArgs) => call<unknown>('admin_pay_claim', a),
  rejectClaim: (a: RejectClaimArgs) => call<unknown>('admin_reject_claim', a),

  listDisputes: (a: ListDisputesArgs) => call<Page<DisputeRow>>('admin_list_disputes', a),
  resolveDispute: (a: ResolveDisputeArgs) => call<unknown>('admin_resolve_dispute', a),

  listUsers: (a: ListUsersArgs) => call<Page<UserRow>>('admin_list_users', a),
  getUser: (a: GetUserArgs) => call<UserDetail>('admin_get_user', a),
  /** Pause, resume or close an account (ADR-0014 §3). */
  setUserStatus: (a: SetUserStatusArgs) => call<UserDetail>('admin_set_user_status', a),

  listTransactions: (a: ListTransactionsArgs) => call<Page<TransactionRow>>('admin_list_transactions', a),

  listProducts: (a: ListProductsArgs) => call<ProductList>('admin_list_products', a),
  setGroupPoints: (a: SetGroupPointsArgs) => call<unknown>('admin_set_group_points', a),
  /** Returns the app's Product, not a ProductRow; pages refetch the list. */
  updateProduct: (a: UpdateProductArgs) => call<unknown>('admin_update_product', a),
  createProduct: (a: CreateProductArgs) => call<ProductRow>('admin_create_product', a),
  createGroup: (a: CreateGroupArgs) => call<GroupRow>('admin_create_group', a),
  updateGroup: (a: UpdateGroupArgs) => call<GroupRow>('admin_update_group', a),
  reorderGroups: (a: ReorderArgs) => call<GroupRow[]>('admin_reorder_groups', a),
  deleteGroup: (a: GroupIdArgs) => call<null>('admin_delete_group', a),

  listBatches: (a: ListBatchesArgs) => call<Page<BatchRow>>('admin_list_qr_batches', a),
  generateBatch: (a: GenerateBatchArgs) => call<BatchDetail>('admin_generate_qr_batch', a),
  getBatch: (a: BatchIdArgs) => call<BatchDetail>('admin_get_qr_batch', a),
  /** The batch's On/Off switch (ADR-0014 §7); replaces the one-way admin_void_qr_batch. */
  setBatchActive: (a: SetBatchActiveArgs) => call<BatchDetail>('admin_set_qr_batch_active', a),

  listBanners: () => call<AdminBanner[]>('admin_list_banners'),
  saveBanner: (a: SaveBannerArgs) => call<AdminBanner>('admin_save_banner', a),
  deleteBanner: (a: BannerIdArgs) => call<null>('admin_delete_banner', a),
  reorderBanners: (a: ReorderArgs) => call<AdminBanner[]>('admin_reorder_banners', a),

  listPdfs: () => call<PdfList>('admin_list_pdfs'),
  setGroupPdf: (a: SetGroupPdfArgs) => call<PdfFile>('admin_set_group_pdf', a),
  clearGroupPdf: (a: ClearGroupPdfArgs) => call<null>('admin_clear_group_pdf', a),
  saveBrochure: (a: SaveBrochureArgs) => call<AdminBrochure>('admin_save_brochure', a),
  deleteBrochure: (a: BrochureIdArgs) => call<null>('admin_delete_brochure', a),

  storageUsage: () => call<StorageUsage>('admin_storage_usage'),

  listFlags: () => call<FlagRow[]>('admin_list_flags'),
  setFlag: (a: SetFlagArgs) => call<FlagRow>('admin_set_flag', a),

  getMilestones: () => call<Milestones>('admin_get_milestones'),
  setMilestones: (a: SetMilestonesArgs) => call<Milestones>('admin_set_milestones', a),

  /** Terms, Privacy and the Help & Support details (ADR-0019). */
  getContent: () => call<AdminContent>('admin_get_content'),
  setContent: (a: SetContentArgs) => call<LegalText>('admin_set_content', a),
  setSupport: (a: SetSupportArgs) => call<SupportDetails>('admin_set_support', a),
  listFaqs: () => call<FaqItem[]>('admin_list_faqs'),
  saveFaqs: (a: SaveFaqsArgs) => call<FaqItem[]>('admin_save_faqs', a),

  listAudit: (a: ListAuditArgs) => call<Page<AuditRow>>('admin_list_audit', a),
};
