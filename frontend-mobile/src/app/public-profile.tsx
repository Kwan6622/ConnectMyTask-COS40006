import React, { useEffect, useState } from "react";
import { Image, Text, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { MarketplaceShell } from "@/components/MarketplaceShell";
import { Card } from "@/components/Card";
import { Button } from "@/components/Button";
import { api } from "@/services/api";
import { useAuthStore } from "@/store/authStore";

interface PublicProfile {
  id: number; name: string; role: string; profilePhotoUrl?: string; bio?: string; skills?: string;
  memberSince: string; completedTasks: number; specialties: string[]; averageRating: number; reviewCount: number;
  certificates: { id: number; title: string; certificateType: string }[];
  reviews: { id: number; rating: number; comment: string; reviewerName: string; createdAt: string }[];
}

export default function PublicProfileScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const authenticated = useAuthStore(state => state.isAuthenticated);
  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    setProfile(null); setError("");
    if (!authenticated) { setError("Sign in to view profiles."); return; }
    if (!id || !/^[1-9]\d*$/.test(id)) { setError("Invalid profile."); return; }
    api.users.getPublicProfile(id).then(response => { if (active) setProfile(response.data); })
      .catch(() => { if (active) setError("Profile unavailable. Please try again."); });
    return () => { active = false; };
  }, [id, authenticated, retry]);
  return <MarketplaceShell activeRoute="profile">
    {error ? <Card><Text accessibilityRole="alert">{error}</Text><Button title="Retry" onPress={() => setRetry(value => value + 1)} /></Card>
      : !profile ? <Text>Loading profile…</Text> : <>
        <Card>
          {profile.profilePhotoUrl && <Image source={{ uri: profile.profilePhotoUrl }} accessibilityLabel={profile.name} style={{ width: 64, height: 64, borderRadius: 32 }} />}
          <Text style={{ fontSize: 24, fontWeight: "700" }}>{profile.name}</Text><Text>{profile.role}</Text>
          <Text>{profile.bio || "No biography provided."}</Text>
          <Text>Member since {new Date(profile.memberSince).toLocaleDateString()} · {profile.completedTasks} completed tasks</Text>
          <Text>{profile.reviewCount ? `${profile.averageRating.toFixed(1)} / 5 · ${profile.reviewCount} reviews` : "No ratings yet."}</Text>
        </Card>
        <Card><Text style={{ fontWeight: "700" }}>Skills and experience</Text>
          <Text>{[profile.skills, ...profile.specialties].filter(Boolean).join(" · ") || "No skills or specialties provided."}</Text>
          <Text style={{ fontWeight: "700", marginTop: 12 }}>Verified certifications</Text>
          {profile.certificates.length ? profile.certificates.map(cert => <Text key={cert.id}>{cert.title} · {cert.certificateType} · Verified</Text>) : <Text>No verified certifications.</Text>}
        </Card>
        <Card><Text style={{ fontWeight: "700" }}>Latest reviews</Text>
          {profile.reviews.length ? profile.reviews.map(review => <View key={review.id} style={{ marginTop: 12 }}>
            <Text>{review.reviewerName} · {review.rating}/5 · {new Date(review.createdAt).toLocaleDateString()}</Text><Text>{review.comment}</Text>
          </View>) : <Text>No written reviews yet.</Text>}
        </Card>
      </>}
  </MarketplaceShell>;
}
