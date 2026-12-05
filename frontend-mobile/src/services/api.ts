// Bump when the city/ward list changes shape or names.
export const LOCATIONS_DATA_VERSION = "en-1";
import axios from "axios";
import Constants from "expo-constants";
import { Platform } from "react-native";
import { useAccountLockStore } from "@/store/accountLockStore";

export type DisputeReviewPayload = {
  status?: "UNDER_REVIEW" | "RESOLVED" | "REJECTED" | "CLOSED";
  resolution?: string;
  action?: "NONE" | "REFUND_ESCROW" | "RELEASE_ESCROW" | "FORCE_CANCEL" | "SETTLE";
  finding?: "VALID" | "INVALID";
  severity?: "MINOR" | "MODERATE" | "SERIOUS" | "CRITICAL";
  compensationPercent?: number;
  warnAtFault?: boolean;
};

function isLoopbackHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return host === "localhost" || host === "127.0.0.1" || host === "0.0.0.0" || host === "::1";
}

function getExpoDebugHost(): string | null {
  const expoHostUri =
    Constants.expoConfig?.hostUri ||
    (Constants as unknown as { manifest?: { debuggerHost?: string } }).manifest?.debuggerHost ||
    (Constants as unknown as { manifest2?: { extra?: { expoGo?: { debuggerHost?: string } } } }).manifest2?.extra
      ?.expoGo?.debuggerHost;

  if (!expoHostUri) return null;
  return expoHostUri.split(":")[0] || null;
}

function rewriteUrlHost(rawUrl: string, nextHost: string): string {
  try {
    const url = new URL(rawUrl);
    url.hostname = nextHost;
    return url.toString().replace(/\/$/, "");
  } catch {
    return rawUrl;
  }
}

function resolveApiBaseUrl(): string {
  const envUrl = process.env.EXPO_PUBLIC_API_URL;
  const expoHost = getExpoDebugHost();
  const isAndroidEmulator = Platform.OS === "android" && Constants.isDevice === false;

  if (envUrl) {
    try {
      const envParsed = new URL(envUrl);
      if (!isLoopbackHost(envParsed.hostname)) return envUrl;

      // Android emulators cannot reach localhost of host machine directly.
      if (isAndroidEmulator) {
        return `http://10.0.2.2:${envParsed.port || "4000"}/api`;
      }

      // If env uses localhost but we have Expo debug host (physical device/LAN),
      // rewrite host so mobile can reach the backend on the dev machine.
      if (expoHost) {
        return rewriteUrlHost(envUrl, expoHost);
      }

      if (Platform.OS === "android") {
        return `http://10.0.2.2:${envParsed.port || "4000"}/api`;
      }
      return envUrl;
    } catch {
      return envUrl;
    }
  }

  if (expoHost) {
    return `http://${expoHost}:4000/api`;
  }

  if (isAndroidEmulator || Platform.OS === "android") {
    return "http://10.0.2.2:4000/api";
  }

  return "http://127.0.0.1:4000/api";
}

const API_BASE_URL = resolveApiBaseUrl();
let accessToken: string | null = null;

const apiClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: 15000,
  headers: {
    "Content-Type": "application/json",
  },
});

export function setApiAccessToken(token: string | null): void {
  accessToken = token;
}

apiClient.interceptors.request.use((config) => {
  if (accessToken) {
    config.headers.Authorization = `Bearer ${accessToken}`;
  } else if (config.headers.Authorization) {
    delete config.headers.Authorization;
  }
  return config;
});

apiClient.interceptors.response.use(
  (response) => response,
  (error) => {
    // 3 warnings: the account is locked; the root layout then shows the lock screen.
    const body = error?.response?.data;
    if (error?.response?.status === 403 && body?.code === "ACCOUNT_LOCKED") {
      accessToken = null;
      useAccountLockStore.getState().setLock({
        lockedUntil: body.lockedUntil ?? null,
        warningCount: body.warningCount ?? null,
        reasons: Array.isArray(body.reasons) ? body.reasons : [],
      });
    }
    return Promise.reject(error);
  }
);

class ApiService {
  support = {
    list: (params?: Record<string, string | number>) => apiClient.get('/support/tickets', { params }),
    create: (data: Record<string, unknown>) => apiClient.post('/support/tickets', data),
    get: (id: number) => apiClient.get(`/support/tickets/${id}`),
    messages: (id: number, page = 1) => apiClient.get(`/support/tickets/${id}/messages`, { params: { page } }),
    activity: (id: number, page = 1) => apiClient.get(`/support/tickets/${id}/activity`, { params: { page } }),
    reply: (id: number, data: Record<string, unknown>) => apiClient.post(`/support/tickets/${id}/messages`, data),
    update: (id: number, data: Record<string, string>) => apiClient.patch(`/support/tickets/${id}`, data),
  };
  auth = {
    login: (email: string, password: string) => apiClient.post("/auth/login", { email, password }),
    signup: (data: any) => apiClient.post("/auth/signup", data),
    logout: () => apiClient.post("/auth/logout"),
    refreshToken: () => apiClient.post("/auth/refresh"),
    getCurrentUser: () => apiClient.get("/auth/me"),
  };

  tasks = {
    // Expired tasks (requester only)
    getRepostSuggestions: (id: string | number) => apiClient.get(`/tasks/${id}/repost-suggestions`),
    repost: (id: string | number, data: Record<string, unknown>) => apiClient.patch(`/tasks/${id}/repost`, data),
    deletePermanently: (id: string | number) => apiClient.delete(`/tasks/${id}/permanent`),
    verifyAddress: (data: { wardId: number; streetName: string }) => apiClient.post("/tasks/verify-address", data),
    getAll: (filters?: any) => apiClient.get("/tasks", { params: filters }),
    getById: (id: string | number) => apiClient.get(`/tasks/${id}`),
    create: (data: any) => apiClient.post("/tasks", data),
    update: (id: string | number, data: any) => apiClient.patch(`/tasks/${id}`, data),
    delete: (id: string | number) => apiClient.delete(`/tasks/${id}`),
    getRequesterMe: () => apiClient.get("/tasks/requester/me"),
    getProviderAssignedMe: () => apiClient.get("/tasks/provider/assigned/me"),
    getSuggestedMe: () => apiClient.get("/tasks/suggested/me"),
    updateStatus: (id: string | number, status: string) => apiClient.patch(`/tasks/${id}/status`, { status }),
    assignProvider: (id: string | number, bidId: number) => apiClient.patch(`/tasks/${id}/assign-provider`, { bidId }),
    getProgress: (id: string | number) => apiClient.get(`/tasks/${id}/progress`),
    updateSubtaskStatus: (
      id: string | number,
      subtaskId: string | number,
      status: "PENDING" | "IN_PROGRESS" | "DONE"
    ) => apiClient.patch(`/tasks/${id}/subtasks/${subtaskId}`, { status }),
    addProgressUpdate: (
      id: string | number,
      data: {
        progressPercent: number;
        note: string;
        attachments?: string[];
        milestoneStatus?: string;
        markAsCompleted?: boolean;
      }
    ) => apiClient.post(`/tasks/${id}/progress`, data),
    confirmCompletion: (id: string | number) => apiClient.post(`/tasks/${id}/confirm-completion`),
    pinStatus: (id: string) => apiClient.get(`/tasks/${id}/completion-pin`),
    issuePin: (id: string) => apiClient.post(`/tasks/${id}/completion-pin`),
    verifyPin: (id: string, pin: string) => apiClient.post(`/tasks/${id}/completion-pin/verify`, { pin }),
    openDispute: (
      id: string | number,
      data: {
        reason: "PROVIDER_NOT_DELIVERING" | "REQUESTER_NOT_CONFIRMING" | "QUALITY_ISSUE" | "PAYMENT_ISSUE" | "OTHER";
        description: string;
        evidenceUrls?: string[];
      }
    ) => apiClient.post(`/tasks/${id}/disputes`, data),
    cancel: (id: string | number, reason: string) => apiClient.post(`/tasks/${id}/cancel`, { reason }),
    /** Assigned provider drops the job before work starts (reason required). */
    providerCancel: (id: string | number, data: { reasonCode: string; note?: string }) =>
      apiClient.post(`/tasks/${id}/provider-cancel`, data),
    /** Provider's upcoming jobs with planned start / end, for time planning. */
    getProviderSchedule: () => apiClient.get("/tasks/provider/schedule/me"),
    // In-app chat between requester and assigned provider; phone numbers by consent only.
    getMessages: (id: string | number) => apiClient.get(`/tasks/${id}/messages`),
    sendMessage: (id: string | number, body: string) => apiClient.post(`/tasks/${id}/messages`, { body }),
    getContact: (id: string | number) => apiClient.get(`/tasks/${id}/contact`),
    setPhoneShared: (id: string | number, shared: boolean) => apiClient.put(`/tasks/${id}/contact`, { shared }),
    save: (id: string | number) => apiClient.post(`/tasks/${id}/save`),
    unsave: (id: string | number) => apiClient.delete(`/tasks/${id}/save`),
    getSavedMe: () => apiClient.get("/tasks/saved/me"),
  };

  tracking = {
    taskSiteLocation: (taskId: string | number) =>
      apiClient.get(`/tracking/tasks/${taskId}/site-location`),
    verify: (taskId: string | number, data: {
      requestId: string;
      lat: number;
      lng: number;
      accuracy: number;
      timestamp: string;
    }) => apiClient.post(`/tracking/tasks/${taskId}/verify`, data),
    getVerification: (taskId: string | number) =>
      apiClient.get(`/tracking/tasks/${taskId}/verification`),
    update: (data: {
      taskId: number;
      lat: number;
      lng: number;
      accuracy: number;
      timestamp: string;
      source?: "GPS" | "DEMO";
    }) => apiClient.post('/tracking/update', data),
    latest: (taskId: string | number) =>
      apiClient.get(`/tracking/tasks/${taskId}/latest`),
    route: (taskId: string | number) =>
      apiClient.get(`/tracking/tasks/${taskId}/route`),
    history: (taskId: string | number) =>
      apiClient.get(`/tracking/tasks/${taskId}/history`),
  };

  bids = {
    getAll: (taskId: string | number, sort = "NEWEST") => apiClient.get(`/tasks/${taskId}/bids`, { params: { sort } }),
    create: (taskId: string | number, data: any) => apiClient.post(`/tasks/${taskId}/bids`, data),
    getProviderMe: () => apiClient.get("/bids/provider/me"),
  };

  // Cities and wards (public; ids are official codes)
  locations = {
    // `v` changes the URL whenever the list format changes, so a copy cached by an
    // older build (Vietnamese names) is never reused.
    cities: () => apiClient.get("/locations/cities", { params: { v: LOCATIONS_DATA_VERSION } }),
    wards: (cityId: number) => apiClient.get(`/locations/cities/${cityId}/wards`, { params: { v: LOCATIONS_DATA_VERSION } }),
  };

  users = {
    getProfile: (id: string | number) => apiClient.get(`/users/${id}`),
    getPublicProfile: (id: string | number) => apiClient.get(`/users/${id}/public-profile`),
    getMe: () => apiClient.get('/users/me'),
    updateProfile: (data: { name?: string; phone?: string | null; wardId?: number; streetAddress?: string | null; bio?: string | null; profilePhotoUrl?: string }) =>
      apiClient.patch('/users/me', data),
    updateProfilePhoto: (profilePhotoUrl: string) => apiClient.patch("/users/me", { profilePhotoUrl }),
    updateProviderProfile: (data: {
      address?: string;
      city?: string;
      specialties?: string[];
      safetyComplianceAgreed?: boolean;
      shortBio?: string;
    }) => apiClient.patch("/users/me/provider-profile", data),
    uploadProviderCertificate: (data: {
      title: string;
      certificateType: string;
      fileUrl: string;
    }) => apiClient.post("/users/me/provider-certificates", data),
  };

  notifications = {
    contactClient: (data: { taskId: number }) => apiClient.post("/notifications/contact", data),
    getMine: () => apiClient.get("/notifications/me"),
    markRead: (id: string | number) => apiClient.patch(`/notifications/${id}/read`),
  };

  payments = {
    create: (data: {
      taskId: number;
      method?: "STRIPE";
      flow?: "ESCROW_DEPOSIT" | "DIRECT_PAYMENT";
    }) => apiClient.post("/payments/create", data),
    confirmSession: (sessionId: string) => apiClient.post("/payments/confirm-session", { sessionId }),
    getMine: () => apiClient.get("/payments/me"),
    getByTask: (taskId: string | number) => apiClient.get(`/payments/task/${taskId}`),
  };

  chat = {
    send: (data: {
      message: string;
      history?: Array<{ role: "user" | "assistant"; content: string }>;
    }) => apiClient.post("/chat", data, { timeout: 20000 }),
  };

  ai = {
    predictPrice: (data: {
      title?: string;
      category: string;
      location: string;
      budget?: number;
      description?: string;
      complexity?: "LOW" | "MEDIUM" | "HIGH";
      urgency?: "LOW" | "NORMAL" | "HIGH";
    }) => apiClient.post("/ai/predict-price", data),
  };

  ratings = {
    create: (data: { taskId: number; toUserId?: number; rating: number; comment?: string }) =>
      apiClient.post("/ratings", data),
    getUserRatings: (userId: string | number) => apiClient.get(`/users/${userId}/ratings`),
    getMyTaskRatingStatus: (taskId: string | number) => apiClient.get(`/tasks/${taskId}/ratings/me`),
  };

  admin = {
    getStats: () => apiClient.get("/admin/stats"),
    getUsers: () => apiClient.get("/admin/users"),
    updateUserStatus: (userId: string | number, status: "ACTIVE" | "SUSPENDED") =>
      apiClient.patch(`/admin/users/${userId}/status`, { status }),
    getUserWarnings: (userId: string | number) => apiClient.get(`/admin/users/${userId}/warnings`),
    /** change: +1 adds a warning, -1 removes one; 3 warnings lock the account for 3 days */
    changeUserWarnings: (userId: string | number, change: 1 | -1, reason: string) =>
      apiClient.post(`/admin/users/${userId}/warnings`, { change, reason }),
    getTasks: () => apiClient.get("/admin/tasks"),
    getSuspiciousTasks: () => apiClient.get("/admin/tasks/suspicious"),
    /** Soft delete: hides and cancels the task, closes bids; the reason is sent to the requester and bidders. */
    deleteTask: (taskId: string | number, reason: string) => apiClient.delete(`/admin/tasks/${taskId}`, { data: { reason } }),
    reviewTask: (taskId: string | number) => apiClient.patch(`/admin/tasks/${taskId}/reviewed`),
    updateTaskStatus: (taskId: string | number, data: { status: string; reason: string }) =>
      apiClient.patch(`/admin/tasks/${taskId}/status`, data),
    getPlatformFeeSettings: () => apiClient.get("/admin/settings/platform-fee"),
    updatePlatformFeeSettings: (data: {
      feeType: "PERCENTAGE" | "FIXED"; percentageRate?: number; fixedAmount?: number; isActive: boolean; reason: string;
    }) => apiClient.patch("/admin/settings/platform-fee", data),
    getCertificates: () => apiClient.get("/admin/certificates"),
    verifyCertificate: (certificateId: string | number) => apiClient.patch(`/admin/certificates/${certificateId}/verify`),
    rejectCertificate: (certificateId: string | number) => apiClient.patch(`/admin/certificates/${certificateId}/reject`),
    getPayments: () => apiClient.get("/admin/payments"),
    getEscrowPayments: () => apiClient.get("/admin/payments/escrow"),
    releasePayment: (paymentId: string | number) => apiClient.patch(`/admin/payments/${paymentId}/release`),
    getDisputes: () => apiClient.get("/tasks/disputes/all"),
    reviewDispute: (
      taskId: string | number,
      disputeId: string | number,
      data: DisputeReviewPayload
    ) => apiClient.patch(`/tasks/${taskId}/disputes/${disputeId}/review`, data),
  };
}

export const api = new ApiService();
export default apiClient;
