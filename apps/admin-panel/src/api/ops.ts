import { call } from './client';
import type {
  AdminBanner,
  AdminBrochure,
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
  DisputeRow,
  ElectricianRequestIdArgs,
  ElectricianRequestRow,
  FlagRow,
  GenerateBatchArgs,
  GetUserArgs,
  GroupIdArgs,
  GroupRow,
  ListApplicationsArgs,
  ListAuditArgs,
  ListBatchesArgs,
  ListClaimsArgs,
  ListDisputesArgs,
  ListElectricianRequestsArgs,
  ListProductsArgs,
  ListUsersArgs,
  Page,
  PayClaimArgs,
  PdfFile,
  PdfList,
  ProductList,
  ProductRow,
  RejectClaimArgs,
  RejectDistributorArgs,
  RejectElectricianArgs,
  ReorderArgs,
  ResolveDisputeArgs,
  SaveBannerArgs,
  SaveBrochureArgs,
  SetFlagArgs,
  SetGroupPdfArgs,
  SetGroupPointsArgs,
  StorageUsage,
  UpdateGroupArgs,
  UpdateProductArgs,
  UserDetail,
  UserRow,
} from './types';

/**
 * Every admin operation, typed (ADR-0011, ADR-0012, ADR-0013). Pages call these, never `call`
 * directly. Actions return the backend's updated record; pages simply refetch their lists afterwards.
 */
export const adminApi = {
  dashboard: () => call<Dashboard>('admin_dashboard'),

  listApplications: (a: ListApplicationsArgs) => call<Page<ApplicationRow>>('admin_list_applications', a),
  approveDistributor: (a: ApproveDistributorArgs) => call<unknown>('admin_approve_distributor', a),
  rejectDistributor: (a: RejectDistributorArgs) => call<unknown>('admin_reject_distributor', a),

  listElectricianRequests: (a: ListElectricianRequestsArgs) =>
    call<Page<ElectricianRequestRow>>('admin_list_electrician_requests', a),
  approveElectrician: (a: ElectricianRequestIdArgs) => call<ElectricianRequestRow>('admin_approve_electrician', a),
  rejectElectrician: (a: RejectElectricianArgs) => call<ElectricianRequestRow>('admin_reject_electrician', a),

  listClaims: (a: ListClaimsArgs) => call<Page<ClaimRow>>('admin_list_claims', a),
  reviewClaim: (a: ClaimIdArgs) => call<unknown>('admin_review_claim', a),
  approveClaim: (a: ClaimIdArgs) => call<unknown>('admin_approve_claim', a),
  payClaim: (a: PayClaimArgs) => call<unknown>('admin_pay_claim', a),
  rejectClaim: (a: RejectClaimArgs) => call<unknown>('admin_reject_claim', a),

  listDisputes: (a: ListDisputesArgs) => call<Page<DisputeRow>>('admin_list_disputes', a),
  resolveDispute: (a: ResolveDisputeArgs) => call<unknown>('admin_resolve_dispute', a),

  listUsers: (a: ListUsersArgs) => call<Page<UserRow>>('admin_list_users', a),
  getUser: (a: GetUserArgs) => call<UserDetail>('admin_get_user', a),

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
  voidBatch: (a: BatchIdArgs) => call<BatchDetail>('admin_void_qr_batch', a),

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

  listAudit: (a: ListAuditArgs) => call<Page<AuditRow>>('admin_list_audit', a),
};
