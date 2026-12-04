import React, { useState } from "react";
import { Alert, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { api } from "@/services/api";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { colors, radius } from "@/theme/tokens";

/** Same list as the backend; the first three are on the requester's side (never penalised). */
const REASONS = [
  { code: "REQUESTER_UNREACHABLE", label: "Requester cannot be reached", noPenalty: true },
  { code: "SCOPE_CHANGED", label: "The job is different from the description", noPenalty: true },
  { code: "UNSAFE_SITE", label: "The site is unsafe", noPenalty: true },
  { code: "PERSONAL_EMERGENCY", label: "Personal emergency", noPenalty: false },
  { code: "SCHEDULE_CONFLICT", label: "Schedule conflict", noPenalty: false },
  { code: "OTHER", label: "Other reason", noPenalty: false },
];

/** Assigned provider drops a job before work starts; a reason is required. */
export function ProviderCancel({ taskId, onCancelled }: { taskId: string; onCancelled: () => void }) {
  const [open, setOpen] = useState(false);
  const [reasonCode, setReasonCode] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const chosen = REASONS.find((r) => r.code === reasonCode);
  const noteNeeded = reasonCode === "OTHER" && note.trim().length < 10;

  const submit = async () => {
    setBusy(true);
    try {
      const r = await api.tasks.providerCancel(taskId, { reasonCode, note: note.trim() || undefined });
      Alert.alert(r.data?.penalised ? "Cancelled with a warning" : "Job cancelled", r.data?.message || "The job was cancelled.");
      setOpen(false);
      onCancelled();
    } catch (e) {
      Alert.alert("Cannot cancel", (e as { response?: { data?: { message?: string } } }).response?.data?.message || "Please try again.");
    } finally { setBusy(false); }
  };

  if (!open) return <Button title="Cancel this job" variant="outline" onPress={() => setOpen(true)} />;
  return (
    <Card title="Cancel this job">
      <Text style={styles.body}>
        The requester gets their deposit back and can pick another provider. Cancelling for your own reasons less than
        24 hours before the start, or more than twice in 30 days, gives you a warning.
      </Text>
      <View style={styles.list}>
        {REASONS.map((r) => (
          <Pressable key={r.code} onPress={() => setReasonCode(r.code)} style={[styles.option, reasonCode === r.code ? styles.optionActive : null]}>
            <Text style={styles.body}>{r.label}</Text>
          </Pressable>
        ))}
      </View>
      {chosen ? (
        <Text style={{ color: chosen.noPenalty ? colors.success[700] : colors.warning[600], fontSize: 12 }}>
          {chosen.noPenalty ? "This reason never costs a warning." : "This reason may cost a warning if it is late or frequent."}
        </Text>
      ) : null}
      <TextInput
        value={note}
        onChangeText={setNote}
        maxLength={500}
        multiline
        placeholder={reasonCode === "OTHER" ? "Explain the reason (required)" : "Details for the requester (optional)"}
        style={styles.input}
      />
      <View style={styles.row}>
        <Button title="Keep the job" variant="outline" size="sm" onPress={() => setOpen(false)} />
        <Button title="Cancel job" variant="danger" size="sm" loading={busy} disabled={!reasonCode || noteNeeded} onPress={() => void submit()} />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  body: { fontSize: 14, color: colors.dark[800] },
  list: { gap: 6, marginVertical: 8 },
  option: { padding: 10, borderRadius: radius.md, borderWidth: 1, borderColor: colors.dark[200] },
  optionActive: { borderColor: colors.primary[500], backgroundColor: colors.primary[50] },
  input: { minHeight: 60, borderWidth: 1, borderColor: colors.dark[300], borderRadius: radius.md, padding: 10, marginTop: 8 },
  row: { flexDirection: "row", justifyContent: "flex-end", gap: 8, marginTop: 8 },
});
