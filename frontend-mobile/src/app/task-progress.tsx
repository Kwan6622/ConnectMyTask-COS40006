import { CompletionPin } from '@/components/CompletionPin';
import { TaskChat } from '@/components/TaskChat';
import { ProviderCancel } from '@/components/ProviderCancel';
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, Image, Pressable, StyleSheet, Text, View } from "react-native";
import * as ImagePicker from "expo-image-picker";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { MarketplaceShell } from "@/components/MarketplaceShell";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { Input } from "@/components/Input";
import { useAuthStore } from "@/store/authStore";
import { useTaskStore } from "@/store/taskStore";
import { api } from "@/services/api";
import { TaskTrackingMap } from "@/components/TaskTrackingMap";
import { TaskLocationVerification } from "@/types";
import { colors, radius } from "@/theme/tokens";
import { uploadImageToCloudinary } from "@/utils/cloudinaryUpload";
import { isVerificationCurrent } from "@/utils/locationVerification";
import {
  formatCurrency,
  formatDate,
  formatDateTime,
  formatTaskStatusLabel,
  getStatusVariant,
  isViewOnlyTask,
  variantColors,
  getDisplayName,
  isProvider,
  isRequester,
} from "@/utils/taskUtils";

export default function TaskProgressPage(): React.ReactElement {
  const router = useRouter();
  const params = useLocalSearchParams<{ taskId?: string }>();
  const user = useAuthStore((state) => state.user);
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const {
    requesterTasks,
    assignedTasks,
    currentTask,
    taskProgressUpdates,
    taskSubtasks,
    taskProgressSummary,
    taskDisputes,
    taskActivityLogs,
    fetchRequesterTasks,
    fetchAssignedTasks,
    fetchTaskProgress,
    addTaskProgressUpdate,
    updateTaskSubtaskStatus,
    confirmTaskCompletion,
    openTaskDispute,
    isLoading,
  } = useTaskStore((state) => ({
    requesterTasks: state.requesterTasks,
    assignedTasks: state.assignedTasks,
    currentTask: state.currentTask,
    taskProgressUpdates: state.taskProgressUpdates,
    taskSubtasks: state.taskSubtasks,
    taskProgressSummary: state.taskProgressSummary,
    taskDisputes: state.taskDisputes,
    taskActivityLogs: state.taskActivityLogs,
    fetchRequesterTasks: state.fetchRequesterTasks,
    fetchAssignedTasks: state.fetchAssignedTasks,
    fetchTaskProgress: state.fetchTaskProgress,
    addTaskProgressUpdate: state.addTaskProgressUpdate,
    updateTaskSubtaskStatus: state.updateTaskSubtaskStatus,
    confirmTaskCompletion: state.confirmTaskCompletion,
    openTaskDispute: state.openTaskDispute,
    isLoading: state.isLoading,
  }));

  const [progressPercent, setProgressPercent] = useState("");
  const [isPublishing, setIsPublishing] = useState(false);
  const [note, setNote] = useState("");
  const [milestoneStatus, setMilestoneStatus] = useState("");
  const [proofImages, setProofImages] = useState<ImagePicker.ImagePickerAsset[]>([]);
  const [markAsCompleted, setMarkAsCompleted] = useState(false);
  const [disputeReason, setDisputeReason] = useState("QUALITY_ISSUE");
  const [disputeDescription, setDisputeDescription] = useState("");
  const [disputeImages, setDisputeImages] = useState<ImagePicker.ImagePickerAsset[]>([]);
  const [updatingSubtaskId, setUpdatingSubtaskId] = useState<string | number | null>(null);
  const [verification, setVerification] = useState<TaskLocationVerification | null>(null);

  useEffect(() => {
    if (!isAuthenticated || !user) return;
    if (isRequester(user)) {
      void fetchRequesterTasks();
    }
    if (isProvider(user)) {
      void fetchAssignedTasks();
    }
  }, [fetchAssignedTasks, fetchRequesterTasks, isAuthenticated, user]);

  const trackableTasks = useMemo(
    // Cancelled or expired tasks can only be viewed from their task page.
    () => (isProvider(user) ? assignedTasks : requesterTasks).filter((task) => !isViewOnlyTask(task.status)),
    [assignedTasks, requesterTasks, user]
  );

  const selectedTaskId = typeof params.taskId === "string" ? params.taskId : undefined;

  // The progress summary is refetched often (focus, polling). Prefill the optional
  // fields once per task only, so a refetch never overwrites what the provider is
  // typing. The progress field itself stays empty and shows the current value as a hint.
  const prefilledTaskIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (!taskProgressSummary || !selectedTaskId) return;
    if (prefilledTaskIdRef.current === String(selectedTaskId)) return;
    prefilledTaskIdRef.current = String(selectedTaskId);
    setProgressPercent("");
    setMilestoneStatus(taskProgressSummary.milestoneStatus || "");
  }, [selectedTaskId, taskProgressSummary]);
  const isRequesterView = isRequester(user);
  const isProviderView = isProvider(user);
  const isOwner = currentTask ? String(currentTask.createdById) === String(user?.id) : false;
  const isAssignedProvider = currentTask ? String(currentTask.assignedProviderId) === String(user?.id) : false;
  const locationVerified = isVerificationCurrent(verification);
  const canManageProgress =
    isProviderView &&
    isAssignedProvider &&
    currentTask != null &&
    currentTask.escrowStatus === 'HELD' &&
    locationVerified &&
    ["ASSIGNED", "IN_PROGRESS"].includes(String(currentTask.status));
  // Once the provider publishes the task as completed, the update panel is read-only.
  const isProgressLocked =
    isProviderView &&
    isAssignedProvider &&
    currentTask != null &&
    ["PENDING_CONFIRMATION", "COMPLETED", "AWAITING_PAYMENT"].includes(String(currentTask.status));
  const canConfirm =
    isRequesterView &&
    isOwner &&
    currentTask != null &&
    currentTask.escrowStatus === 'HELD' &&
    ["PENDING_CONFIRMATION", "COMPLETED"].includes(String(currentTask.status));
  const canOpenDispute =
    currentTask != null &&
    (isOwner || isAssignedProvider) &&
    !["PAID", "CANCELLED"].includes(String(currentTask.status));
  const summaryProgress = Math.max(0, Math.min(100, taskProgressSummary?.progressPercent ?? 0));
  const totalSubtasks = taskSubtasks.length;
  const doneSubtasks = taskSubtasks.filter((item) => item.status === "DONE").length;

  const refreshVerification = useCallback(async (): Promise<TaskLocationVerification | null> => {
    if (!selectedTaskId || !currentTask || (!isOwner && !isAssignedProvider)) return null;
    try {
      const response = await api.tracking.getVerification(selectedTaskId);
      setVerification(response.data);
      return response.data;
    } catch {
      setVerification(null);
      return null;
    }
  }, [currentTask, isAssignedProvider, isOwner, selectedTaskId]);

  useEffect(() => {
    const interval = setInterval(() => void refreshVerification(), 30000);
    return () => clearInterval(interval);
  }, [refreshVerification]);

  useEffect(() => {
    if (!verification?.isValid || !verification.expiresAt) return;
    const delay = new Date(verification.expiresAt).getTime() - Date.now();
    if (delay <= 0) {
      setVerification((current) => current ? { ...current, isValid: false } : current);
      return;
    }
    const timeout = setTimeout(() => {
      setVerification((current) => current ? { ...current, isValid: false } : current);
    }, Math.min(delay + 25, 2147483647));
    return () => clearTimeout(timeout);
  }, [verification?.expiresAt, verification?.isValid]);

  useFocusEffect(useCallback(() => {
    void refreshVerification();
    if (selectedTaskId) void fetchTaskProgress(selectedTaskId);
  }, [fetchTaskProgress, refreshVerification, selectedTaskId]));

  const pickImage = async (target: "proof" | "dispute"): Promise<void> => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: false,
      quality: 0.8,
    });
    if (result.canceled || !result.assets?.[0]) return;

    if (target === "proof") {
      setProofImages((current) => [...current, result.assets[0]].slice(0, 3));
      return;
    }
    setDisputeImages((current) => [...current, result.assets[0]].slice(0, 3));
  };

  const publishProgressUpdate = async (): Promise<void> => {
    if (!selectedTaskId || !currentTask) return;
    if (currentTask.escrowStatus !== 'HELD') {
      Alert.alert('Work blocked', 'Awaiting requester deposit');
      return;
    }
    const latestVerification = await refreshVerification();
    if (!isVerificationCurrent(latestVerification)) {
      Alert.alert('Work blocked', 'Please verify your location on the mobile app');
      return;
    }
    if (!note.trim()) {
      Alert.alert("Work summary required", "Add a note before publishing progress.");
      return;
    }

    if (!progressPercent.trim()) {
      Alert.alert("Progress required", "Enter the new progress percent (0-100).");
      return;
    }
    const parsedProgress = Number(progressPercent);
    if (!Number.isFinite(parsedProgress) || parsedProgress < 0 || parsedProgress > 100) {
      Alert.alert("Invalid progress", "Progress percent must be between 0 and 100.");
      return;
    }

    if (isPublishing) return;
    setIsPublishing(true);
    try {
      const attachmentUrls = await Promise.all(
        proofImages.map((asset) =>
          uploadImageToCloudinary({
            uri: asset.uri,
            fileName: asset.fileName || `proof-${Date.now()}.jpg`,
            mimeType: asset.mimeType,
          })
        )
      );

      await addTaskProgressUpdate(selectedTaskId, {
        progressPercent: parsedProgress,
        note: note.trim(),
        attachments: attachmentUrls,
        milestoneStatus: milestoneStatus.trim() || undefined,
        markAsCompleted,
      });

      setNote("");
      setProgressPercent("");
      setProofImages([]);
      setMarkAsCompleted(false);
      if (!markAsCompleted) {
        Alert.alert("Progress updated", "The task timeline has been refreshed from the shared backend.");
      } else if (String(useTaskStore.getState().currentTask?.status) === "PAID") {
        Alert.alert("Task completed", "Completed with the requester's PIN. Your payment has been released.");
      } else {
        Alert.alert(
          "Marked as completed",
          "Ask the requester for the completion PIN. If they do not respond within 24 hours, you are paid automatically."
        );
      }
    } catch (error: any) {
      const message = error?.response?.data?.message || error?.message || "Failed to update progress.";
      Alert.alert("Update failed", message);
    } finally {
      setIsPublishing(false);
    }
  };

  const handleConfirmCompletion = async (): Promise<void> => {
    if (!selectedTaskId) return;

    try {
      const result = await confirmTaskCompletion(selectedTaskId);
      Alert.alert(
        "Completion confirmed",
        result.settlementPending
          ? "Escrow remains held; settlement can be retried."
          : "TEST/DEMO settlement recorded; no Stripe Connect payout was sent."
      );
    } catch (error: any) {
      const message = error?.response?.data?.message || error?.message || "Failed to confirm completion.";
      Alert.alert("Confirmation failed", message);
    }
  };

  const handleUpdateSubtask = async (
    subtaskId: string | number,
    status: "PENDING" | "IN_PROGRESS" | "DONE"
  ): Promise<void> => {
    if (!selectedTaskId || !currentTask) return;
    if (currentTask.escrowStatus !== 'HELD') {
      Alert.alert('Work blocked', 'Awaiting requester deposit');
      return;
    }
    const latestVerification = await refreshVerification();
    if (!isVerificationCurrent(latestVerification)) {
      Alert.alert('Work blocked', 'Please verify your location on the mobile app');
      return;
    }
    setUpdatingSubtaskId(subtaskId);
    try {
      await updateTaskSubtaskStatus(selectedTaskId, subtaskId, status);
    } catch (error: any) {
      const message = error?.response?.data?.message || error?.message || "Failed to update checklist item.";
      Alert.alert("Checklist update failed", message);
    } finally {
      setUpdatingSubtaskId(null);
    }
  };

  const handleOpenDispute = async (): Promise<void> => {
    if (!selectedTaskId || !disputeDescription.trim()) {
      Alert.alert("Dispute details required", "Describe the issue before opening a dispute.");
      return;
    }

    try {
      const evidenceUrls = await Promise.all(
        disputeImages.map((asset) =>
          uploadImageToCloudinary({
            uri: asset.uri,
            fileName: asset.fileName || `dispute-${Date.now()}.jpg`,
            mimeType: asset.mimeType,
          })
        )
      );

      await openTaskDispute(selectedTaskId, {
        reason: disputeReason as any,
        description: disputeDescription.trim(),
        evidenceUrls,
      });
      setDisputeDescription("");
      setDisputeImages([]);
      Alert.alert("Dispute opened", "The dispute was sent to the shared task workflow.");
    } catch (error: any) {
      const message = error?.response?.data?.message || error?.message || "Failed to open dispute.";
      Alert.alert("Dispute failed", message);
    }
  };

  if (!isAuthenticated || !user) {
    return (
      <MarketplaceShell activeRoute={isProvider(user) ? "tracking" : "progress"}>
        <Card>
          <View style={styles.promptBox}>
            <Text style={styles.promptTitle}>Sign in to manage task progress</Text>
            <Text style={styles.promptBody}>
              Task progress is role-aware and stays synced with the same backend flow used on web.
            </Text>
            <Button title="Sign In" onPress={() => router.push("/sign-in")} />
          </View>
        </Card>
      </MarketplaceShell>
    );
  }

  return (
    <MarketplaceShell activeRoute={isProvider(user) ? "tracking" : "progress"}>
      <View style={styles.headerCopy}>
        <Text style={styles.pageTitle}>{isProviderView ? "My Assigned Tasks" : "Task Progress"}</Text>
        <Text style={styles.pageSubtitle}>
          {isProviderView
            ? "Select an assigned task to share your journey and update its progress."
            : "Follow the progress and live location for your tasks."}
        </Text>
      </View>

      <Card>
        <Text style={styles.sectionTitle}>Select a task</Text>
        <View style={styles.selectorList}>
          {trackableTasks.length === 0 ? (
            <Text style={styles.emptyText}>No trackable tasks yet.</Text>
          ) : (
            trackableTasks.map((task) => (
              <Pressable
                key={String(task.id)}
                onPress={() =>
                  router.replace({ pathname: "/task-progress", params: { taskId: String(task.id) } })
                }
                style={[
                  styles.selectorItem,
                  String(task.id) === String(selectedTaskId) ? styles.selectorItemActive : null,
                ]}
              >
                <Text
                  style={[
                    styles.selectorTitle,
                    String(task.id) === String(selectedTaskId) ? styles.selectorTitleActive : null,
                  ]}
                >
                  {task.title}
                </Text>
                <Text style={styles.selectorMeta}>
                  {formatTaskStatusLabel(task.status)} · {task.escrowAmount != null ? `Agreed ${formatCurrency(Number(task.escrowAmount))}` : `Budget ${formatCurrency(Number(task.budget || 0))}`}
                </Text>
              </Pressable>
            ))
          )}
        </View>
      </Card>

      {selectedTaskId && currentTask && String(currentTask.id) === selectedTaskId && (isOwner || isAssignedProvider) && ['IN_PROGRESS', 'PENDING_CONFIRMATION'].includes(String(currentTask.status)) ? (
        <CompletionPin
          taskId={selectedTaskId}
          requester={isOwner}
          awaitingConfirmation={currentTask.status === 'PENDING_CONFIRMATION'}
          onCompleted={() => { void fetchTaskProgress(selectedTaskId); }}
        />
      ) : null}
      {selectedTaskId && currentTask && String(currentTask.id) === selectedTaskId && isAssignedProvider && currentTask.status === 'ASSIGNED' && taskProgressUpdates.length === 0 ? (
        <ProviderCancel taskId={selectedTaskId} onCancelled={() => router.replace('/provider-dashboard')} />
      ) : null}
      {selectedTaskId && currentTask && String(currentTask.id) === selectedTaskId && currentTask.assignedProviderId && (isOwner || isAssignedProvider) ? (
        <TaskChat taskId={selectedTaskId} />
      ) : null}
      {selectedTaskId && currentTask && String(currentTask.id) === selectedTaskId ? (
        <>
          <Card>
            <View style={styles.summaryTop}>
              <View style={styles.summaryCopy}>
                <Text style={styles.currentTaskTitle}>{currentTask.title}</Text>
                <Text style={styles.currentTaskBody}>{currentTask.description}</Text>
                <Text style={styles.currentTaskBody}>Original budget: {formatCurrency(Number(currentTask.budget || 0))}</Text>
                {currentTask.escrowAmount != null ? <Text style={styles.currentTaskBody}>Agreed price: {formatCurrency(Number(currentTask.escrowAmount))}</Text> : null}
                <Text>{currentTask.escrowStatus === 'HELD' ? 'Escrow FUNDED' : 'Awaiting requester deposit'}</Text>
                {currentTask.scheduledStartAt ? (
                  <Text style={styles.currentTaskBody}>
                    Planned start: {new Date(currentTask.scheduledStartAt).toLocaleString()}{currentTask.estimatedHours ? ` · about ${currentTask.estimatedHours} h` : ''}
                  </Text>
                ) : null}
              </View>
              <View style={[styles.summaryBadge, variantColors(getStatusVariant(currentTask.status))]}>
                <Text style={[styles.summaryBadgeText, { color: variantColors(getStatusVariant(currentTask.status)).color }]}>{formatTaskStatusLabel(currentTask.status)}</Text>
              </View>
            </View>

            <View style={styles.summaryMetrics}>
              <SummaryMetric label="Progress" value={`${summaryProgress}%`} />
              <SummaryMetric
                label="Latest Milestone"
                value={taskProgressSummary?.milestoneStatus || "No milestone yet"}
              />
              <SummaryMetric
                label="Subtasks Done"
                value={`${taskProgressSummary?.completedSubtasks ?? 0}/${taskProgressSummary?.totalSubtasks ?? 0}`}
              />
            </View>

            <View style={styles.progressTrack}>
              <View style={[styles.progressFill, { width: `${summaryProgress}%` }]} />
            </View>
          </Card>

          {currentTask.assignedProviderId && currentTask.escrowStatus === "HELD" ? (
            <TaskTrackingMap key={String(currentTask.id)} task={currentTask} user={user} />
          ) : null}

          <Card title="Progress Timeline">
            {taskProgressUpdates.length === 0 ? (
              <Text style={styles.emptyText}>No progress updates yet.</Text>
            ) : (
              <View style={styles.timelineList}>
                {taskProgressUpdates.map((update) => (
                  <View key={String(update.id)} style={styles.timelineItem}>
                    <View style={styles.timelineDot} />
                    <View style={styles.timelineBody}>
                      <Text style={styles.timelineTitle}>{update.progressPercent}% complete</Text>
                      <Text style={styles.timelineMeta}>
                        {update.milestoneStatus || "General update"} · {formatDateTime(update.createdAt)}
                      </Text>
                      <Text style={styles.timelineNote}>{update.note}</Text>
                      {update.attachments?.length ? (
                        <Text style={styles.timelineAttachment}>{update.attachments.length} proof image(s) attached</Text>
                      ) : null}
                    </View>
                  </View>
                ))}
              </View>
            )}
          </Card>

          <Card title="Subtask Checklist">
            {taskSubtasks.length === 0 ? (
              <Text style={styles.emptyText}>No subtasks/checkpoints available for this task yet.</Text>
            ) : (
              <View style={styles.subtaskList}>
                <Text style={styles.subtaskSummary}>
                  Completed: {doneSubtasks}/{totalSubtasks}
                </Text>
                {taskSubtasks.map((subtask) => {
                  const isDone = subtask.status === "DONE";
                  return (
                    <View
                      key={String(subtask.id)}
                      style={[styles.subtaskItem, isDone && styles.subtaskItemDone]}
                      accessibilityState={{ disabled: isDone }}
                    >
                      <View style={styles.subtaskCopy}>
                        <Text style={[styles.subtaskTitle, isDone && styles.subtaskTitleDone]}>
                          {isDone ? "✓ " : ""}{subtask.title}
                        </Text>
                        <Text style={styles.subtaskMeta}>
                          {subtask.progressPercent ? `${subtask.progressPercent}%` : "Checkpoint"} · {isDone ? "Completed" : subtask.status}
                        </Text>
                      </View>
                      {canManageProgress && !isDone ? (
                        <View style={styles.subtaskActions}>
                          {subtask.status !== "IN_PROGRESS" ? (
                            <Button
                              title="Start"
                              size="sm"
                              variant="outline"
                              onPress={() => void handleUpdateSubtask(subtask.id, "IN_PROGRESS")}
                              loading={updatingSubtaskId === subtask.id}
                            />
                          ) : null}
                          <Button
                            title="Done"
                            size="sm"
                            onPress={() => void handleUpdateSubtask(subtask.id, "DONE")}
                            loading={updatingSubtaskId === subtask.id}
                          />
                        </View>
                      ) : null}
                    </View>
                  );
                })}
              </View>
            )}
          </Card>

          <Card title="Task Team">
            <View style={styles.teamList}>
              <Text style={styles.teamItem}>Requester: {getDisplayName(currentTask.createdBy || currentTask.client)}</Text>
              <Text style={styles.teamItem}>
                Assigned Provider: {getDisplayName(currentTask.assignedProvider || currentTask.provider)}
              </Text>
            </View>
          </Card>

          {taskActivityLogs.length > 0 ? (
            <Card title="Activity">
              <View style={styles.activityList}>
                {taskActivityLogs.slice(0, 4).map((item) => (
                  <View key={String(item.id)} style={styles.activityItem}>
                    <Text style={styles.activityMessage}>{item.message}</Text>
                    <Text style={styles.activityMeta}>{formatDateTime(item.createdAt)}</Text>
                  </View>
                ))}
              </View>
            </Card>
          ) : null}

          {canManageProgress || isProgressLocked ? (
            <Card title="Provider Update Panel">
              {isProgressLocked ? (
                <Text style={styles.lockedNotice}>
                  This task has been published as completed. The update panel is locked.
                </Text>
              ) : null}
              <View
                style={[styles.form, isProgressLocked ? styles.formLocked : null]}
                pointerEvents={isProgressLocked ? "none" : "auto"}
              >
                <Input
                  label="Progress (%)"
                  keyboardType="numeric"
                  value={progressPercent}
                  onChangeText={(text) => setProgressPercent(text.replace(/[^\d]/g, "").slice(0, 3))}
                  placeholder={`Current: ${summaryProgress}%`}
                  editable={!isProgressLocked}
                />
                <Input
                  label="Work Summary Note"
                  value={note}
                  onChangeText={setNote}
                  editable={!isProgressLocked}
                  multiline
                  numberOfLines={4}
                />
                <Input
                  label="Milestone Status"
                  value={milestoneStatus}
                  onChangeText={setMilestoneStatus}
                  editable={!isProgressLocked}
                />

                <View style={styles.imageUploadBox}>
                  <Text style={styles.sectionSubTitle}>Proof Images</Text>
                  <Button title="Choose Image" size="sm" onPress={() => void pickImage("proof")} />
                  {proofImages.map((asset, index) => (
                    <View key={`${asset.uri}-${index}`} style={styles.uploadRow}>
                      <Image source={{ uri: asset.uri }} style={styles.uploadThumb} />
                      <Text style={styles.uploadText} numberOfLines={1}>
                        {asset.fileName || `proof-${index + 1}.jpg`}
                      </Text>
                    </View>
                  ))}
                </View>

                <Pressable style={styles.checkboxRow} onPress={() => setMarkAsCompleted((current) => !current)}>
                  <View style={[styles.checkbox, markAsCompleted ? styles.checkboxChecked : null]} />
                  <Text style={styles.checkboxText}>
                    Mark task as completed when publishing this update
                  </Text>
                </Pressable>

                <Button
                  title={isProgressLocked ? "Published as completed" : isPublishing ? "Publishing..." : "Publish"}
                  disabled={isPublishing || isProgressLocked}
                  onPress={() => void publishProgressUpdate()}
                />
              </View>
            </Card>
          ) : null}

          {canConfirm ? (
            <Card title="Requester Confirmation">
              <View style={styles.confirmBox}>
                <Text style={styles.confirmText}>
                  Provider marked this task as completed. Confirm when work quality is accepted. Settlement is TEST/DEMO only; no Stripe Connect payout is sent.
                </Text>
                <Button title="Confirm Completion" onPress={() => void handleConfirmCompletion()} />
              </View>
            </Card>
          ) : null}

          {canOpenDispute ? (
            <Card title="Open Dispute">
              <View style={styles.form}>
                <Input
                  label="Reason"
                  value={disputeReason}
                  onChangeText={setDisputeReason}
                  helperText="Examples: QUALITY_ISSUE, PROVIDER_NOT_DELIVERING, PAYMENT_ISSUE"
                />
                <Input
                  label="Description"
                  value={disputeDescription}
                  onChangeText={setDisputeDescription}
                  multiline
                  numberOfLines={4}
                />
                <View style={styles.imageUploadBox}>
                  <Text style={styles.sectionSubTitle}>Evidence Images</Text>
                  <Button title="Choose Image" size="sm" variant="outline" onPress={() => void pickImage("dispute")} />
                  {disputeImages.map((asset, index) => (
                    <View key={`${asset.uri}-${index}`} style={styles.uploadRow}>
                      <Image source={{ uri: asset.uri }} style={styles.uploadThumb} />
                      <Text style={styles.uploadText} numberOfLines={1}>
                        {asset.fileName || `evidence-${index + 1}.jpg`}
                      </Text>
                    </View>
                  ))}
                </View>
                <Button title="Open Dispute" variant="outline" onPress={() => void handleOpenDispute()} />
              </View>
            </Card>
          ) : null}

          {taskDisputes.length > 0 ? (
            <Card title="Disputes">
              <View style={styles.disputeList}>
                {taskDisputes.map((dispute) => (
                  <View key={String(dispute.id)} style={styles.disputeItem}>
                    <Text style={styles.disputeReason}>{dispute.reason.replaceAll("_", " ")}</Text>
                    <Text style={styles.disputeStatus}>{dispute.status}</Text>
                    {dispute.description ? <Text style={styles.disputeBody}>{dispute.description}</Text> : null}
                    {dispute.adminNote && !["OPEN", "UNDER_REVIEW"].includes(dispute.status) ? (
                      <Text style={styles.disputeBody}>Admin decision: {dispute.adminNote}{dispute.resolution && dispute.resolution !== dispute.adminNote ? `
${dispute.resolution}` : ""}</Text>
                    ) : null}
                  </View>
                ))}
              </View>
            </Card>
          ) : null}
        </>
      ) : selectedTaskId ? (
        <Card>
          <Text style={styles.emptyText}>Loading task progress...</Text>
        </Card>
      ) : null}
    </MarketplaceShell>
  );
}

function SummaryMetric({
  label,
  value,
}: {
  label: string;
  value: string;
}): React.ReactElement {
  return (
    <View style={styles.metricCard}>
      <Text style={styles.metricLabel}>{label}</Text>
      <Text style={styles.metricValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  headerCopy: {
    gap: 2,
  },
  pageTitle: {
    color: colors.dark[900],
    fontSize: 30,
    lineHeight: 36,
    fontWeight: "800",
  },
  pageSubtitle: {
    color: colors.dark[600],
    fontSize: 14,
    lineHeight: 20,
  },
  sectionTitle: {
    color: colors.dark[900],
    fontSize: 17,
    lineHeight: 22,
    fontWeight: "800",
    marginBottom: 10,
  },
  sectionSubTitle: {
    color: colors.dark[700],
    fontSize: 13,
    lineHeight: 18,
    fontWeight: "700",
  },
  selectorList: {
    gap: 8,
  },
  selectorItem: {
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.dark[200],
    backgroundColor: colors.white,
    padding: 12,
    gap: 2,
  },
  selectorItemActive: {
    borderColor: colors.primary[500],
    backgroundColor: colors.primary[50],
  },
  selectorTitle: {
    color: colors.dark[900],
    fontSize: 14,
    lineHeight: 20,
    fontWeight: "700",
  },
  selectorTitleActive: {
    color: colors.primary[700],
  },
  selectorMeta: {
    color: colors.dark[500],
    fontSize: 12,
    lineHeight: 16,
  },
  summaryTop: {
    gap: 12,
  },
  summaryCopy: {
    gap: 6,
  },
  currentTaskTitle: {
    color: colors.dark[900],
    fontSize: 22,
    lineHeight: 28,
    fontWeight: "800",
  },
  currentTaskBody: {
    color: colors.dark[600],
    fontSize: 14,
    lineHeight: 20,
  },
  summaryBadge: {
    alignSelf: "flex-start",
    borderRadius: radius.pill,
    backgroundColor: colors.primary[50],
    borderWidth: 1,
    borderColor: colors.primary[200],
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  summaryBadgeText: {
    color: colors.primary[700],
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "800",
  },
  summaryMetrics: {
    gap: 10,
    marginTop: 12,
  },
  metricCard: {
    borderRadius: radius.lg,
    backgroundColor: colors.dark[50],
    padding: 12,
    gap: 2,
  },
  metricLabel: {
    color: colors.dark[500],
    fontSize: 11,
    lineHeight: 15,
    fontWeight: "700",
  },
  metricValue: {
    color: colors.dark[900],
    fontSize: 16,
    lineHeight: 22,
    fontWeight: "800",
  },
  progressTrack: {
    height: 10,
    borderRadius: 999,
    backgroundColor: colors.dark[200],
    marginTop: 14,
    overflow: "hidden",
  },
  progressFill: {
    height: "100%",
    backgroundColor: colors.primary[600],
  },
  timelineList: {
    gap: 12,
  },
  timelineItem: {
    flexDirection: "row",
    gap: 10,
  },
  timelineDot: {
    width: 12,
    height: 12,
    borderRadius: 999,
    backgroundColor: colors.primary[600],
    marginTop: 6,
  },
  timelineBody: {
    flex: 1,
    gap: 3,
  },
  timelineTitle: {
    color: colors.dark[900],
    fontSize: 14,
    lineHeight: 18,
    fontWeight: "700",
  },
  timelineMeta: {
    color: colors.dark[500],
    fontSize: 12,
    lineHeight: 16,
  },
  timelineNote: {
    color: colors.dark[700],
    fontSize: 13,
    lineHeight: 18,
  },
  timelineAttachment: {
    color: colors.primary[700],
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "700",
  },
  teamList: {
    gap: 8,
  },
  teamItem: {
    color: colors.dark[700],
    fontSize: 14,
    lineHeight: 20,
    fontWeight: "600",
  },
  activityList: {
    gap: 8,
  },
  activityItem: {
    borderRadius: radius.lg,
    backgroundColor: colors.dark[50],
    padding: 12,
    gap: 3,
  },
  activityMessage: {
    color: colors.dark[800],
    fontSize: 13,
    lineHeight: 18,
    fontWeight: "600",
  },
  activityMeta: {
    color: colors.dark[500],
    fontSize: 11,
    lineHeight: 15,
  },
  subtaskList: {
    gap: 10,
  },
  subtaskSummary: {
    color: colors.dark[700],
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "700",
  },
  subtaskItem: {
    borderWidth: 1,
    borderColor: colors.dark[200],
    borderRadius: radius.lg,
    backgroundColor: colors.dark[50],
    padding: 10,
    gap: 10,
  },
  subtaskItemDone: {
    backgroundColor: colors.dark[100],
    borderColor: colors.dark[200],
    opacity: 0.6,
  },
  subtaskCopy: {
    gap: 2,
  },
  subtaskTitleDone: {
    color: colors.dark[500],
    textDecorationLine: "line-through",
  },
  subtaskTitle: {
    color: colors.dark[900],
    fontSize: 14,
    lineHeight: 20,
    fontWeight: "700",
  },
  subtaskMeta: {
    color: colors.dark[600],
    fontSize: 12,
    lineHeight: 16,
  },
  subtaskActions: {
    flexDirection: "row",
    gap: 8,
  },
  form: {
    gap: 12,
  },
  formLocked: {
    opacity: 0.5,
  },
  lockedNotice: {
    marginBottom: 12,
    padding: 10,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.success[200],
    backgroundColor: colors.success[50],
    color: colors.success[700],
    fontSize: 13,
  },
  imageUploadBox: {
    gap: 8,
    borderRadius: radius.lg,
    backgroundColor: colors.dark[50],
    padding: 12,
  },
  uploadRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  uploadThumb: {
    width: 52,
    height: 52,
    borderRadius: radius.md,
  },
  uploadText: {
    flex: 1,
    color: colors.dark[700],
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "600",
  },
  checkboxRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  checkbox: {
    width: 18,
    height: 18,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: colors.dark[300],
    backgroundColor: colors.white,
  },
  checkboxChecked: {
    backgroundColor: colors.primary[600],
    borderColor: colors.primary[600],
  },
  checkboxText: {
    flex: 1,
    color: colors.dark[700],
    fontSize: 13,
    lineHeight: 18,
  },
  confirmBox: {
    gap: 10,
  },
  confirmText: {
    color: colors.dark[700],
    fontSize: 14,
    lineHeight: 20,
  },
  disputeList: {
    gap: 8,
  },
  disputeItem: {
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.danger[200],
    backgroundColor: colors.danger[50],
    padding: 12,
    gap: 3,
  },
  disputeReason: {
    color: colors.danger[700],
    fontSize: 13,
    lineHeight: 18,
    fontWeight: "800",
  },
  disputeStatus: {
    color: colors.danger[700],
    fontSize: 11,
    lineHeight: 15,
    fontWeight: "700",
  },
  disputeBody: {
    color: colors.danger[700],
    fontSize: 12,
    lineHeight: 17,
  },
  emptyText: {
    color: colors.dark[500],
    fontSize: 14,
    lineHeight: 20,
  },
  errorText: {
    color: colors.danger[700],
    fontSize: 13,
    lineHeight: 18,
  },
  promptBox: {
    alignItems: "center",
    gap: 8,
  },
  promptTitle: {
    color: colors.dark[900],
    fontSize: 20,
    lineHeight: 24,
    fontWeight: "800",
    textAlign: "center",
  },
  promptBody: {
    color: colors.dark[600],
    fontSize: 14,
    lineHeight: 20,
    textAlign: "center",
  },
});
