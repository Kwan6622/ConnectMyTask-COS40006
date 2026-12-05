import React, { useEffect, useMemo, useState } from "react";
import { Alert, AppState, Linking, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { MarketplaceShell } from "@/components/MarketplaceShell";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { Input } from "@/components/Input";
import { TaskTrackingMap } from "@/components/TaskTrackingMap";
import { api } from "@/services/api";
import { useAuthStore } from "@/store/authStore";
import { useTaskStore } from "@/store/taskStore";
import { Bid } from "@/types";
import { ProviderSchedule } from "@/components/ProviderSchedule";
import { colors, radius } from "@/theme/tokens";
import {
  formatCategoryLabel,
  formatCurrency,
  formatDate,
  formatTaskStatusLabel,
  getDisplayName,
  getStatusVariant,
  isViewOnlyTask,
  getTaskDueDate,
  isAdmin,
  isProvider,
} from "@/utils/taskUtils";

export default function TaskDetailScreen(): React.ReactElement {
  const router = useRouter();
  const openProfile = (userId: string | number | null | undefined) => {
    if (userId == null || userId === "") return;
    router.push({ pathname: "/public-profile", params: { id: String(userId) } });
  };
  const { taskId } = useLocalSearchParams<{ taskId?: string }>();
  const user = useAuthStore((state) => state.user);
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const { currentTask, isLoading, fetchTaskById, saveTask, unsaveTask, savedTaskIds } = useTaskStore((state) => ({
    currentTask: state.currentTask,
    isLoading: state.isLoading,
    fetchTaskById: state.fetchTaskById,
    saveTask: state.saveTask,
    unsaveTask: state.unsaveTask,
    savedTaskIds: state.savedTaskIds,
  }));

  const [taskBids, setTaskBids] = useState<Bid[]>([]);
  const [bidSort, setBidSort] = useState("NEWEST");
  const [paymentHistory, setPaymentHistory] = useState<any[]>([]);
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active' && taskId) void fetchTaskById(taskId);
    });
    return () => subscription.remove();
  }, [taskId, fetchTaskById]);
  const [isSubmittingBid, setIsSubmittingBid] = useState(false);
  const [assigningBidId, setAssigningBidId] = useState<string | number | null>(null);
  const [isCreatingPayment, setIsCreatingPayment] = useState(false);
  const [bidAmount, setBidAmount] = useState("");
  const [bidMessage, setBidMessage] = useState("");
  // Time planning: start date / time and hours of work (default: tomorrow 09:00).
  const tomorrow = new Date(Date.now() + 24 * 3600 * 1000);
  const [bidStartDate, setBidStartDate] = useState(`${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, "0")}-${String(tomorrow.getDate()).padStart(2, "0")}`);
  const [bidStartTime, setBidStartTime] = useState("09:00");
  const [bidHours, setBidHours] = useState("");

  useEffect(() => {
    if (!taskId) return;
    void fetchTaskById(taskId);
  }, [fetchTaskById, taskId]);

  useEffect(() => {
    const role = String(user?.role || "").toUpperCase();
    const canViewBids = role === "ADMIN"
      || (["REQUESTER", "CLIENT"].includes(role) && String(currentTask?.createdById) === String(user?.id));
    if (!taskId || !canViewBids) {
      setTaskBids([]);
      return;
    }
    const resolvedTaskId = taskId;
    let mounted = true;

    async function loadBids() {
      try {
        const response = await api.bids.getAll(resolvedTaskId, bidSort);
        const payload = Array.isArray(response.data) ? response.data : response.data?.items || response.data?.data || [];
        if (mounted) setTaskBids(payload);
      } catch {
        if (mounted) setTaskBids([]);
      }
    }

    void loadBids();
    return () => {
      mounted = false;
    };
  }, [bidSort, currentTask?._count?.bids, currentTask?.createdById, taskId, user?.id, user?.role]);

  useEffect(() => {
    if (!taskId) return;
    const resolvedTaskId = taskId;
    let mounted = true;

    async function loadPayments() {
      try {
        const response = await api.payments.getByTask(resolvedTaskId);
        const result = response.data || {};
        const list = Array.isArray(result) ? result : result.transactions || result.payments || result.items || result.data || [];
        if (mounted) setPaymentHistory(list);
      } catch {
        if (mounted) setPaymentHistory([]);
      }
    }

    void loadPayments();
    return () => {
      mounted = false;
    };
  }, [taskId]);

  const isSaved = useMemo(
    () => savedTaskIds.some((id) => String(id) === String(currentTask?.id)),
    [currentTask?.id, savedTaskIds]
  );

  const bidCount = currentTask?._count?.bids ?? currentTask?.bids?.length ?? taskBids.length;
  const maxBids = Math.min(Number(currentTask?.maxBids || 30), 100);
  const isBidLimitReached = bidCount >= maxBids || bidCount >= 100;
  const canBid =
    isAuthenticated &&
    isProvider(user) &&
    currentTask != null &&
    ["OPEN", "BIDDING"].includes(String(currentTask.status || "")) &&
    !isBidLimitReached;

  const isRequesterUser =
    isAuthenticated && user != null && ["REQUESTER", "CLIENT"].includes(String(user.role || "").toUpperCase());
  const canAssignProvider =
    isRequesterUser
    && currentTask != null
    && String(currentTask.createdById) === String(user?.id)
    && ["OPEN", "BIDDING"].includes(String(currentTask.status || ""));
  const canViewTaskTracking = Boolean(
    user?.id != null
    && currentTask?.escrowStatus === "HELD"
    && (
      String(currentTask?.createdById ?? currentTask?.clientId) === String(user.id)
      || String(currentTask?.assignedProviderId) === String(user.id)
    )
  );

  const submitBid = async (): Promise<void> => {
    if (!taskId) return;
    const parsedAmount = Number(bidAmount.replace(/,/g, ""));
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      Alert.alert("Invalid bid", "Enter a valid bid amount greater than 0.");
      return;
    }

    const start = new Date(`${bidStartDate.trim()}T${bidStartTime.trim()}:00`);
    if (Number.isNaN(start.getTime())) {
      Alert.alert("Start time", "Enter the start as date YYYY-MM-DD and time HH:MM.");
      return;
    }
    const hours = Number(bidHours || currentTask?.estimatedHours || 0);
    if (!hours || hours < 0.5 || hours > 72) {
      Alert.alert("Hours of work", "Enter how many hours the job will take (0.5 to 72).");
      return;
    }

    setIsSubmittingBid(true);
    try {
      await api.bids.create(taskId, {
        amount: parsedAmount,
        message: bidMessage.trim() || undefined,
        proposedStartAt: start.toISOString(),
        estimatedHours: hours,
      });
      setBidAmount("");
      setBidMessage("");
      await fetchTaskById(taskId);
      Alert.alert("Success", "Your bid has been submitted.");
    } catch (error: any) {
      const message = error?.response?.data?.message || "Cannot submit bid right now.";
      Alert.alert("Bid failed", message);
    } finally {
      setIsSubmittingBid(false);
    }
  };

  const assignBid = async (bidId: string | number): Promise<void> => {
    if (!taskId || !canAssignProvider) return;
    setAssigningBidId(bidId);
    try {
      await api.tasks.assignProvider(taskId, Number(bidId));
      await fetchTaskById(taskId);
      const response = await api.bids.getAll(taskId, bidSort);
      const payload = Array.isArray(response.data) ? response.data : response.data?.items || response.data?.data || [];
      setTaskBids(payload);
      Alert.alert("Provider assigned", "Task moved to assigned workflow.");
    } catch (error: any) {
      const message = error?.response?.data?.message || "Cannot assign provider right now.";
      Alert.alert("Assign failed", message);
    } finally {
      setAssigningBidId(null);
    }
  };

  const createPayment = async (flow: "ESCROW_DEPOSIT" | "DIRECT_PAYMENT"): Promise<void> => {
    if (!currentTask) return;
    setIsCreatingPayment(true);
    try {
      const response = await api.payments.create({
        taskId: Number(currentTask.id),
        method: "STRIPE",
        flow,
      });
      const paymentUrl = response.data?.paymentUrl;
      if (paymentUrl) {
        await Linking.openURL(paymentUrl);
        Alert.alert("Redirecting", "Opening Stripe checkout.");
      } else {
        await fetchTaskById(String(currentTask.id));
        Alert.alert("Payment status", response.data?.status === 'SUCCESS' ? "Escrow funding confirmed." : "Awaiting Stripe confirmation.");
      }
    } catch (error: any) {
      const message = error?.response?.data?.message || "Cannot initialize payment for this task.";
      Alert.alert("Payment error", message);
    } finally {
      setIsCreatingPayment(false);
    }
  };

  if (!taskId) {
    return (
      <MarketplaceShell activeRoute="browse">
        <Card>
          <View style={styles.centerBox}>
            <Text style={styles.title}>Task not found</Text>
            <Text style={styles.body}>Missing task id in route params.</Text>
            <Button title="Back to Browse" onPress={() => router.replace("/browse-tasks")} />
          </View>
        </Card>
      </MarketplaceShell>
    );
  }

  if (isLoading && !currentTask) {
    return (
      <MarketplaceShell activeRoute="browse">
        <Card>
          <View style={styles.centerBox}>
            <Text style={styles.title}>Loading task...</Text>
          </View>
        </Card>
      </MarketplaceShell>
    );
  }

  if (!currentTask) {
    return (
      <MarketplaceShell activeRoute="browse">
        <Card>
          <View style={styles.centerBox}>
            <Text style={styles.title}>Task unavailable</Text>
            <Text style={styles.body}>Unable to load this task from server.</Text>
            <Button title="Back to Browse" onPress={() => router.replace("/browse-tasks")} />
          </View>
        </Card>
      </MarketplaceShell>
    );
  }

  const budget = Number(currentTask.budget || 0);
  const dueDate = getTaskDueDate(currentTask);
  const postedBy = getDisplayName(currentTask.createdBy || currentTask.client);
  const canSeeSuspiciousRisk = isProvider(user) || isAdmin(user);
  return (
    <MarketplaceShell activeRoute="browse">
      <View style={styles.headerRow}>
        <Button title="Back" size="sm" variant="outline" onPress={() => router.back()} />
        <Button
          title={isSaved ? "Unsave" : "Save"}
          size="sm"
          variant={isSaved ? "ghost" : "outline"}
          onPress={() => (isSaved ? void unsaveTask(currentTask.id) : void saveTask(currentTask.id))}
        />
      </View>

      <Card>
        <View style={styles.detailBody}>
          <View style={styles.topRow}>
            <Text style={styles.title}>{currentTask.title}</Text>
            <View style={styles.priceSummary}>
              <Text style={styles.priceLabel}>Original budget</Text>
              <Text style={styles.budget}>{formatCurrency(budget)}</Text>
              {currentTask.assignedProviderId != null && currentTask.escrowAmount != null ? (
                <>
                  <Text style={styles.priceLabel}>Agreed price</Text>
                  <Text style={styles.agreedPrice}>{formatCurrency(Number(currentTask.escrowAmount))}</Text>
                </>
              ) : null}
            </View>
          </View>
          {String(currentTask.status) === "EXPIRED" && String(currentTask.createdById) === String(user?.id) ? (
            <View style={styles.expiredBox}>
              <Text style={styles.expiredText}>
                This task expired before a provider was assigned. Only you can see it. Edit and repost it with a new
                deadline, or delete it.
              </Text>
              <Button
                title="Edit & repost"
                size="sm"
                onPress={() => router.push({ pathname: "/repost-task", params: { taskId: String(currentTask.id) } })}
              />
            </View>
          ) : null}
          <View style={styles.badgeRow}>
            <Badge label={formatTaskStatusLabel(currentTask.status)} variant={getStatusVariant(currentTask.status)} />
            <Badge label={formatCategoryLabel(String(currentTask.category))} variant="neutral" />
            {currentTask.isSuspicious && canSeeSuspiciousRisk ? <Badge label="Risk flagged" variant="warning" /> : null}
          </View>
          {currentTask.isSuspicious && canSeeSuspiciousRisk ? (
            <View
              accessibilityRole="alert"
              style={[styles.riskBox, currentTask.riskLevel === "HIGH" ? styles.riskBoxHigh : null]}
            >
              <View style={styles.badgeRow}>
                <Text style={[styles.riskTitle, currentTask.riskLevel === "HIGH" ? styles.riskTextHigh : null]}>Proceed with caution</Text>
                <Badge label={currentTask.riskLevel === "HIGH" ? "HIGH RISK" : "MEDIUM RISK"} variant={currentTask.riskLevel === "HIGH" ? "danger" : "warning"} />
              </View>
              <Text style={[styles.riskBody, currentTask.riskLevel === "HIGH" ? styles.riskTextHigh : null]}>
                This task may be a scam: the offered budget is unusually low for this type of work. Check the details and
                talk to the requester before you bid, and never pay anything up front.
              </Text>
              <Text style={[styles.riskBody, styles.riskReason, currentTask.riskLevel === "HIGH" ? styles.riskTextHigh : null]}>
                Reason: {currentTask.suspiciousReason || "Budget is unusually low for this type of job"}
              </Text>
            </View>
          ) : null}
          <Text style={styles.body}>{currentTask.description}</Text>
          <View style={styles.infoBox}>
            <InfoRow label="Location" value={currentTask.location} />
            {currentTask.isApproximateLocation ? <InfoRow label="Address" value="Nearby address (within 100 m)" /> : null}
            <InfoRow label="Posted by" value={postedBy} />
            {isAuthenticated && (currentTask.createdById || currentTask.clientId) ? (
              <Pressable accessibilityRole="link" onPress={() => openProfile(currentTask.createdById || currentTask.clientId)}>
                <Text style={styles.profileLink}>View requester profile</Text>
              </Pressable>
            ) : null}
            {isAuthenticated && currentTask.assignedProviderId ? (
              <Pressable accessibilityRole="link" onPress={() => openProfile(currentTask.assignedProviderId)}>
                <Text style={styles.profileLink}>View assigned provider profile</Text>
              </Pressable>
            ) : null}
            <InfoRow label="Due date" value={dueDate ? formatDate(dueDate) : "Flexible"} />
            <InfoRow label="Created" value={formatDate(currentTask.createdAt)} />
            <InfoRow label="Bid slots" value={`${bidCount}/${maxBids}`} />
            {isBidLimitReached ? <InfoRow label="Bidding" value="Closed" /> : null}
          </View>
        </View>
      </Card>

      {canViewTaskTracking ? <TaskTrackingMap task={currentTask} user={user} /> : null}

      <Card title="Actions">
        <View style={styles.actionRow}>
          {!isViewOnlyTask(currentTask.status) ? (
            <Button
              title="Task Progress & Tracking"
              variant="outline"
              onPress={() => router.push({ pathname: "/task-progress", params: { taskId: String(currentTask.id) } })}
              style={styles.actionButton}
            />
          ) : null}
          <Button title="Contact Client" variant="outline" onPress={() => Alert.alert("Coming soon")} style={styles.actionButton} />
        </View>
      </Card>

      {currentTask?.status === 'ASSIGNED' && currentTask.escrowStatus !== 'HELD' && <Text>Awaiting requester deposit</Text>}
      {isRequesterUser ? (
        <Card title="Payment / Escrow">
          <Text>{currentTask?.escrowStatus === 'HELD' ? 'Escrow FUNDED — provider may start work after GPS verification.' : currentTask?.status === 'ASSIGNED' ? 'Awaiting requester deposit' : `Escrow: ${currentTask?.escrowStatus || 'NONE'}`}</Text>
          <Text>Agreed escrow amount: {formatCurrency(Number(currentTask?.escrowAmount || 0))}</Text>
          <View style={styles.actionRow}>
            <Button
              title={isCreatingPayment ? "Processing..." : "Deposit Escrow"}
              onPress={() => void createPayment("ESCROW_DEPOSIT")}
              loading={isCreatingPayment}
              disabled={String(currentTask?.createdById) !== String(user?.id) || currentTask?.status !== 'ASSIGNED' || !['NONE', 'PENDING_DEPOSIT'].includes(String(currentTask?.escrowStatus || 'NONE'))}
              style={styles.actionButton}
            />
          </View>
          <View style={styles.paymentList}>
            <Text style={styles.sectionSmallTitle}>Payment History</Text>
            {paymentHistory.length === 0 ? (
              <Text style={styles.emptyText}>No payment transactions yet.</Text>
            ) : (
              paymentHistory.slice(0, 5).map((item) => (
                <View key={String(item.id)} style={styles.paymentItem}>
                  <Text style={styles.paymentItemTitle}>
                    {String(item.type || "PAYMENT")} · {formatCurrency(Number(item.amount || 0))}
                  </Text>
                  <Text style={styles.paymentItemMeta}>Status: {String(item.status || "PENDING")}</Text>
                </View>
              ))
            )}
          </View>
        </Card>
      ) : null}

      <Card title="Bids">
        <View style={styles.bidSection}>
          {canAssignProvider ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.sortRow}>
              {[
                ["NEWEST", "Newest"],
                ["PRICE_ASC", "Lowest"],
                ["PRICE_DESC", "Highest"],
                ["EXPERTISE", "Expertise"],
                ["RATING", "Rating"],
                ["EXPERIENCE", "Experience"],
              ].map(([value, label]) => (
                <Pressable key={value} onPress={() => setBidSort(value)} style={[styles.sortChip, bidSort === value ? styles.sortChipActive : null]}>
                  <Text style={[styles.sortText, bidSort === value ? styles.sortTextActive : null]}>{label}</Text>
                </Pressable>
              ))}
            </ScrollView>
          ) : null}
          {canBid ? (
            <View style={styles.bidForm}>
              <Input
                label="Your Offer (VND)"
                placeholder="e.g. 200000"
                keyboardType="numeric"
                value={bidAmount}
                onChangeText={(value) => {
                  const digits = value.replace(/\D/g, "");
                  setBidAmount(digits.replace(/\B(?=(\d{3})+(?!\d))/g, ","));
                }}
              />
              <Input label="Start date (YYYY-MM-DD)" value={bidStartDate} onChangeText={setBidStartDate} />
              <Input label="Start time (HH:MM, 24h)" value={bidStartTime} onChangeText={setBidStartTime} />
              <Input
                label="Hours of work"
                placeholder={currentTask?.estimatedHours ? String(currentTask.estimatedHours) : "2"}
                value={bidHours}
                onChangeText={(value) => setBidHours(value.replace(/[^0-9.]/g, ""))}
                keyboardType="decimal-pad"
                helperText="Start and end must fit before the deadline and not overlap a job you already have (travel time is added)."
              />
              <ProviderSchedule compact />
              <Input
                label="Message (optional)"
                placeholder="Write a short proposal"
                value={bidMessage}
                onChangeText={setBidMessage}
                multiline
                numberOfLines={3}
              />
              <Button
                title={isSubmittingBid ? "Submitting..." : "Place Bid"}
                onPress={() => void submitBid()}
                loading={isSubmittingBid}
              />
            </View>
          ) : (
            <Text style={styles.body}>
              {isBidLimitReached
                ? "This task is no longer accepting bids."
                : "Sign in as a provider to place a bid on this task."}
            </Text>
          )}

          <ScrollView style={styles.bidList} nestedScrollEnabled>
            {taskBids.length === 0 ? (
              <Text style={styles.emptyText}>No bids yet.</Text>
            ) : (
              taskBids.map((bid) => {
                const amount = Number((bid as any).price ?? bid.amount ?? 0);
                const bidProvider = (bid as any)?.provider?.name || "Provider";
                return (
                  <View key={String(bid.id)} style={styles.bidItem}>
                    <View style={styles.topRow}>
                      {bid.providerId ? (
                        <Pressable accessibilityRole="link" accessibilityHint="Opens the provider's profile" onPress={() => openProfile(bid.providerId)}>
                          <Text style={[styles.bidProvider, styles.bidProviderLink]}>{bidProvider}</Text>
                        </Pressable>
                      ) : (
                        <Text style={styles.bidProvider}>{bidProvider}</Text>
                      )}
                      <Text style={styles.bidPrice}>{formatCurrency(amount)}</Text>
                    </View>
                    <Text style={styles.bidMeta}>Status: {String(bid.status || "PENDING")}</Text>
                    <Text style={styles.bidMeta}>
                      Rating: {Number(bid.provider?.rating || 0).toFixed(1)} ({bid.provider?.ratingCount || 0}) · Completed: {bid.provider?.completedTasks || 0} · Expertise: {bid.provider?.expertiseMatch ? "Yes" : "Not listed"}
                    </Text>
                    {bid.proposedStartAt ? (
                      <Text style={styles.bidMeta}>
                        Starts {new Date(bid.proposedStartAt).toLocaleString()}{bid.estimatedHours ? ` · about ${bid.estimatedHours} h` : ""}
                      </Text>
                    ) : null}
                    {bid.message ? <Text style={styles.bidMessage}>{bid.message}</Text> : null}
                    {canAssignProvider ? (
                      <View style={styles.assignWrap}>
                        <Button
                          title={assigningBidId === bid.id ? "Assigning..." : "Assign Provider"}
                          size="sm"
                          onPress={() => void assignBid(bid.id)}
                          loading={assigningBidId === bid.id}
                        />
                      </View>
                    ) : null}
                  </View>
                );
              })
            )}
          </ScrollView>
        </View>
      </Card>
    </MarketplaceShell>
  );
}

function InfoRow({ label, value }: { label: string; value: string }): React.ReactElement {
  return (
    <View style={styles.infoRow}>
      <Text style={styles.infoLabel}>{label}</Text>
      <Text style={styles.infoValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  riskBox: { gap: 6, padding: 12, borderRadius: radius.md, borderWidth: 1, borderColor: colors.warning[200], backgroundColor: colors.warning[50] },
  riskBoxHigh: { borderColor: colors.danger[200], backgroundColor: colors.danger[50] },
  riskTitle: { fontSize: 15, fontWeight: "800", color: colors.warning[600] },
  riskBody: { fontSize: 13, lineHeight: 19, color: colors.dark[700] },
  riskReason: { fontWeight: "700" },
  riskTextHigh: { color: colors.danger[700] },
  expiredBox: {
    gap: 8,
    padding: 12,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.dark[200],
    backgroundColor: colors.dark[50],
  },
  expiredText: { color: colors.dark[700], fontSize: 13, lineHeight: 19 },
  headerRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 10,
  },
  detailBody: {
    gap: 12,
  },
  topRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: 10,
  },
  title: {
    flex: 1,
    color: colors.dark[900],
    fontSize: 22,
    lineHeight: 28,
    fontWeight: "800",
  },
  body: {
    color: colors.dark[700],
    fontSize: 14,
    lineHeight: 20,
  },
  budget: {
    color: colors.success[700],
    fontSize: 16,
    lineHeight: 20,
    fontWeight: "800",
  },
  priceSummary: {
    alignItems: "flex-end",
    gap: 1,
  },
  priceLabel: {
    color: colors.dark[500],
    fontSize: 10,
    lineHeight: 14,
    fontWeight: "600",
  },
  agreedPrice: {
    color: colors.primary[700],
    fontSize: 17,
    lineHeight: 22,
    fontWeight: "800",
  },
  badgeRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  infoBox: {
    borderWidth: 1,
    borderColor: colors.dark[200],
    borderRadius: radius.lg,
    backgroundColor: colors.dark[50],
    overflow: "hidden",
  },
  infoRow: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.dark[200],
    gap: 2,
  },
  infoLabel: {
    color: colors.dark[500],
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "700",
  },
  infoValue: {
    color: colors.dark[800],
    fontSize: 13,
    lineHeight: 18,
    fontWeight: "600",
  },
  actionRow: {
    flexDirection: "row",
    gap: 10,
  },
  actionButton: {
    flex: 1,
  },
  bidSection: {
    gap: 12,
  },
  sortRow: {
    gap: 8,
    paddingRight: 8,
  },
  sortChip: {
    borderWidth: 1,
    borderColor: colors.dark[200],
    borderRadius: radius.pill,
    paddingHorizontal: 11,
    paddingVertical: 7,
    backgroundColor: colors.white,
  },
  sortChipActive: {
    borderColor: colors.primary[500],
    backgroundColor: colors.primary[50],
  },
  sortText: {
    color: colors.dark[600],
    fontSize: 12,
    fontWeight: "700",
  },
  sortTextActive: {
    color: colors.primary[700],
  },
  bidForm: {
    gap: 10,
  },
  paymentList: {
    marginTop: 12,
    gap: 8,
  },
  sectionSmallTitle: {
    color: colors.dark[700],
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "700",
  },
  paymentItem: {
    borderWidth: 1,
    borderColor: colors.dark[200],
    borderRadius: radius.lg,
    backgroundColor: colors.dark[50],
    padding: 10,
    gap: 2,
  },
  paymentItemTitle: {
    color: colors.dark[800],
    fontSize: 12,
    lineHeight: 17,
    fontWeight: "700",
  },
  paymentItemMeta: {
    color: colors.dark[600],
    fontSize: 12,
    lineHeight: 16,
  },
  bidList: {
    maxHeight: 280,
  },
  bidItem: {
    borderWidth: 1,
    borderColor: colors.dark[200],
    borderRadius: radius.lg,
    backgroundColor: colors.dark[50],
    padding: 12,
    marginBottom: 8,
    gap: 4,
  },
  bidProvider: {
    color: colors.dark[900],
    fontSize: 14,
    lineHeight: 18,
    fontWeight: "700",
  },
  bidProviderLink: {
    color: colors.primary[700],
    textDecorationLine: "underline",
  },
  profileLink: {
    color: colors.primary[700],
    fontSize: 13,
    fontWeight: "600",
    textDecorationLine: "underline",
    paddingVertical: 4,
  },
  bidPrice: {
    color: colors.success[700],
    fontSize: 14,
    lineHeight: 18,
    fontWeight: "800",
  },
  bidMeta: {
    color: colors.dark[600],
    fontSize: 12,
    lineHeight: 16,
  },
  bidMessage: {
    color: colors.dark[700],
    fontSize: 12,
    lineHeight: 17,
  },
  assignWrap: {
    marginTop: 8,
  },
  emptyText: {
    color: colors.dark[500],
    fontSize: 13,
    lineHeight: 18,
  },
  centerBox: {
    alignItems: "center",
    gap: 8,
  },
});
