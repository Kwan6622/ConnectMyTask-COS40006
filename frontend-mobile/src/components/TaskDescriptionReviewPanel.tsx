import React from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { colors, radius } from "@/theme/tokens";

export type TaskDescriptionReviewState =
  | { key: string; status: "loading" }
  | { key: string; status: "clear" }
  | { key: string; status: "error"; message: string }
  | {
      key: string;
      status: "vague";
      feedback: string;
      suggestedDescription: string;
    };

interface TaskDescriptionReviewPanelProps {
  review: TaskDescriptionReviewState | null;
  onDismiss: () => void;
  onContinueWithoutReview: () => void;
  onPostOriginal: () => void;
  onSuggestionChange: (description: string) => void;
  onApplySuggestion: () => void;
}

export function TaskDescriptionReviewPanel({
  review,
  onDismiss,
  onContinueWithoutReview,
  onPostOriginal,
  onSuggestionChange,
  onApplySuggestion,
}: TaskDescriptionReviewPanelProps): React.ReactElement | null {
  if (!review) return null;

  if (review.status === "loading") {
    return (
      <View style={[styles.statusBox, styles.loadingBox]} accessibilityRole="progressbar">
        <ActivityIndicator color={colors.primary[700]} />
        <Text style={styles.loadingText}>Checking your description...</Text>
      </View>
    );
  }

  if (review.status === "clear" || review.status === "error") {
    const isClear = review.status === "clear";
    return (
      <View style={[styles.statusBox, isClear ? styles.clearBox : styles.errorBox]}>
        <Text style={[styles.statusText, isClear ? styles.clearText : styles.errorText]}>
          {isClear
            ? "Your description looks clear."
            : `Description review is unavailable. You can continue posting. (${review.message})`}
        </Text>
        {!isClear ? (
          <Pressable onPress={onContinueWithoutReview} accessibilityRole="button">
            <Text style={styles.dismissText}>Continue without review</Text>
          </Pressable>
        ) : null}
        {isClear ? (
          <Pressable onPress={onDismiss} accessibilityRole="button">
            <Text style={styles.dismissText}>Dismiss</Text>
          </Pressable>
        ) : null}
      </View>
    );
  }

  return (
    <View style={styles.suggestionBox} accessibilityLiveRegion="polite">
      <Text style={styles.title}>Your task may need more detail</Text>
      <Text style={styles.feedback}>{review.feedback}</Text>
      <Text style={styles.label}>Suggested wording (edit placeholders to match your task)</Text>
      <TextInput
        multiline
        value={review.suggestedDescription}
        onChangeText={onSuggestionChange}
        style={styles.suggestionInput}
        textAlignVertical="top"
        accessibilityLabel="Suggested task description"
      />
      <View style={styles.actions}>
        <Pressable style={styles.applyButton} onPress={onApplySuggestion} accessibilityRole="button">
          <Text style={styles.applyText}>Use suggestion</Text>
        </Pressable>
        <Pressable style={styles.keepButton} onPress={onDismiss} accessibilityRole="button">
          <Text style={styles.keepText}>Keep editing</Text>
        </Pressable>
        <Pressable style={styles.keepButton} onPress={onPostOriginal} accessibilityRole="button">
          <Text style={styles.keepText}>Post as written</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  statusBox: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    borderRadius: radius.lg,
    borderWidth: 1,
    padding: 12,
  },
  loadingBox: {
    borderColor: colors.primary[200],
    backgroundColor: colors.primary[50],
    justifyContent: "flex-start",
  },
  loadingText: {
    color: colors.primary[700],
    fontSize: 13,
    lineHeight: 18,
  },
  clearBox: {
    borderColor: colors.success[200],
    backgroundColor: colors.success[50],
  },
  errorBox: {
    borderColor: colors.warning[200],
    backgroundColor: colors.warning[50],
  },
  statusText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
  },
  clearText: {
    color: colors.success[700],
  },
  errorText: {
    color: colors.warning[600],
  },
  dismissText: {
    color: colors.dark[600],
    fontSize: 12,
    fontWeight: "700",
  },
  suggestionBox: {
    gap: 8,
    borderWidth: 1,
    borderColor: colors.warning[200],
    borderRadius: radius.lg,
    backgroundColor: colors.warning[50],
    padding: 12,
  },
  title: {
    color: colors.dark[900],
    fontSize: 14,
    lineHeight: 20,
    fontWeight: "800",
  },
  feedback: {
    color: colors.dark[700],
    fontSize: 13,
    lineHeight: 18,
  },
  label: {
    color: colors.dark[700],
    fontSize: 12,
    lineHeight: 17,
    fontWeight: "700",
  },
  suggestionInput: {
    minHeight: 100,
    borderWidth: 1,
    borderColor: colors.dark[200],
    borderRadius: radius.lg,
    backgroundColor: colors.white,
    color: colors.dark[900],
    fontSize: 14,
    lineHeight: 20,
    padding: 10,
  },
  actions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  applyButton: {
    minHeight: 38,
    justifyContent: "center",
    borderRadius: radius.md,
    backgroundColor: colors.primary[600],
    paddingHorizontal: 12,
  },
  applyText: {
    color: colors.white,
    fontSize: 12,
    fontWeight: "700",
  },
  keepButton: {
    minHeight: 38,
    justifyContent: "center",
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.dark[300],
    backgroundColor: colors.white,
    paddingHorizontal: 12,
  },
  keepText: {
    color: colors.dark[700],
    fontSize: 12,
    fontWeight: "700",
  },
});
