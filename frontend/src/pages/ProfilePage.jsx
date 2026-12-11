// frontend/src/pages/ProfilePage.jsx
// Live scout profile page backed strictly by real backend API data:
// user stats, real GeoJSON map pins from visits/posts, tabbed activity lists,
// quick preset calibration using THEME_PRESETS, and link to Settings Feed Rules.

import { useState, useEffect, useCallback, useMemo } from 'react';
import { api } from '../api';
import { useAuth } from '../context/AuthContext';
import { useTheme, THEMES, THEME_PRESETS } from '../context/ThemeContext';
import { OddspotMap } from '../components/map/OddspotMap';
import { LoadingSkeleton, ErrorBanner } from '../components/ui/StatusViews';
import '../styles/ProfilePage.css';

export function ProfilePage({ username: propUsername, navigate }) {
  const { user: authUser, updateUser } = useAuth();
  const { preset, setTheme, contrastRatio } = useTheme();
  const targetUsername = propUsername || authUser?.username;
  const isSelf = Boolean(
    authUser &&
      targetUsername &&
      authUser.username?.toLowerCase() === targetUsername.toLowerCase()
  );

  const [profile, setProfile] = useState(null);
  const [posts, setPosts] = useState([]);
  const [visits, setVisits] = useState([]);
  const [communities, setCommunities] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Activity tabs: 'visits' | 'finds' | 'communities'
  const [activeActivityTab, setActiveActivityTab] = useState('visits');

  // Edit profile modal state
  const [showEditProfileModal, setShowEditProfileModal] = useState(false);
  const [editBio, setEditBio] = useState('');
  const [editAvatarUrl, setEditAvatarUrl] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const [editProfileError, setEditProfileError] = useState('');

  const loadDossier = useCallback(async () => {
    if (!targetUsername) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const [profileData, postsRes, visitsRes, commsRes] = await Promise.all([
        api.getUserProfile(targetUsername),
        api.getUserPosts(targetUsername).catch(() => ({ posts: [] })),
        api.getUserVisits(targetUsername).catch(() => ({ visits: [] })),
        api.getUserCommunities(targetUsername).catch(() => ({ communities: [] })),
      ]);
      setProfile(profileData);
      setPosts(postsRes?.posts || []);
      setVisits(visitsRes?.visits || []);
      setCommunities(commsRes?.communities || []);
    } catch (err) {
      setError(err.message || 'Scout profile not found.');
    } finally {
      setLoading(false);
    }
  }, [targetUsername]);

  useEffect(() => {
    loadDossier();
  }, [loadDossier]);

  // Build valid GeoJSON [lng, lat] posts for OddspotMap
  const mapPosts = useMemo(() => {
    const visitMapEntries = visits
      .filter((v) => v?.post?._id || v?.postId)
      .map((v) => {
        const coords =
          Array.isArray(v.location?.coordinates) && v.location.coordinates.length === 2
            ? v.location.coordinates
            : Array.isArray(v.post?.location?.coordinates) && v.post.location.coordinates.length === 2
              ? v.post.location.coordinates
              : null;
        if (!coords) return null;
        return {
          ...(v.post || {}),
          _id: v.post?._id || v.postId,
          title: v.post?.title || 'Verified Visit Spot',
          location: { type: 'Point', coordinates: coords },
          hideExact: Boolean(v.post?.hideExact || v.location?.fuzzed),
        };
      })
      .filter(Boolean);

    if (visitMapEntries.length > 0) {
      return visitMapEntries;
    }

    return posts.filter(
      (p) => Array.isArray(p?.location?.coordinates) && p.location.coordinates.length === 2
    );
  }, [visits, posts]);

  const mapCenter = useMemo(() => {
    if (mapPosts.length > 0) {
      const coords = mapPosts[0].location.coordinates;
      return [coords[1], coords[0]];
    }
    return [12.9716, 77.5946];
  }, [mapPosts]);

  const handleOpenEditProfile = () => {
    setEditBio(profile?.bio || '');
    setEditAvatarUrl(profile?.avatarUrl || '');
    setEditProfileError('');
    setShowEditProfileModal(true);
  };

  const handleSaveProfileSubmit = async (e) => {
    e.preventDefault();
    setSavingProfile(true);
    setEditProfileError('');
    try {
      const res = await api.updateMyProfile({
        bio: editBio.trim(),
        avatarUrl: editAvatarUrl.trim() || null,
      });
      const updatedFields = {
        bio: res.user?.bio ?? editBio.trim(),
        avatarUrl: res.user?.avatarUrl ?? (editAvatarUrl.trim() || null),
      };
      setProfile((prev) => ({ ...(prev || {}), ...updatedFields }));
      if (isSelf && updateUser) {
        updateUser(updatedFields);
      }
      setShowEditProfileModal(false);
    } catch (err) {
      setEditProfileError(err.message || 'Failed to update profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleExportGDPR = async () => {
    try {
      const data = await api.exportMyData();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `oddspot-${targetUsername}-data.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      alert(err.message || 'Failed to export account archive.');
    }
  };

  if (!targetUsername && !loading) {
    return (
      <div className="profile-dossier-page">
        <div className="scout-dossier-card" style={{ textAlign: 'center', padding: '48px 24px' }}>
          <h2>Sign In to View Your Scout Profile</h2>
          <p style={{ color: 'var(--text-secondary)' }}>
            Track verified check-ins, authored spots, earned badges, and joined chapters.
          </p>
          <button type="button" className="btn-edit-dossier" onClick={() => navigate('#/login')}>
            Log In
          </button>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="profile-dossier-page">
        <LoadingSkeleton count={3} type="card" />
      </div>
    );
  }

  if (error || !profile) {
    return (
      <div className="profile-dossier-page">
        <ErrorBanner message={error || 'Scout profile not found.'} retry={loadDossier} />
      </div>
    );
  }

  const totalScore = posts.reduce((sum, p) => sum + (p.meter?.score || 0), 0);
  const feedMode = isSelf && authUser?.feedConfig?.mode === 'rules' ? 'Custom Rules' : 'Default Hot Feed';

  return (
    <div className="profile-dossier-page">
      {/* Main Header Card */}
      <div className="scout-dossier-card">
        <div className="dossier-header-grid">
          <div className="scout-avatar-box">
            {profile.avatarUrl ? (
              <img src={profile.avatarUrl} alt={profile.username} style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: 'inherit' }} />
            ) : (
              <div className="scout-avatar-fallback">
                {(profile.username || '?')[0].toUpperCase()}
              </div>
            )}
          </div>

          <div className="scout-identity-col">
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
              <h1 style={{ margin: 0, fontFamily: 'var(--font-serif, Newsreader, serif)', fontSize: 'clamp(1.5rem, 2.5vw, 2.1rem)' }}>
                @{profile.username}
              </h1>
              <span className="badge-calib">
                Joined {profile.createdAt ? new Date(profile.createdAt).toLocaleDateString() : 'Active'}
              </span>
            </div>

            <p style={{ margin: '8px 0 12px', color: 'var(--text-secondary)', fontSize: '14px' }}>
              {profile.bio || 'No field bio added yet.'}
            </p>

            {Array.isArray(profile.badges) && profile.badges.length > 0 && (
              <div className="scout-badges-strip">
                {profile.badges.map((b) => (
                  <span key={b} className="badge-scout-pill">
                    🎖️ {String(b).replace(/_/g, ' ')}
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="dossier-actions-col">
            {isSelf && (
              <button
                type="button"
                className="btn-edit-dossier"
                onClick={handleOpenEditProfile}
              >
                ✏️ Edit Profile
              </button>
            )}
            <button
              type="button"
              className="btn-studio-config"
              onClick={() => navigate('#/settings')}
            >
              ⚙️ Studio &amp; Feed Settings
            </button>
          </div>
        </div>

        {/* Real Stats Ribbon */}
        <div className="dossier-stats-ribbon">
          <div className="stat-cell">
            <span className="stat-cell-label">AUTHORED SPOTS</span>
            <span className="stat-cell-value">{profile.stats?.posts ?? posts.length}</span>
            <span className="stat-cell-sub muted">Published finds</span>
          </div>
          <div className="stat-cell">
            <span className="stat-cell-label">VERIFIED VISITS</span>
            <span className="stat-cell-value">{profile.stats?.visits ?? visits.length}</span>
            <span className="stat-cell-sub muted">On-site check-ins</span>
          </div>
          <div className="stat-cell">
            <span className="stat-cell-label">CUMULATIVE ODDOMETER</span>
            <span className="stat-cell-value">{totalScore} pts</span>
            <span className="stat-cell-sub muted">Across active finds</span>
          </div>
          <div className="stat-cell">
            <span className="stat-cell-label">CHAPTERS JOINED</span>
            <span className="stat-cell-value">{communities.length}</span>
            <span className="stat-cell-sub muted">Campus &amp; local circles</span>
          </div>
        </div>
      </div>

      {/* Quick Theme Switcher backed by real THEME_PRESETS */}
      {isSelf && (
        <section className="calibration-deck-section">
          <div className="deck-header-row">
            <div>
              <h2 className="deck-title">Quick Theme Switcher ({THEME_PRESETS[preset]?.name || preset})</h2>
              <p className="deck-subtext">
                Active contrast ratio: <strong>{contrastRatio}:1</strong>. Customize colors, fonts &amp; custom feed rules in Studio Settings.
              </p>
            </div>
            <button type="button" className="btn-deck-action" onClick={() => navigate('#/settings')}>
              Open Full Theme &amp; Feed Rules Studio →
            </button>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '12px' }}>
            {THEMES.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`deck-filter-btn ${preset === item.id ? 'active' : ''}`}
                onClick={() => setTheme(item.id)}
              >
                {item.icon} {item.name}
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Activity Tabs & Map */}
      <section className="profile-activity-section">
        <div className="activity-tab-buttons-row">
          <button
            type="button"
            className={`act-tab-btn ${activeActivityTab === 'visits' ? 'active' : ''}`}
            onClick={() => setActiveActivityTab('visits')}
          >
            🗺️ Verified Visits ({visits.length})
          </button>
          <button
            type="button"
            className={`act-tab-btn ${activeActivityTab === 'finds' ? 'active' : ''}`}
            onClick={() => setActiveActivityTab('finds')}
          >
            📝 Authored Spots ({posts.length})
          </button>
          <button
            type="button"
            className={`act-tab-btn ${activeActivityTab === 'communities' ? 'active' : ''}`}
            onClick={() => setActiveActivityTab('communities')}
          >
            👥 Joined Chapters ({communities.length})
          </button>
        </div>

        {activeActivityTab === 'visits' && (
          <div className="visits-split-layout">
            <div className="visits-map-pane">
              <div className="map-pane-header">
                <span>VERIFIED VISIT &amp; SPOT MAP ({mapPosts.length})</span>
              </div>
              {mapPosts.length > 0 ? (
                <div style={{ height: '320px', width: '100%' }}>
                  <OddspotMap
                    posts={mapPosts}
                    center={mapCenter}
                    zoom={12}
                    onSelectPost={(p) => navigate(`#/post/${p._id}`)}
                    style={{ height: '320px', width: '100%' }}
                  />
                </div>
              ) : (
                <div style={{ padding: '40px 20px', textAlign: 'center', color: 'var(--text-secondary)', fontSize: '13px' }}>
                  No mapped spots or visits recorded yet.
                </div>
              )}
            </div>

            <div className="visits-stream-pane">
              <div className="stream-pane-header">
                <span>VERIFIED CHECK-INS</span>
                <span>{visits.length} total</span>
              </div>
              {visits.length === 0 ? (
                <p style={{ color: 'var(--text-secondary)', fontSize: '13px', padding: '12px 0' }}>
                  No verified visits logged yet. Explore nearby finds to log an on-site check-in!
                </p>
              ) : (
                visits.map((v) => {
                  const pId = v.post?._id || v.postId;
                  return (
                    <div
                      key={v.id || v._id}
                      className="checkin-stream-card"
                      onClick={() => pId && navigate(`#/post/${pId}`)}
                      role="button"
                      tabIndex={0}
                    >
                      <div className="checkin-stream-top">
                        <span>{v.spotStatus ? v.spotStatus.replace(/_/g, ' ').toUpperCase() : 'STILL THERE'}</span>
                        <span>{v.createdAt ? new Date(v.createdAt).toLocaleDateString() : ''}</span>
                      </div>
                      <h5 className="checkin-stream-title">{v.post?.title || 'Verified Spot Check-in'}</h5>
                      <div className="checkin-stream-bottom">
                        <span>{v.note || (v.post?.place?.city ? `📍 ${v.post.place.city}` : 'GPS Checked In')}</span>
                        <span className="badge-stream-verified">VERIFIED</span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {activeActivityTab === 'finds' && (
          <div style={{ padding: '16px 0' }}>
            {posts.length === 0 ? (
              <p style={{ color: 'var(--text-secondary)', fontSize: '13px' }}>
                No spots authored yet.
              </p>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: '12px' }}>
                {posts.map((p) => (
                  <div
                    key={p._id}
                    className="checkin-stream-card"
                    onClick={() => navigate(`#/post/${p._id}`)}
                    style={{ cursor: 'pointer' }}
                  >
                    <div className="checkin-stream-top">
                      <span>ODD: {p.meter?.score ?? 0}</span>
                      <span>{p.createdAt ? new Date(p.createdAt).toLocaleDateString() : ''}</span>
                    </div>
                    <h5 className="checkin-stream-title">{p.title}</h5>
                    <div className="checkin-stream-bottom">
                      <span>📍 {p.place?.city || 'Field Location'}</span>
                      <span className="badge-stream-verified">{(p.tier || 'city').toUpperCase()}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {activeActivityTab === 'communities' && (
          <div style={{ padding: '16px 0' }}>
            {communities.length === 0 ? (
              <p style={{ color: 'var(--text-secondary)', fontSize: '13px' }}>
                Not a member of any chapters yet. Browse Communities to join campus or city groups!
              </p>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: '12px' }}>
                {communities.map((c) => (
                  <div
                    key={c.id || c._id || c.slug}
                    className="checkin-stream-card"
                    onClick={() => navigate(`#/c/${c.slug}`)}
                    style={{ cursor: 'pointer' }}
                  >
                    <div className="checkin-stream-top">
                      <span>c/{c.slug}</span>
                      <span>{c.memberCount ?? 1} Scouts</span>
                    </div>
                    <h5 className="checkin-stream-title">{c.name}</h5>
                    <div className="checkin-stream-bottom">
                      <span>{c.place?.city || c.scope || 'Regional'}</span>
                      <span className="badge-stream-verified">{(c.role || 'member').toUpperCase()}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Feed Rules Link & Data Sovereignty (Self Only) */}
      {isSelf && (
        <section className="field-console-protocols-section">
          <div className="protocols-grid">
            <div className="protocol-box">
              <div className="protocol-box-header">
                <h4 className="protocol-box-title">Home Feed Mode: {feedMode}</h4>
                <span className="protocol-badge">BACKEND SYNCED</span>
              </div>
              <p style={{ fontSize: '13px', color: 'var(--text-secondary)', margin: '8px 0 14px' }}>
                Configure tag filters, distance radius, warning exclusions, and sorting rules directly in the persistent Feed Rule Builder.
              </p>
              <button
                type="button"
                className="btn-edit-dossier"
                onClick={() => navigate('#/settings')}
              >
                Configure Feed Rules in Settings →
              </button>
            </div>

            <div className="protocol-box">
              <div className="protocol-box-header">
                <h4 className="protocol-box-title">Privacy &amp; Data Export</h4>
                <span className="protocol-badge">GDPR ARCHIVE</span>
              </div>
              <p style={{ fontSize: '13px', color: 'var(--text-secondary)', margin: '8px 0 14px' }}>
                Download a complete JSON dump of your profile, authored spots, comments, votes, visits, reactions, and notifications.
              </p>
              <button type="button" className="btn-deck-action" onClick={handleExportGDPR}>
                📦 Export My Account Data (.JSON)
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Edit Profile Modal */}
      {showEditProfileModal && (
        <div className="modal-backdrop" onClick={() => setShowEditProfileModal(false)}>
          <div
            className="modal-card"
            style={{ maxWidth: '480px', padding: '24px' }}
            onClick={(e) => e.stopPropagation()}
          >
            <h3 style={{ fontFamily: 'var(--font-serif, Newsreader, serif)', fontSize: '20px', margin: '0 0 12px' }}>
              Edit Scout Profile
            </h3>
            {editProfileError && (
              <div className="alert-error" style={{ marginBottom: '12px' }}>
                {editProfileError}
              </div>
            )}
            <form onSubmit={handleSaveProfileSubmit} className="form-stack">
              <div style={{ marginBottom: '12px' }}>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, marginBottom: '4px' }}>
                  Avatar HTTPS URL
                </label>
                <input
                  type="url"
                  value={editAvatarUrl}
                  onChange={(e) => setEditAvatarUrl(e.target.value)}
                  placeholder="https://images.unsplash.com/photo-..."
                  style={{ width: '100%', padding: '8px', borderRadius: '4px', border: '1px solid var(--border-subtle)', background: 'var(--bg-surface)', color: 'var(--text-primary)' }}
                />
              </div>
              <div style={{ marginBottom: '16px' }}>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, marginBottom: '4px' }}>
                  Bio
                </label>
                <textarea
                  value={editBio}
                  onChange={(e) => setEditBio(e.target.value)}
                  placeholder="Describe your scouting focus..."
                  rows={4}
                  maxLength={300}
                  style={{ width: '100%', padding: '8px', borderRadius: '4px', border: '1px solid var(--border-subtle)', fontSize: '13px', background: 'var(--bg-surface)', color: 'var(--text-primary)' }}
                />
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                <button type="button" className="btn-deck-action" onClick={() => setShowEditProfileModal(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn-edit-dossier" disabled={savingProfile}>
                  {savingProfile ? 'Saving...' : 'Save Profile'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default ProfilePage;
