export enum TaskCategory {
  DELIVERY = "DELIVERY",
  HOME_REPAIR = "HOME_REPAIR",
  CLEANING = "CLEANING",
  IT_SUPPORT = "IT_SUPPORT",
  PERSONAL_ASSISTANT = "PERSONAL_ASSISTANT",
  MOVING = "MOVING",
  TUTORING = "TUTORING",
  OTHER = "OTHER",
}

export enum TaskStatus {
  OPEN = "OPEN",
  POSTED = "POSTED",
  BIDDING = "BIDDING",
  ASSIGNED = "ASSIGNED",
  IN_PROGRESS = "IN_PROGRESS",
  PENDING_CONFIRMATION = "PENDING_CONFIRMATION",
  COMPLETED = "COMPLETED",
  AWAITING_PAYMENT = "AWAITING_PAYMENT",
  PAID = "PAID",
  DISPUTED = "DISPUTED",
  CANCELLED = "CANCELLED",
  /** Deadline passed with nobody assigned; only the requester sees it */
  EXPIRED = "EXPIRED",
}

export type TaskSortBy = "most_recent" | "budget_low_to_high" | "budget_high_to_low" | "deadline";
export type AccountType = "client" | "service_provider";

export type EscrowStatus =
  | "NONE"
  | "PENDING_DEPOSIT"
  | "HELD"
  | "RELEASED"
  | "REFUNDED"
  | "FROZEN";

export type TaskPaymentStatus =
  | "UNPAID"
  | "ESCROW_PENDING"
  | "ESCROW_HELD"
  | "RELEASED"
  | "REFUNDED"
  | "FROZEN";

export interface User {
  id: string | number;
  email: string;
  fullName?: string;
  name?: string;
  role: "CLIENT" | "PROVIDER" | "ADMIN" | "REQUESTER" | string;
  status?: "ACTIVE" | "SUSPENDED";
  accountType?: AccountType;
  avatar?: string;
  profilePhotoUrl?: string;
  phone?: string;
  phoneNumber?: string;
  location?: string;
  /** Official ward code of the account location */
  locationId?: number | null;
  cityId?: number | null;
  /** Private home address; only shown to the provider of a nearby-address task. */
  streetAddress?: string | null;
  warningCount?: number;
  warningLimit?: number;
  lockedUntil?: string | null;
  rating?: number;
  ratingCount?: number;
  completedTasks?: number;
  expertiseMatch?: boolean;
  skills?: string[] | string;
  hourlyRate?: number;
  isVerified?: boolean;
  bio?: string;
  createdAt?: string;
}

export interface UserWarning {
  id: number;
  change: number;
  countAfter: number;
  reason: string;
  taskId?: number | null;
  createdAt: string;
  createdBy?: { id: number; name: string } | null;
}

export interface RepostSuggestion {
  field: "budget" | "dueDate" | "description" | "title" | "imageUrls" | "maxBids" | "assign";
  message: string;
  suggestedValue?: number | string;
}

export interface ProviderCertificate {
  id: string | number;
  providerId?: string | number;
  title: string;
  fileUrl: string;
  certificateType: string;
  verificationStatus: "PENDING" | "VERIFIED" | "REJECTED";
  uploadedAt?: string;
  verifiedAt?: string | null;
}

export interface ProviderProfile {
  id?: string | number;
  userId?: string | number;
  address?: string;
  city?: string;
  specialties: string[];
  safetyComplianceAgreed: boolean;
  shortBio?: string;
  certificates?: ProviderCertificate[];
}

export interface RatingComment {
  id: string | number;
  rating: number;
  comment?: string | null;
  fromUser?: Pick<User, "id" | "name" | "fullName">;
  createdAt?: string;
}

export interface UserRatingSummary {
  averageRating: number;
  totalReviews: number;
  latestComments: RatingComment[];
}

export interface Bid {
  id: string | number;
  taskId: string | number;
  providerId: string | number;
  amount?: number;
  price?: number;
  message?: string;
  estimatedTime?: string;
  estimatedCompletionTime?: string;
  /** When the provider plans to start, and how long they expect the job to take. */
  proposedStartAt?: string | null;
  estimatedHours?: number | null;
  status: "PENDING" | "ACCEPTED" | "REJECTED" | "WITHDRAWN";
  provider?: User;
  task?: Task;
  createdAt: string;
}

export interface Task {
  id: string | number;
  title: string;
  description: string;
  category: TaskCategory | string;
  status: TaskStatus | string;
  location: string;
  locationId?: number | null;
  cityId?: number | null;
  /** The site address is a findable spot within 100 m of the requester's home. */
  isApproximateLocation?: boolean;
  /** Suggestions only: distance from the provider, rounded to 0.5 km. */
  distanceKm?: number | null;
  /** Suggestions only: why this task was suggested, most important first. */
  suggestionReasons?: string[];
  siteAddress?: string;
  siteLatitude?: number;
  siteLongitude?: number;
  dueDate?: string;
  deadline?: string;
  isOverdue?: boolean;
  escrowStatus?: EscrowStatus;
  paymentStatus?: TaskPaymentStatus;
  escrowAmount?: number;
  escrowHeldAt?: string;
  escrowReleasedAt?: string;
  cancellationReason?: string;
  /** Expected length of the job in hours; planned start copied from the accepted bid. */
  estimatedHours?: number | null;
  scheduledStartAt?: string | null;
  latitude?: number;
  longitude?: number;
  budget?: number;
  isSuspicious?: boolean;
  suspiciousReason?: string | null;
  riskLevel?: "LOW" | "MEDIUM" | "HIGH" | string | null;
  aiSuggestedPrice?: number;
  maxBids?: number;
  clientId?: string | number;
  providerId?: string | number;
  createdById?: string | number;
  assignedProviderId?: string | number;
  client?: User;
  provider?: User;
  createdBy?: User;
  assignedProvider?: User;
  bids?: Bid[];
  _count?: {
    bids?: number;
  };
  matchingScore?: number;
  imageUrls?: string[];
  progressUpdates?: TaskProgressUpdate[];
  createdAt: string;
  updatedAt: string;
}

export interface Notification {
  id: string | number;
  message: string;
  isRead: boolean;
  createdAt: string;
  title?: string;
  sender?: User;
  task?: Task;
}

export interface SavedTask {
  id: string | number;
  createdAt: string;
  task: Task;
}

export interface TaskProgressUpdate {
  id: string | number;
  taskId: string | number;
  providerId: string | number;
  progressPercent: number;
  note: string;
  attachments?: string[];
  milestoneStatus?: string | null;
  provider?: User;
  createdAt: string;
  updatedAt: string;
}

export interface TaskSubtask {
  id: string | number;
  taskId: string | number;
  title: string;
  status: "PENDING" | "IN_PROGRESS" | "DONE";
  order?: number;
  progressPercent?: 25 | 50 | 75 | 100 | number;
  createdAt?: string;
}

export interface TaskProgressSummary {
  progressPercent: number;
  latestNote?: string | null;
  milestoneStatus?: string | null;
  attachmentsCount: number;
  completedSubtasks?: number;
  totalSubtasks?: number;
}

export interface PaymentTransaction {
  id: string | number;
  reference?: string;
  taskId: string | number;
  payerId: string | number;
  providerId?: string | number | null;
  amount: number;
  agreedPrice?: number;
  totalAmount?: number;
  platformFeeAmount?: number;
  providerPayoutAmount?: number | null;
  method: "STRIPE" | "MOMO";
  type: "DIRECT_PAYMENT" | "ESCROW_DEPOSIT" | "ESCROW_RELEASE" | "ESCROW_REFUND";
  escrowStatus?: EscrowStatus;
  status: "PENDING" | "SUCCESS" | "FAILED" | "CANCELED" | "REFUNDED";
  providerTransactionId?: string | null;
  checkoutSessionId?: string | null;
  note?: string | null;
  settlementMode?: 'SIMULATED_DEMO' | string | null;
  createdAt: string;
  paidAt?: string | null;
  heldAt?: string | null;
  releasedAt?: string | null;
  lifecycleStatus?: string;
  task?: {
    id: string | number;
    title: string;
    status?: string;
    paymentStatus?: TaskPaymentStatus;
    escrowStatus?: EscrowStatus;
    originalBudget?: number | null;
  } | null;
  provider?: { id: string | number; name?: string | null } | null;
  card?: { brand: string; last4: string } | null;
  refund?: { amount: number; status: string; date: string } | null;
}

export interface Dispute {
  id: string | number;
  taskId: string | number;
  openedById: string | number;
  resolvedById?: string | number | null;
  reason: string;
  description?: string | null;
  evidenceUrls?: string[];
  status: "OPEN" | "UNDER_REVIEW" | "RESOLVED" | "REJECTED" | "CLOSED";
  resolution?: string | null;
  adminNote?: string | null;
  openedBy?: User;
  resolvedBy?: User;
  createdAt: string;
  updatedAt: string;
}

export interface TaskActivityLog {
  id: string | number;
  taskId: string | number;
  actorId?: string | number | null;
  action: string;
  message: string;
  metadata?: Record<string, unknown> | null;
  actor?: User;
  createdAt: string;
}

export interface TaskLocationVerification {
  isValid: boolean;
  verifiedAt?: string | null;
  expiresAt?: string | null;
  distanceMeters?: number | null;
  reason?: string | null;
}

export interface SignUpInput {
  fullName: string;
  email: string;
  phoneNumber?: string;
  /** Official ward code picked from the city's ward list */
  wardId: number;
  accountType: AccountType;
  password: string;
}

export interface AuthState {
  user: User | null;
  token: string | null;
  isAuthenticated: boolean;
}
