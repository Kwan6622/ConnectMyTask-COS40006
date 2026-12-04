import React, { useCallback, useEffect, useRef, useState } from "react";
import { Alert, AppState, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import type { ScrollViewInstance } from "react-native";
import { api } from "@/services/api";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { colors, radius } from "@/theme/tokens";

type ChatMessage = { id: number; body: string; createdAt: string; readAt?: string | null; mine: boolean };
type Contact = {
  me?: { sharedPhone: boolean; hasPhone: boolean } | null;
  other?: { name?: string; phone?: string | null } | null;
};
const POLL_MS = 5000;
const errorText = (e: unknown, fallback: string) =>
  (e as { response?: { data?: { message?: string } } }).response?.data?.message || fallback;

/**
 * In-app chat between requester and assigned provider. Phone numbers typed in a message
 * are masked; each side's phone is shown only after its owner taps "Share my phone".
 */
export function TaskChat({ taskId }: { taskId: string }) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [canSend, setCanSend] = useState(false);
  const [closedReason, setClosedReason] = useState<string | null>(null);
  const [contact, setContact] = useState<Contact | null>(null);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const scrollRef = useRef<ScrollViewInstance>(null);

  const load = useCallback(async () => {
    try {
      const [m, c] = await Promise.all([api.tasks.getMessages(taskId), api.tasks.getContact(taskId)]);
      setMessages(m.data?.messages || []);
      setCanSend(Boolean(m.data?.canSend));
      setClosedReason(m.data?.closedReason || null);
      setContact(c.data);
      setError("");
    } catch (e) {
      setError(errorText(e, "Chat is unavailable right now."));
    }
  }, [taskId]);

  useEffect(() => {
    void load();
    const timer = setInterval(() => { if (AppState.currentState === "active") void load(); }, POLL_MS);
    return () => clearInterval(timer);
  }, [load]);

  const send = async () => {
    const text = draft.trim();
    if (!text) return;
    setSending(true);
    try {
      const r = await api.tasks.sendMessage(taskId, text);
      if (r.data?.masked) Alert.alert("Phone hidden", 'Phone numbers are hidden in chat. Use "Share my phone" instead.');
      setDraft("");
      await load();
    } catch (e) {
      Alert.alert("Message not sent", errorText(e, "Please try again."));
    } finally { setSending(false); }
  };

  const toggleShare = async () => {
    try {
      const r = await api.tasks.setPhoneShared(taskId, !contact?.me?.sharedPhone);
      setContact(r.data);
    } catch (e) {
      Alert.alert("Phone sharing", errorText(e, "Could not change phone sharing."));
    }
  };

  const otherName = contact?.other?.name || "the other party";
  return (
    <Card title="Messages">
      <Text style={styles.hint}>Talk here without sharing your phone number.</Text>
      <View style={styles.contactBox}>
        <Text style={styles.body}>
          {contact?.other?.phone ? `Phone of ${otherName}: ${contact.other.phone}` : `${otherName}'s phone is private until they share it.`}
        </Text>
        {contact?.me ? (
          <Button
            size="sm"
            variant="outline"
            title={contact.me.sharedPhone ? "Hide my phone" : contact.me.hasPhone ? "Share my phone" : "Add a phone in your profile first"}
            disabled={!contact.me.hasPhone && !contact.me.sharedPhone}
            onPress={() => void toggleShare()}
          />
        ) : null}
      </View>
      <ScrollView ref={scrollRef} style={styles.list} nestedScrollEnabled onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: false })}>
        {error ? <Text style={styles.error}>{error}</Text> : null}
        {!error && messages.length === 0 ? <Text style={styles.hint}>No messages yet.</Text> : null}
        {messages.map((m) => (
          <View key={m.id} style={[styles.bubble, m.mine ? styles.mine : styles.theirs]}>
            <Text style={m.mine ? styles.mineText : styles.body}>{m.body}</Text>
            <Text style={[styles.time, m.mine ? styles.mineTime : null]}>
              {new Date(m.createdAt).toLocaleString()}{m.mine && m.readAt ? " · Seen" : ""}
            </Text>
          </View>
        ))}
      </ScrollView>
      {canSend ? (
        <View style={styles.composer}>
          <TextInput
            value={draft}
            onChangeText={setDraft}
            maxLength={1000}
            multiline
            placeholder="Write a message"
            style={styles.input}
          />
          <Button title="Send" size="sm" loading={sending} disabled={!draft.trim()} onPress={() => void send()} />
        </View>
      ) : closedReason ? <Text style={styles.hint}>{closedReason}</Text> : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  hint: { fontSize: 12, color: colors.dark[500] },
  body: { fontSize: 14, color: colors.dark[800] },
  error: { fontSize: 13, color: colors.danger[700] },
  contactBox: { gap: 8, padding: 10, borderRadius: radius.md, borderWidth: 1, borderColor: colors.dark[200], backgroundColor: colors.dark[50] },
  list: { maxHeight: 280, marginTop: 8 },
  bubble: { maxWidth: "80%", paddingHorizontal: 12, paddingVertical: 8, borderRadius: 16, marginVertical: 3 },
  mine: { alignSelf: "flex-end", backgroundColor: colors.primary[600] },
  theirs: { alignSelf: "flex-start", backgroundColor: colors.dark[100] },
  mineText: { fontSize: 14, color: "#fff" },
  time: { fontSize: 10, color: colors.dark[500], marginTop: 2 },
  mineTime: { color: "rgba(255,255,255,0.75)" },
  composer: { flexDirection: "row", alignItems: "flex-end", gap: 8, marginTop: 8 },
  input: { flex: 1, minHeight: 40, maxHeight: 100, borderWidth: 1, borderColor: colors.dark[300], borderRadius: radius.md, paddingHorizontal: 10, paddingVertical: 8 },
});
