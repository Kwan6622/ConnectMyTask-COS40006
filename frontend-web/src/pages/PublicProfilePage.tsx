import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api } from '../services/api';
import { Card } from '../components/common/Card';
import { Button } from '../components/common/Button';

export interface PublicProfile {
  id: number; name: string; role: string; profilePhotoUrl?: string; bio?: string; skills?: string;
  memberSince: string; completedTasks: number; specialties: string[]; averageRating: number; reviewCount: number;
  certificates: { id: number; title: string; certificateType: string; verificationStatus: string }[];
  reviews: { id: number; rating: number; comment: string; reviewerName: string; createdAt: string }[];
}

export function PublicProfilePage() {
  const { id } = useParams();
  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    setProfile(null); setError('');
    if (!id || !/^[1-9]\d*$/.test(id)) { setError('Invalid profile.'); return; }
    api.users.getPublicProfile(id).then(response => { if (active) setProfile(response.data); })
      .catch(() => { if (active) setError('Profile unavailable. Please try again.'); });
    return () => { active = false; };
  }, [id, retry]);
  return <div className="max-w-3xl mx-auto p-6 space-y-5">
    {error ? <Card><p role="alert">{error}</p><Button onClick={() => setRetry(value => value + 1)}>Retry</Button></Card>
      : !profile ? <p role="status">Loading profile…</p> : <>
        <Card><div className="flex items-center gap-4">
          {profile.profilePhotoUrl && <img className="w-16 h-16 rounded-full object-cover" src={profile.profilePhotoUrl} alt={profile.name} />}
          <div><h1 className="text-2xl font-bold">{profile.name}</h1><p>{profile.role}</p></div>
        </div><p className="mt-4">{profile.bio || 'No biography provided.'}</p>
          <p className="mt-3">Member since {new Date(profile.memberSince).toLocaleDateString()} · {profile.completedTasks} completed tasks</p>
          <p>{profile.reviewCount ? `${profile.averageRating.toFixed(1)} / 5 · ${profile.reviewCount} reviews` : 'No ratings yet.'}</p>
        </Card>
        <Card><h2 className="text-lg font-semibold">Skills and experience</h2>
          <p>{[profile.skills, ...profile.specialties].filter(Boolean).join(' · ') || 'No skills or specialties provided.'}</p>
          <h2 className="text-lg font-semibold mt-4">Verified certifications</h2>
          {profile.certificates.length ? profile.certificates.map(cert => <p key={cert.id}>{cert.title} · {cert.certificateType} · Verified</p>) : <p>No verified certifications.</p>}
        </Card>
        <Card><h2 className="text-lg font-semibold">Latest reviews</h2>
          {profile.reviews.length ? profile.reviews.map(review => <div key={review.id} className="border-t py-3 mt-3">
            <p>{review.reviewerName} · {review.rating}/5 · {new Date(review.createdAt).toLocaleDateString()}</p><p>{review.comment}</p>
          </div>) : <p>No written reviews yet.</p>}
        </Card>
      </>}
  </div>;
}
