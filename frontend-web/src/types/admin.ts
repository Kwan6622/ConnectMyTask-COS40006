// Shapes returned by the /admin endpoints, limited to the fields the admin dashboard reads.
import type { AdminDispute } from '../components/task/DisputeSettlement';

type NamedUser = { id?: number; name?: string; email?: string } | null;

export type AdminStats = {
  totalUsers?: number;
  activeTasks?: number;
  suspiciousTasks?: number;
  disputes?: number;
  pendingCertificates?: number;
  openSupportTickets?: number;
  escrowHeldPayments?: number;
  totalEscrowHeldAmount?: number;
  totalPlatformRevenue?: number;
  attention?: Record<string, number>;
};

export type AdminDocument = { id: number; title?: string; certificateType?: string; fileUrl?: string };

export type AdminUser = {
  id: number;
  name: string;
  email: string;
  role: string;
  status: string;
  location?: string | null;
  cityName?: string | null;
  warningCount: number;
  lockedUntil?: string | null;
  averageRating?: number | null;
  ratingCount: number;
  verifiedDocuments: AdminDocument[];
  _count?: { tasksCreated?: number; tasksAssigned?: number; disputesOpened?: number; supportTickets?: number };
};

export type AdminTask = {
  id: number;
  title: string;
  status: string;
  category?: string;
  budget?: number;
  escrowStatus?: string;
  paymentStatus?: string;
  gpsVerificationStatus?: string;
  riskLevel?: string | null;
  suspiciousReason?: string | null;
  reviewedByAdminAt?: string | null;
  createdBy?: NamedUser;
  assignedProvider?: NamedUser;
  _count?: { disputes?: number };
};

export type AdminCertificate = {
  id: number;
  title?: string;
  certificateType?: string;
  fileUrl?: string;
  verificationStatus?: string;
  verifiedAt?: string | null;
  provider?: NamedUser;
  verifiedByAdmin?: NamedUser;
};

export type AdminPayment = {
  id: number;
  taskId: number;
  amount?: number;
  totalAmount?: number;
  platformFeeAmount?: number;
  providerPayoutAmount?: number;
  lifecycleStatus?: string;
  payer?: NamedUser;
  provider?: NamedUser;
  task?: { title?: string } | null;
};

export type AdminDisputeRow = AdminDispute & {
  reason: string;
  description?: string | null;
  adminNote?: string | null;
  openedBy?: NamedUser;
  task?: (NonNullable<AdminDispute['task']> & { status?: string }) | null;
};

export type AdminSupportTicket = {
  id: number;
  subject: string;
  category?: string;
  priority?: string;
  status?: string;
  requester?: NamedUser;
};

export type AdminFeeAudit = { id: number; createdAt: string; reason?: string; changedBy?: NamedUser };
export type AdminFeeSettings = {
  migrationRequired?: boolean;
  audits?: AdminFeeAudit[];
  config?: { feeType?: string; fixedAmount?: number | null; percentageRate?: number | null; isActive?: boolean };
};

export type AdminWarningEntry = {
  id: number;
  change: number;
  countAfter: number;
  reason: string;
  createdAt: string;
  createdBy?: NamedUser;
};
