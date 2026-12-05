import React, { useEffect, useState } from "react";
import { Image, StyleSheet, Text, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { MarketplaceShell } from "@/components/MarketplaceShell";
import { Card } from "@/components/Card";
import { Button } from "@/components/Button";
import { api } from "@/services/api";
import { useAuthStore } from "@/store/authStore";
import { colors } from "@/theme/tokens";

interface PublicProfile {
  id: number;
  name: string;
  role: "REQUESTER" | "PROVIDER";
  profilePhotoUrl?: string | null;
  bio?: string | null;
  skills?: string | null;
  memberSince: string;
  completedTasks: number;
  specialties: string[];
  // null for requesters: only providers are rated.
  averageRating: number | null;
  reviewCount: number | null;
  certificates: { id: number; title: string; certificateType: string }[];
  reviews: { id: number; rating: number; comment: string; reviewerName: string; createdAt: string }[];
}

export default function PublicProfileScreen(): React.ReactElement {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const authenticated = useAuthStore((state) => state.isAuthenticated);
  const [retry, setRetry] = useState(0);
  // The result remembers which request it answers, so a stale one reads as "loading".
  const [result, setResult] = useState<{ key: string; profile?: PublicProfile; error?: string } | null>(null);
  const validId = Boolean(id && /^[1-9]\d*$/.test(id));
  const requestKey = `${id}:${retry}`;

  useEffect(() => {
    if (!authenticated || !validId || !id) return undefined;
    let active = true;
    api.users.getPublicProfile(id)
      .then((response) => { if (active) setResult({ key: requestKey, profile: response.data }); })
      .catch((err: any) => {
        if (!active) return;
        setResult({
          key: requestKey,
          error: err?.response?.status === 404 ? "This profile does not exist." : "Profile unavailable. Please try again.",
        });
      });
    return () => { active = false; };
  }, [id, validId, authenticated, requestKey]);

  const current = result?.key === requestKey ? result : null;
  const profile = current?.profile ?? null;
  const error = !authenticated ? "Sign in to view profiles." : !validId ? "Invalid profile." : current?.error ?? "";
  const isProvider = profile?.role === "PROVIDER";
  const skills = profile ? [profile.skills, ...profile.specialties].filter(Boolean).join(" · ") : "";

  return (
    <MarketplaceShell activeRoute="profile">
      {error ? (
        <Card>
          <Text accessibilityRole="alert" style={styles.body}>{error}</Text>
          {authenticated && validId ? (
            <Button title="Retry" variant="outline" size="sm" onPress={() => setRetry((value) => value + 1)} />
          ) : null}
        </Card>
      ) : !profile ? (
        <Text style={styles.muted}>Loading profile…</Text>
      ) : (
        <>
          <Card>
            <View style={styles.header}>
              {profile.profilePhotoUrl ? (
                <Image source={{ uri: profile.profilePhotoUrl }} accessibilityLabel={profile.name} style={styles.avatar} />
              ) : (
                <View style={[styles.avatar, styles.avatarFallback]}>
                  <Text style={styles.avatarLetter}>{profile.name.charAt(0).toUpperCase()}</Text>
                </View>
              )}
              <View style={{ flex: 1 }}>
                <Text style={styles.name}>{profile.name}</Text>
                <Text style={styles.muted}>{isProvider ? "Service provider" : "Requester"}</Text>
              </View>
            </View>
            <Text style={styles.body}>{profile.bio || "No biography provided."}</Text>
            <Text style={styles.muted}>
              Member since {new Date(profile.memberSince).toLocaleDateString()} · {profile.completedTasks}{" "}
              {isProvider ? "tasks completed" : "tasks completed as requester"}
            </Text>
            {isProvider ? (
              <Text style={styles.body}>
                {profile.reviewCount
                  ? `★ ${Number(profile.averageRating || 0).toFixed(1)} / 5 · ${profile.reviewCount} reviews`
                  : "No ratings yet."}
              </Text>
            ) : null}
          </Card>

          {isProvider ? (
            <Card>
              <Text style={styles.heading}>Skills and experience</Text>
              <Text style={styles.body}>{skills || "No skills or specialties provided."}</Text>
              <Text style={[styles.heading, { marginTop: 12 }]}>Verified certifications</Text>
              {profile.certificates.length ? (
                profile.certificates.map((cert) => (
                  <Text key={cert.id} style={styles.body}>{cert.title} · {cert.certificateType} · Verified</Text>
                ))
              ) : (
                <Text style={styles.muted}>No verified certifications.</Text>
              )}
            </Card>
          ) : null}

          {isProvider ? (
            <Card>
              <Text style={styles.heading}>Latest reviews</Text>
              {profile.reviews.length ? (
                profile.reviews.map((review) => (
                  <View key={review.id} style={styles.review}>
                    <Text style={styles.reviewMeta}>
                      {review.reviewerName} · {review.rating}/5 · {new Date(review.createdAt).toLocaleDateString()}
                    </Text>
                    {review.comment ? <Text style={styles.body}>{review.comment}</Text> : null}
                  </View>
                ))
              ) : (
                <Text style={styles.muted}>No written reviews yet.</Text>
              )}
            </Card>
          ) : null}
        </>
      )}
    </MarketplaceShell>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 8 },
  avatar: { width: 64, height: 64, borderRadius: 32 },
  avatarFallback: { backgroundColor: colors.primary[100], alignItems: "center", justifyContent: "center" },
  avatarLetter: { fontSize: 24, fontWeight: "700", color: colors.primary[700] },
  name: { fontSize: 22, fontWeight: "700", color: colors.dark[900] },
  heading: { fontSize: 16, fontWeight: "700", color: colors.dark[900], marginBottom: 4 },
  body: { fontSize: 14, lineHeight: 20, color: colors.dark[700], marginTop: 4 },
  muted: { fontSize: 13, lineHeight: 18, color: colors.dark[500], marginTop: 4 },
  review: { marginTop: 12, paddingTop: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.dark[200] },
  reviewMeta: { fontSize: 13, fontWeight: "600", color: colors.dark[800] },
});
