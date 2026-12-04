import React, { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { api } from "@/services/api";
import { Card } from "@/components/Card";
import { colors, radius } from "@/theme/tokens";

type ScheduleItem = {
  taskId: number;
  title: string;
  status: string;
  estimatedHours: number;
  startsAt: string | null;
  endsAt: string | null;
  gapBeforeMinutes?: number;
  travelMinutes?: number;
  tightSchedule?: boolean;
};

const when = (iso: string) => new Date(iso).toLocaleString([], { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

/** The provider's booked jobs in start order, with free time and travel between them. */
export function ProviderSchedule({ compact = false }: { compact?: boolean }) {
  const [data, setData] = useState<{ items: ScheduleItem[]; totalHours: number } | null>(null);
  useEffect(() => {
    let active = true;
    api.tasks.getProviderSchedule().then((r) => { if (active) setData(r.data); }).catch(() => { if (active) setData(null); });
    return () => { active = false; };
  }, []);
  if (!data) return null;

  const rows = data.items.map((item) => (
    <View key={item.taskId} style={styles.item}>
      {item.tightSchedule ? (
        <Text style={styles.warn}>Only {item.gapBeforeMinutes} min after the previous job; about {item.travelMinutes} min travel needed.</Text>
      ) : null}
      <Text style={styles.title}>{item.title}{item.status === "IN_PROGRESS" ? " · in progress" : ""}</Text>
      <Text style={styles.meta}>
        {item.startsAt && item.endsAt ? `${when(item.startsAt)} → ${when(item.endsAt)}` : "No planned start"} · about {item.estimatedHours} h
      </Text>
    </View>
  ));

  if (compact) {
    return data.items.length
      ? <View style={styles.compact}><Text style={styles.meta}>Your booked jobs (avoid these times):</Text>{rows}</View>
      : <Text style={styles.ok}>No other jobs booked: any time before the deadline works.</Text>;
  }
  return (
    <Card title={`My Schedule · ${data.items.length} job(s), about ${data.totalHours} h`}>
      <Text style={styles.meta}>One job at a time: report the job in progress done before checking in at the next.</Text>
      {data.items.length ? rows : <Text style={styles.meta}>Nothing booked yet.</Text>}
    </Card>
  );
}

const styles = StyleSheet.create({
  item: { paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: colors.dark[100] },
  title: { fontSize: 14, fontWeight: "600", color: colors.dark[900] },
  meta: { fontSize: 12, color: colors.dark[600] },
  warn: { fontSize: 12, fontWeight: "600", color: colors.warning[600] },
  ok: { fontSize: 12, color: colors.success[700] },
  compact: { padding: 8, borderRadius: radius.md, backgroundColor: colors.dark[50], gap: 2 },
});
