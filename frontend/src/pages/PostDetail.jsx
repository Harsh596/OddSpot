// frontend/src/pages/PostDetail.jsx
// Full spot dossier connected to live backend APIs and modular components:
// SafeVisitBanner, ImageGallery, RichText, OddometerGauge, ReactionBar,
// VisitActionPanel, ThenAndNowGallery, OddspotMap, CommentThread, ReportModal,
// plus author 24h edit, edit history, field updates timeline, and delete controls.

import { useState, useEffect, useCallback, useMemo } from 'react';
import { api } from '../api';
import { useAuth } from '../context/AuthContext';
import { SafeVisitBanner } from '../components/safety/SafeVisitBanner';
import { ImageGallery } from '../components/posts/ImageGallery';
import { RichText } from '../components/markdown/RichText';
import { MarkdownEditor } from '../components/markdown/MarkdownEditor';
import OddometerGauge from '../components/meter/OddometerGauge';
import { ReactionBar } from '../components/posts/ReactionBar';
import { VisitActionPanel } from '../components/visits/VisitActionPanel';
import { ThenAndNowGallery } from '../components/visits/ThenAndNowGallery';
import { OddspotMap } from '../components/map/OddspotMap';
import { CommentThread } from '../components/posts/CommentThread';
import { ReportModal } from '../components/safety/ReportModal';
import { LoadingSkeleton, ErrorBanner } from '../components/ui/StatusViews';
import '../styles/PostDetail.css';

const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;

export function PostDetail({ postId, navigate }) {
  const { user } = useAuth();

  const [post, setPost] = useState(null);
  const [comments, setComments] = useState([]);
  const [visits, setVisits] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Revealed session coordinates when user unlocks within 300m
  const [revealedCoords, setRevealedCoords] = useState(null);

  // Voting state
  const [myVote, setMyVote] = useState(0);
  const [voting, setVoting] = useState(false);

  // Local bookmarks
  const [savedSpots, setSavedSpots] = useState(() => {
    try {
      const raw = localStorage.getItem('oddspot_saved_spots');
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });
  const isSaved = savedSpots.includes(postId);

  // Author Field Updates state
  const [newUpdateText, setNewUpdateText] = useState('');
  const [submittingUpdate, setSubmittingUpdate] = useState(false);
  const [updateError, setUpdateError] = useState('');

  // Author Edit Modal (24h window)
  const [showEditModal, setShowEditModal] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editBody, setEditBody] = useState('');
  const [editTags, setEditTags] = useState('');
  const [editWarnings, setEditWarnings] = useState([]);
  const [submittingEdit, setSubmittingEdit] = useState(false);
  const [editError, setEditError] = useState('');

  // Modals
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [showReportModal, setShowReportModal] = useState(false);
  const [deletingPost, setDeletingPost] = useState(false);

  const loadAll = useCallback(async () => {
    if (!postId) return;
    setLoading(true);
    setError('');
    setRevealedCoords(null);
    try {
      const [postData, commentsRes, visitsRes] = await Promise.all([
        api.getPost(postId),
        api.getComments(postId).catch(() => ({ comments: [] })),
        api.getSpotVisits(postId).catch(() => ({ visits: [] })),
      ]);
      setPost(postData);
      setMyVote(postData?.myVote || 0);
      setComments(commentsRes?.comments || []);
      setVisits(visitsRes?.visits || []);
    } catch (err) {
      setError(err.message || 'Failed to load spot details.');
    } finally {
      setLoading(false);
    }
  }, [postId]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleToggleSave = () => {
    setSavedSpots((prev) => {
      const next = prev.includes(postId)
        ? prev.filter((id) => id !== postId)
        : [...prev, postId];
      try {
        localStorage.setItem('oddspot_saved_spots', JSON.stringify(next));
      } catch {
        // ignore storage quota errors
      }
      return next;
    });
  };

  const authorId = post?.authorId?._id || post?.authorId;
  const authorUsername = post?.authorId?.username || 'anonymous';
  const currentUserId = user?.id || user?._id;
  const isAuthor = Boolean(currentUserId && authorId && String(currentUserId) === String(authorId));
  const isStaff = Boolean(user && (user.role === 'moderator' || user.role === 'admin'));
  const within24h = Boolean(
    post?.createdAt && Date.now() - new Date(post.createdAt).getTime() <= TWENTY_FOUR_HOURS_MS
  );

  // Build unique @mention suggestions from author + comment participants
  const mentionUsernames = useMemo(() => {
    const names = new Set();
    if (authorUsername && authorUsername !== 'anonymous') names.add(authorUsername);
    comments.forEach((c) => {
      const uname = c.authorId?.username;
      if (uname) names.add(uname);
    });
    return Array.from(names);
  }, [authorUsername, comments]);

  const effectiveCoords = useMemo(() => {
    if (Array.isArray(revealedCoords) && revealedCoords.length === 2) {
      return revealedCoords;
    }
    if (Array.isArray(post?.location?.coordinates) && post.location.coordinates.length === 2) {
      return post.location.coordinates;
    }
    return [77.5946, 12.9716];
  }, [revealedCoords, post]);

  const mapPostObj = useMemo(() => {
    if (!post) return null;
    return {
      ...post,
      hideExact: revealedCoords ? false : Boolean(post.hideExact),
      fuzzed: revealedCoords ? false : Boolean(post.hideExact),
      location: {
        ...(post.location || { type: 'Point' }),
        coordinates: effectiveCoords,
      },
    };
  }, [post, revealedCoords, effectiveCoords]);

  const handleVote = async (value) => {
    if (!user) {
      navigate('#/login');
      return;
    }
    if (!post || voting) return;
    setVoting(true);
    try {
      const res = await api.votePost(post._id, value);
      setMyVote(res?.vote ?? value);
      setPost((prev) =>
        prev
          ? {
              ...prev,
              meter: res.meter || prev.meter,
              tier: res.tier || prev.tier,
            }
          : prev
      );
    } catch (err) {
      alert(err.message || 'Failed to record vote.');
    } finally {
      setVoting(false);
    }
  };

  const handleReactionChange = (res) => {
    setPost((prev) =>
      prev
        ? {
            ...prev,
            meter: res?.meter || prev.meter,
            tier: res?.tier || prev.tier,
            myReaction: res?.type ?? null,
          }
        : prev
    );
  };

  const handleVisitRecorded = (newVisit, newScore) => {
    if (newVisit) {
      setVisits((prev) => [newVisit, ...prev]);
    }
    setPost((prev) =>
      prev
        ? {
            ...prev,
            spotStatus: newVisit?.spotStatus || prev.spotStatus,
            meter: {
              ...(prev.meter || {}),
              visits: (prev.meter?.visits || 0) + 1,
              score: newScore !== undefined ? newScore : prev.meter?.score,
            },
          }
        : prev
    );
  };

  const handleAddComment = async (body, parentId = null) => {
    if (!user) {
      navigate('#/login');
      return;
    }
    const res = await api.addComment(postId, { body, parentId });
    if (res?.comment) {
      setComments((prev) => [...prev, res.comment]);
    } else {
      const fresh = await api.getComments(postId);
      setComments(fresh?.comments || []);
    }
    if (res?.meterScore !== undefined) {
      setPost((prev) =>
        prev
          ? {
              ...prev,
              meter: {
                ...(prev.meter || {}),
                comments: (prev.meter?.comments || 0) + 1,
                score: res.meterScore,
              },
            }
          : prev
      );
    }
  };

  const handleEditComment = async (commentId, body) => {
    const res = await api.updateComment(commentId, { body });
    if (res?.comment) {
      setComments((prev) =>
        prev.map((c) => (String(c._id) === String(commentId) ? res.comment : c))
      );
    }
  };

  const handleDeleteComment = async (commentId) => {
    await api.deleteComment(commentId);
    setComments((prev) =>
      prev.filter((c) => String(c._id) !== String(commentId))
    );
  };

  const handleSolveComment = async (commentId) => {
    try {
      const res = await api.solvePost(postId, commentId);
      setPost((prev) =>
        prev
          ? {
              ...prev,
              solved: true,
              bestCommentId: res?.bestCommentId || commentId,
            }
          : prev
      );
    } catch (err) {
      alert(err.message || 'Failed to mark solved.');
    }
  };

  const handleOpenEdit = () => {
    if (!post) return;
    setEditTitle(post.title || '');
    setEditBody(post.body || '');
    setEditTags(Array.isArray(post.tags) ? post.tags.join(', ') : '');
    setEditWarnings(Array.isArray(post.warnings) ? post.warnings : []);
    setEditError('');
    setShowEditModal(true);
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    setSubmittingEdit(true);
    setEditError('');
    try {
      const cleanTags = editTags
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);
      const updated = await api.updatePost(postId, {
        title: editTitle.trim(),
        body: editBody.trim(),
        tags: cleanTags,
        warnings: editWarnings,
      });
      setPost((prev) => ({ ...(prev || {}), ...updated }));
      setShowEditModal(false);
    } catch (err) {
      setEditError(err.message || 'Failed to update post.');
    } finally {
      setSubmittingEdit(false);
    }
  };

  const handleAddUpdate = async (e) => {
    e.preventDefault();
    const clean = newUpdateText.trim();
    if (!clean) return;
    setSubmittingUpdate(true);
    setUpdateError('');
    try {
      const res = await api.addPostUpdate(postId, clean);
      setPost((prev) =>
        prev
          ? {
              ...prev,
              updates: res?.updates || [
                ...(prev.updates || []),
                { body: clean, createdAt: new Date().toISOString() },
              ],
            }
          : prev
      );
      setNewUpdateText('');
    } catch (err) {
      setUpdateError(err.message || 'Failed to append field update.');
    } finally {
      setSubmittingUpdate(false);
    }
  };

  const handleDeletePost = async () => {
    if (!window.confirm('Delete this spot? This action removes it from public feeds.')) {
      return;
    }
    setDeletingPost(true);
    try {
      await api.deletePost(postId);
      navigate('#/home');
    } catch (err) {
      alert(err.message || 'Failed to delete post.');
    } finally {
      setDeletingPost(false);
    }
  };

  if (loading) {
    return (
      <div className="post-detail-page">
        <LoadingSkeleton count={3} type="card" />
      </div>
    );
  }

  if (error || !post) {
    return (
      <div className="post-detail-page">
        <button
          type="button"
          className="link-back-radar"
          onClick={() => navigate('#/explore')}
          style={{ background: 'none', border: 'none', marginBottom: '16px' }}
        >
          ← Back to Explore Radar
        </button>
        <ErrorBanner message={error || 'Spot not found.'} retry={loadAll} />
      </div>
    );
  }

  return (
    <div className="post-detail-page">
      {/* Breadcrumb & Quick Actions */}
      <div className="detail-breadcrumb-bar">
        <button
          type="button"
          className="link-back-radar"
          onClick={() => navigate('#/explore')}
          style={{ background: 'none', border: 'none', padding: 0 }}
        >
          ← Back to Radar Map
        </button>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn-secondary btn-small"
            onClick={handleToggleSave}
            style={{ minHeight: '34px', padding: '4px 10px' }}
          >
            {isSaved ? '🔖 Saved' : '🔖 Save Spot'}
          </button>

          {isAuthor && within24h && (
            <button
              type="button"
              className="btn-secondary btn-small"
              onClick={handleOpenEdit}
              style={{ minHeight: '34px', padding: '4px 10px' }}
            >
              ✏️ Edit (24h window)
            </button>
          )}

          {Array.isArray(post.editHistory) && post.editHistory.length > 0 && (
            <button
              type="button"
              className="btn-secondary btn-small"
              onClick={() => setShowHistoryModal(true)}
              style={{ minHeight: '34px', padding: '4px 10px' }}
            >
              📜 Edit History ({post.editHistory.length})
            </button>
          )}

          {(isAuthor || isStaff) && (
            <button
              type="button"
              className="btn-danger-outline btn-small"
              disabled={deletingPost}
              onClick={handleDeletePost}
              style={{ minHeight: '34px', padding: '4px 10px' }}
            >
              {deletingPost ? 'Deleting...' : '🗑 Delete'}
            </button>
          )}

          {!isAuthor && (
            <button
              type="button"
              className="btn-secondary btn-small"
              onClick={() => setShowReportModal(true)}
              style={{ minHeight: '34px', padding: '4px 10px' }}
            >
              🚩 Report
            </button>
          )}
        </div>
      </div>

      {/* Safety Banner (solar nighttime awareness + author warnings) */}
      <SafeVisitBanner post={post} />

      {/* Header & Metadata */}
      <header className="anomaly-header-section" style={{ marginTop: '14px' }}>
        <div className="anomaly-badges-row">
          <span className={post.tier === 'country' ? 'badge-tier-gold' : 'badge-status-open'}>
            {post.tier === 'country' ? '🏆 COUNTRY TIER' : '📍 CITY TIER'}
          </span>
          <span className="badge-status-open">
            {post.type === 'identify' ? '🕵️ IDENTIFY' : '🧭 FIND'}
          </span>
          {post.type === 'identify' && (
            <span className="badge-status-open">
              {post.solved ? '✅ SOLVED' : '❓ UNSOLVED'}
            </span>
          )}
          {post.hideExact && (
            <span className="badge-tier-gold">
              {revealedCoords ? '🔓 EXACT UNLOCKED (SESSION)' : '🔒 400M FUZZED ZONE'}
            </span>
          )}
          {post.spotStatus && post.spotStatus !== 'still_there' && (
            <span className="badge-status-open">
              CONDITION: {post.spotStatus.replace(/_/g, ' ').toUpperCase()}
            </span>
          )}
        </div>

        <h1
          style={{
            margin: '8px 0 8px',
            fontFamily: 'var(--font-serif, Newsreader, Georgia, serif)',
            fontSize: 'clamp(1.65rem, 2.5vw, 2.25rem)',
            lineHeight: 1.2,
            color: 'var(--text-primary)',
          }}
        >
          {post.title}
        </h1>

        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: '12px',
            alignItems: 'center',
            fontSize: '13px',
            color: 'var(--text-secondary)',
          }}
        >
          <span>
            Posted by{' '}
            <button
              type="button"
              onClick={() => navigate(`#/user/${authorUsername}`)}
              style={{
                background: 'none',
                border: 'none',
                padding: 0,
                fontWeight: 700,
                color: 'var(--accent-cta, #C2410C)',
                cursor: 'pointer',
              }}
            >
              @{authorUsername}
            </button>
          </span>
          <span>·</span>
          <span>
            📍 {post.place?.city ? `${post.place.city}, ` : ''}
            {post.place?.state ? `${post.place.state}, ` : ''}
            {post.place?.country || 'Unknown'}
          </span>
          <span>·</span>
          <span>🕒 {new Date(post.createdAt).toLocaleString()}</span>
          {post.editedAt && <span>(Edited {new Date(post.editedAt).toLocaleDateString()})</span>}
        </div>

        {Array.isArray(post.tags) && post.tags.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '10px' }}>
            {post.tags.map((tag) => (
              <span
                key={tag}
                style={{
                  fontSize: '11.5px',
                  padding: '2px 8px',
                  borderRadius: '9999px',
                  background: 'var(--bg-elevated, #FFF7ED)',
                  border: '1px solid var(--border-subtle, #E6DFD5)',
                  color: 'var(--text-secondary)',
                  fontFamily: 'var(--font-mono, monospace)',
                }}
              >
                #{tag}
              </span>
            ))}
          </div>
        )}
      </header>

      {/* Main Content + Tactical Sidebar */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 360px), 1fr))',
          gap: '24px',
          alignItems: 'start',
        }}
      >
        {/* Left / Primary Dossier Column */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px', minWidth: 0 }}>
          {Array.isArray(post.images) && post.images.length > 0 && (
            <section
              style={{
                background: 'var(--bg-surface)',
                border: '1px solid var(--border-subtle)',
                borderRadius: '12px',
                padding: '16px',
              }}
            >
              <ImageGallery images={post.images} title={post.title} />
            </section>
          )}

          {/* Markdown Body */}
          <section
            style={{
              background: 'var(--bg-surface)',
              border: '1px solid var(--border-subtle)',
              borderRadius: '12px',
              padding: '20px',
            }}
          >
            <h2 style={{ margin: '0 0 12px', fontSize: '1.1rem', color: 'var(--text-primary)' }}>
              📝 Field Notes
            </h2>
            {post.body ? (
              <RichText content={post.body} />
            ) : (
              <p style={{ color: 'var(--text-secondary)', margin: 0 }}>
                No written notes provided for this spot.
              </p>
            )}
          </section>

          {/* Author Updates Timeline */}
          {(isAuthor || (Array.isArray(post.updates) && post.updates.length > 0)) && (
            <section
              style={{
                background: 'var(--bg-surface)',
                border: '1px solid var(--border-subtle)',
                borderRadius: '12px',
                padding: '20px',
              }}
            >
              <h2 style={{ margin: '0 0 12px', fontSize: '1.05rem', color: 'var(--text-primary)' }}>
                📌 Author Field Updates
              </h2>

              {Array.isArray(post.updates) && post.updates.length > 0 ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginBottom: isAuthor ? '14px' : 0 }}>
                  {post.updates.map((upd, idx) => (
                    <div
                      key={upd._id || idx}
                      style={{
                        padding: '10px 12px',
                        borderRadius: '8px',
                        background: 'var(--bg-subtle, #FAF6F0)',
                        borderLeft: '3px solid var(--accent-primary, #FF6F00)',
                      }}
                    >
                      <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginBottom: '4px' }}>
                        Update #{idx + 1} · {upd.createdAt ? new Date(upd.createdAt).toLocaleString() : 'Logged'}
                      </div>
                      <RichText content={upd.body || ''} />
                    </div>
                  ))}
                </div>
              ) : (
                <p style={{ fontSize: '13px', color: 'var(--text-secondary)', margin: '0 0 12px' }}>
                  No updates appended yet.
                </p>
              )}

              {isAuthor && (
                <form onSubmit={handleAddUpdate} style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {updateError && <div className="alert-error">{updateError}</div>}
                  <textarea
                    rows={2}
                    maxLength={2000}
                    value={newUpdateText}
                    onChange={(e) => setNewUpdateText(e.target.value)}
                    placeholder="Add a timestamped status update (e.g. access gate open, construction note)..."
                    style={{
                      width: '100%',
                      padding: '8px 10px',
                      borderRadius: '8px',
                      border: '1px solid var(--border-subtle)',
                      background: 'var(--bg-surface)',
                      color: 'var(--text-primary)',
                    }}
                  />
                  <div>
                    <button
                      type="submit"
                      className="btn-secondary btn-small"
                      disabled={submittingUpdate || !newUpdateText.trim()}
                    >
                      {submittingUpdate ? 'Appending...' : '+ Append Field Update'}
                    </button>
                  </div>
                </form>
              )}
            </section>
          )}

          {/* Then & Now Verification Photos */}
          <section
            style={{
              background: 'var(--bg-surface)',
              border: '1px solid var(--border-subtle)',
              borderRadius: '12px',
              padding: '20px',
            }}
          >
            <ThenAndNowGallery
              post={post}
              visits={visits}
              onOpenCheckIn={() => {
                document
                  .getElementById('visit-action-panel-anchor')
                  ?.scrollIntoView({ behavior: 'smooth' });
              }}
            />
          </section>
        </div>

        {/* Right Telemetry, Map & Check-in Sidebar */}
        <aside style={{ display: 'flex', flexDirection: 'column', gap: '18px', minWidth: 0 }}>
          {/* Oddometer & Voting */}
          <section
            style={{
              background: 'var(--bg-surface)',
              border: '1px solid var(--border-subtle)',
              borderRadius: '12px',
              padding: '18px',
            }}
          >
            <OddometerGauge post={post} _isAuthor={isAuthor} />

            <div style={{ display: 'flex', gap: '8px', marginTop: '14px' }}>
              <button
                type="button"
                className={myVote === 1 ? 'btn-primary' : 'btn-secondary'}
                disabled={voting || isAuthor}
                onClick={() => handleVote(1)}
                style={{ flex: 1, minHeight: '42px' }}
                title={isAuthor ? 'Authors cannot vote on their own spot' : 'Upvote spot (+1)'}
              >
                👍 Upvote ({post.meter?.likes ?? 0})
              </button>
              <button
                type="button"
                className={myVote === -1 ? 'btn-danger-outline' : 'btn-secondary'}
                disabled={voting || isAuthor}
                onClick={() => handleVote(-1)}
                style={{ flex: 1, minHeight: '42px' }}
                title={isAuthor ? 'Authors cannot vote on their own spot' : 'Downvote spot (-0.5)'}
              >
                👎 Downvote ({post.meter?.dislikes ?? 0})
              </button>
            </div>

            <div style={{ marginTop: '14px' }}>
              <ReactionBar
                postId={post._id}
                initialReactions={post.reactions}
                initialMyReaction={post.myReaction}
                isAuthor={isAuthor}
                user={user}
                onReactionChange={handleReactionChange}
              />
            </div>
          </section>

          {/* GPS Check-in & Reveal Panel */}
          <div id="visit-action-panel-anchor">
            <VisitActionPanel
              post={post}
              user={user}
              onVisitRecorded={handleVisitRecorded}
              onSpotRevealed={(coords) => {
                if (Array.isArray(coords) && coords.length === 2) {
                  setRevealedCoords(coords);
                }
              }}
            />
          </div>

          {/* Interactive Location Map */}
          {mapPostObj && (
            <section
              style={{
                background: 'var(--bg-surface)',
                border: '1px solid var(--border-subtle)',
                borderRadius: '12px',
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  padding: '10px 14px',
                  borderBottom: '1px solid var(--border-subtle)',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  fontSize: '12px',
                  fontFamily: 'var(--font-mono, monospace)',
                  fontWeight: 700,
                }}
              >
                <span>🗺️ Spot Coordinates</span>
                <span>
                  {Number(effectiveCoords[1]).toFixed(4)}°, {Number(effectiveCoords[0]).toFixed(4)}°
                </span>
              </div>
              <div style={{ height: '260px', width: '100%' }}>
                <OddspotMap
                  posts={[mapPostObj]}
                  center={[effectiveCoords[1], effectiveCoords[0]]}
                  zoom={mapPostObj.hideExact ? 14 : 16}
                  selectedPostId={post._id}
                  style={{ height: '260px', width: '100%' }}
                />
              </div>
            </section>
          )}
        </aside>
      </div>

      {/* Threaded Comments Section */}
      <section
        style={{
          marginTop: '28px',
          background: 'var(--bg-surface)',
          border: '1px solid var(--border-subtle)',
          borderRadius: '12px',
          padding: '20px',
        }}
      >
        <CommentThread
          comments={comments}
          postId={postId}
          postAuthorId={authorId}
          isIdentifyPost={post.type === 'identify'}
          isSolved={Boolean(post.solved)}
          bestCommentId={post.bestCommentId}
          currentUser={user}
          usernames={mentionUsernames}
          onSolve={handleSolveComment}
          onAddComment={handleAddComment}
          onEditComment={handleEditComment}
          onDeleteComment={handleDeleteComment}
        />
      </section>

      {/* 24h Author Edit Modal */}
      {showEditModal && (
        <div className="modal-backdrop" onClick={() => setShowEditModal(false)}>
          <div
            className="modal-content"
            style={{ maxWidth: '640px', width: '92vw' }}
            onClick={(e) => e.stopPropagation()}
          >
            <h3 style={{ marginTop: 0 }}>Edit Spot (Within 24h Window)</h3>
            {editError && <div className="alert-error">{editError}</div>}
            <form onSubmit={handleSaveEdit} className="form-stack">
              <label>
                Title
                <input
                  type="text"
                  maxLength={140}
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  required
                />
              </label>

              <MarkdownEditor
                id="edit-post-markdown"
                label="Field Notes"
                value={editBody}
                onChange={setEditBody}
                rows={7}
                showTemplateButton
              />

              <label>
                Tags (comma-separated)
                <input
                  type="text"
                  value={editTags}
                  onChange={(e) => setEditTags(e.target.value)}
                />
              </label>

              <div className="warnings-checkboxes">
                {[
                  { id: 'private_property', label: 'Private Property' },
                  { id: 'walking_required', label: 'Walking Required' },
                  { id: 'unsafe_night', label: 'Unsafe at Night' },
                  { id: 'other', label: 'Other Caution' },
                ].map((w) => (
                  <label key={w.id} className="checkbox-pill">
                    <input
                      type="checkbox"
                      checked={editWarnings.includes(w.id)}
                      onChange={() =>
                        setEditWarnings((prev) =>
                          prev.includes(w.id) ? prev.filter((item) => item !== w.id) : [...prev, w.id]
                        )
                      }
                    />
                    {w.label}
                  </label>
                ))}
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setShowEditModal(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn-primary" disabled={submittingEdit}>
                  {submittingEdit ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit History Modal */}
      {showHistoryModal && (
        <div className="modal-backdrop" onClick={() => setShowHistoryModal(false)}>
          <div
            className="modal-content"
            style={{ maxWidth: '580px', width: '92vw' }}
            onClick={(e) => e.stopPropagation()}
          >
            <h3 style={{ marginTop: 0 }}>Edit History ({post.editHistory?.length || 0})</h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', maxHeight: '60vh', overflowY: 'auto' }}>
              {(post.editHistory || []).map((entry, idx) => (
                <div
                  key={idx}
                  style={{
                    padding: '12px',
                    borderRadius: '8px',
                    background: 'var(--bg-subtle, #FAF6F0)',
                    border: '1px solid var(--border-subtle)',
                  }}
                >
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginBottom: '4px' }}>
                    Revision #{idx + 1} · {entry.editedAt ? new Date(entry.editedAt).toLocaleString() : 'Recorded'}
                  </div>
                  <div style={{ fontWeight: 700, marginBottom: '4px' }}>{entry.title}</div>
                  <RichText content={entry.body || ''} />
                </div>
              ))}
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '14px' }}>
              <button type="button" className="btn-secondary" onClick={() => setShowHistoryModal(false)}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Report Modal */}
      {showReportModal && (
        <ReportModal
          postId={post._id}
          postTitle={post.title}
          isAuthor={isAuthor}
          user={user}
          navigate={navigate}
          onClose={() => setShowReportModal(false)}
          onReportSuccess={(res) => {
            if (res?.autoFuzzed) {
              setPost((prev) => (prev ? { ...prev, hideExact: true } : prev));
            }
          }}
        />
      )}
    </div>
  );
}

export default PostDetail;
