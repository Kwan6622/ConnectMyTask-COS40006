import React, { useState } from "react";
import { Alert, Pressable, StyleSheet, Switch, Text, TextInput, View } from "react-native";
import { api } from "@/services/api";
import type { DisputeReviewPayload } from "@/services/api";
import { Button } from "@/components/Button";
import { formatCurrency } from "@/utils/taskUtils";
import { colors, radius } from "@/theme/tokens";

// Same defaults as src/modules/tasks/disputeSettlement.js.
const SEVERITIES = [
  { value: "MINOR", label: "Minor", percent: 25, hint: "Small defect; mostly done as agreed", warn: false },
  { value: "MODERATE", label: "Moderate", percent: 50, hint: "Clear problem; about half the value lost", warn: true },
  { value: "SERIOUS", label: "Serious", percent: 75, hint: "Most of the job not done or badly done", warn: true },
  { value: "CRITICAL", label: "Critical", percent: 100, hint: "Nothing usable, or finished work left unpaid", warn: true },
] as const;
type Severity = (typeof SEVERITIES)[number]["value"];
type Party = { name?: string; warningCount?: number } | null | undefined;

export type AdminDispute = {
  id: number;
  taskId: number;
  openedById: number;
  task?: {
    escrowAmount?: number | null;
    escrowStatus?: string;
    createdById?: number;
    createdBy?: Party;
    assignedProvider?: Party;
  } | null;
};

/** Admin decision on a dispute: valid or false, severity -> compensation %, warning for the party at fault. */
export function DisputeSettlement({ dispute, onDone }: { dispute: AdminDispute; onDone: () => void }) {
  const task = dispute.task || {};
  const openerIsRequester = dispute.openedById === task.createdById;
  const opener = openerIsRequester ? "requester" : "provider";
  const other = openerIsRequester ? "provider" : "requester";
  const [finding, setFinding] = useState<"VALID" | "INVALID">("VALID");
  const [severity, setSeverity] = useState<Severity>("MODERATE");
  const [percent, setPercent] = useState("50");
  const [warn, setWarn] = useState(true);
  const [resolution, setResolution] = useState("");
  const [busy, setBusy] = useState(false);

  const pct = Math.max(0, Math.min(100, Math.round(Number(percent) || 0)));
  const providerPercent = openerIsRequester ? 100 - pct : pct;
  const price = Number(task.escrowAmount || 0);
  const funded = ["HELD", "FROZEN"].includes(String(task.escrowStatus));
  const warnTarget = finding === "VALID" ? other : opener;
  const warnUser: Party = (warnTarget === "provider" ? task.assignedProvider : task.createdBy);

  const pickSeverity = (value: Severity) => {
    const s = SEVERITIES.find((x) => x.value === value)!;
    setSeverity(value);
    setPercent(String(s.percent));
    setWarn(s.warn);
  };
  const pickFinding = (value: "VALID" | "INVALID") => {
    setFinding(value);
    setWarn(value === "INVALID" ? true : SEVERITIES.find((x) => x.value === severity)!.warn);
  };

  const send = async () => {
    const body: DisputeReviewPayload = {
      action: "SETTLE",
      finding,
      resolution: resolution.trim(),
      warnAtFault: warn,
      ...(finding === "VALID" ? { severity, compensationPercent: pct } : {}),
    };
    setBusy(true);
    try {
      await api.admin.reviewDispute(dispute.taskId, dispute.id, body);
      Alert.alert("Dispute settled");
      onDone();
    } catch (e) {
      Alert.alert("Cannot settle", (e as { response?: { data?: { message?: string } } }).response?.data?.message || "Please try again.");
    } finally { setBusy(false); }
  };

  const confirm = () => {
    if (resolution.trim().length < 5) { Alert.alert("Explain the decision", "Write at least 5 characters."); return; }
    const summary = finding === "INVALID"
      ? `Complaint is false; the task resumes.${warn ? ` The ${opener} gets a warning.` : ""}`
      : `Provider gets ${providerPercent}%, requester is refunded ${100 - providerPercent}%.${warn ? ` The ${other} gets a warning.` : ""}`;
    Alert.alert("Settle dispute?", `${summary}\nThis cannot be undone.`, [
      { text: "Back", style: "cancel" },
      { text: "Settle", style: "destructive", onPress: () => void send() },
    ]);
  };

  return (
    <View style={styles.box}>
      <Text style={styles.title}>Settle · complaint by the {opener}</Text>
      <View style={styles.row}>
        <Button size="sm" title="Valid" variant={finding === "VALID" ? "primary" : "outline"} onPress={() => pickFinding("VALID")} />
        <Button size="sm" title="False complaint" variant={finding === "INVALID" ? "danger" : "outline"} onPress={() => pickFinding("INVALID")} />
      </View>
      {finding === "VALID" ? (
        <>
          {SEVERITIES.map((s) => (
            <Pressable key={s.value} onPress={() => pickSeverity(s.value)} style={[styles.option, severity === s.value ? styles.optionActive : null]}>
              <Text style={styles.optionTitle}>{s.label} · {s.percent}%</Text>
              <Text style={styles.meta}>{s.hint}</Text>
            </Pressable>
          ))}
          <Text style={styles.meta}>Compensation for the {opener} (% of price)</Text>
          <TextInput value={percent} onChangeText={setPercent} keyboardType="number-pad" maxLength={3} style={[styles.input, styles.percent]} />
          <Text style={styles.meta}>
            {funded && price > 0
              ? `Provider ${providerPercent}% (${formatCurrency(price * providerPercent / 100)} before fee) · Requester refund ${100 - providerPercent}% (${formatCurrency(price * (100 - providerPercent) / 100)})`
              : "No deposit held: the task is cancelled, no money moves."}
          </Text>
        </>
      ) : <Text style={styles.meta}>No compensation; the task resumes and the deposit stays held.</Text>}
      <View style={styles.switchRow}>
        <Switch value={warn} onValueChange={setWarn} />
        <Text style={[styles.meta, styles.flex]}>Warn the {warnTarget} ({warnUser?.name || "-"}, {warnUser?.warningCount ?? 0}/3)</Text>
      </View>
      <TextInput value={resolution} onChangeText={setResolution} multiline maxLength={2000} placeholder="Decision and evidence (sent to both sides)" style={styles.input} />
      <Button title="Settle dispute" size="sm" loading={busy} onPress={confirm} />
    </View>
  );
}

const styles = StyleSheet.create({
  box: { marginTop: 8, padding: 10, gap: 8, borderRadius: radius.md, borderWidth: 1, borderColor: colors.primary[100], backgroundColor: colors.primary[50] },
  title: { fontSize: 14, fontWeight: "700", color: colors.dark[900] },
  row: { flexDirection: "row", gap: 8 },
  option: { padding: 8, borderRadius: radius.md, borderWidth: 1, borderColor: colors.dark[200], backgroundColor: "#fff" },
  optionActive: { borderColor: colors.primary[500] },
  optionTitle: { fontSize: 13, fontWeight: "600", color: colors.dark[900] },
  meta: { fontSize: 12, color: colors.dark[600] },
  input: { minHeight: 40, borderWidth: 1, borderColor: colors.dark[300], borderRadius: radius.md, paddingHorizontal: 10, paddingVertical: 6, backgroundColor: "#fff" },
  percent: { width: 80 },
  switchRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  flex: { flex: 1 },
});
