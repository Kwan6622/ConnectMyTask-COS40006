import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { StarIcon } from '@heroicons/react/24/solid';
import { api } from '../services/api';
import { Card } from '../components/common/Card';
import { Button } from '../components/common/Button';
import { asApiError } from '../utils/apiError';

export interface PublicProfile {
  id: number;
  name: string;
  role: 'REQUESTER' | 'PROVIDER';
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

const roleLabel = (role: string) => (role === 'PROVIDER' ? 'Service provider' : 'Requester');

export function PublicProfilePage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [retry, setRetry] = useState(0);
  // The result remembers which request it answers, so a stale one reads as "loading".
  const [result, setResult] = useState<{ key: string; profile?: PublicProfile; error?: string } | null>(null);
  const validId = Boolean(id && /^[1-9]\d*$/.test(id));
  const requestKey = `${id}:${retry}`;

  useEffect(() => {
    if (!validId || !id) return undefined;
    let active = true;
    api.users.getPublicProfile(id)
      .then((response) => { if (active) setResult({ key: requestKey, profile: response.data }); })
      .catch((err: unknown) => {
        if (!active) return;
        const status = asApiError(err).response?.status;
        setResult({
          key: requestKey,
          error: status === 404 ? 'This profile does not exist.' : 'Profile unavailable. Please try again.',
        });
      });
    return () => { active = false; };
  }, [id, validId, requestKey]);

  const current = result?.key === requestKey ? result : null;
  const profile = current?.profile ?? null;
  const error = !validId ? 'Invalid profile.' : current?.error ?? '';

  const isProvider = profile?.role === 'PROVIDER';
  const skills = profile ? [profile.skills, ...profile.specialties].filter(Boolean).join(' · ') : '';

  return (
    <div className="max-w-3xl mx-auto px-4 py-8 space-y-5">
      <button type="button" onClick={() => navigate(-1)} className="text-sm text-primary-600 hover:underline">
        ← Back
      </button>
      {error ? (
        <Card>
          <p role="alert" className="text-dark-800">{error}</p>
          <Button className="mt-3" variant="outline" onClick={() => setRetry((value) => value + 1)}>Retry</Button>
        </Card>
      ) : !profile ? (
        <p role="status" className="text-dark-600">Loading profile…</p>
      ) : (
        <>
          <Card>
            <div className="flex items-center gap-4">
              {profile.profilePhotoUrl ? (
                <img className="w-16 h-16 rounded-full object-cover" src={profile.profilePhotoUrl} alt={profile.name} />
              ) : (
                <div className="w-16 h-16 rounded-full bg-primary-100 text-primary-700 flex items-center justify-center text-2xl font-bold">
                  {profile.name.charAt(0).toUpperCase()}
                </div>
              )}
              <div>
                <h1 className="text-2xl font-bold text-dark-900">{profile.name}</h1>
                <p className="text-dark-600">{roleLabel(profile.role)}</p>
              </div>
            </div>
            <p className="mt-4 text-dark-700">{profile.bio || 'No biography provided.'}</p>
            <p className="mt-3 text-sm text-dark-600">
              Member since {new Date(profile.memberSince).toLocaleDateString()} · {profile.completedTasks}{' '}
              {isProvider ? 'tasks completed' : 'tasks completed as requester'}
            </p>
            {isProvider && (
              <p className="mt-1 flex items-center gap-1 text-sm text-dark-700">
                <StarIcon className="w-4 h-4 fill-yellow-400 text-yellow-400" />
                {profile.reviewCount
                  ? `${Number(profile.averageRating || 0).toFixed(1)} / 5 · ${profile.reviewCount} reviews`
                  : 'No ratings yet.'}
              </p>
            )}
          </Card>

          {isProvider && (
            <Card>
              <h2 className="text-lg font-semibold text-dark-900">Skills and experience</h2>
              <p className="text-dark-700">{skills || 'No skills or specialties provided.'}</p>
              <h2 className="text-lg font-semibold text-dark-900 mt-4">Verified certifications</h2>
              {profile.certificates.length ? (
                profile.certificates.map((cert) => (
                  <p key={cert.id} className="text-dark-700">{cert.title} · {cert.certificateType} · Verified</p>
                ))
              ) : (
                <p className="text-dark-600">No verified certifications.</p>
              )}
            </Card>
          )}

          {isProvider && (
            <Card>
              <h2 className="text-lg font-semibold text-dark-900">Latest reviews</h2>
              {profile.reviews.length ? (
                profile.reviews.map((review) => (
                  <div key={review.id} className="border-t border-dark-100 py-3 mt-3">
                    <p className="text-sm font-medium text-dark-800">
                      {review.reviewerName} · {review.rating}/5 · {new Date(review.createdAt).toLocaleDateString()}
                    </p>
                    {review.comment && <p className="text-dark-700">{review.comment}</p>}
                  </div>
                ))
              ) : (
                <p className="text-dark-600">No written reviews yet.</p>
              )}
            </Card>
          )}
        </>
      )}
    </div>
  );
}
