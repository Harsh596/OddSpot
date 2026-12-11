// frontend/src/pages/SettingsPage.jsx
// 3-tab Settings Suite in Sunburst tokens:
// 1) Appearance (8 verified THEME_PRESETS + custom colors + WCAG inspector + Export/Import + Save to Account)
// 2) Feed Rules (FeedRuleBuilder)
// 3) Account & Privacy (Account info, GDPR Export, Change Password, Logout All, Delete Account)

import { useState } from 'react';
import { api } from '../api';
import { useAuth } from '../context/AuthContext';
import {
  useTheme,
  THEMES,
  THEME_PRESETS,
  FONT_OPTIONS,
} from '../context/ThemeContext';
import FeedRuleBuilder from '../components/settings/FeedRuleBuilder';
import '../styles/SettingsPage.css';

const EDITABLE_VARS = [
  { key: '--bg-primary', label: 'Canvas Background' },
  { key: '--bg-surface', label: 'Surface Card' },
  { key: '--text-primary', label: 'Primary Ink' },
  { key: '--accent-primary', label: 'Primary Accent' },
  { key: '--accent-cta', label: 'Action Button' },
];

export function SettingsPage({ navigate }) {
  const { user, login, logout } = useAuth();
  const {
    preset,
    effectiveColors,
    effectiveFont,
    effectiveGlow,
    contrastRatio,
    isLowContrast,
    setTheme,
    setColorOverride,
    setFontFamily,
    setNeonGlow,
    resetToPreset,
    fixContrast,
    exportThemeCode,
    importThemeCode,
    syncPreferences,
  } = useTheme();

  const [activeTab, setActiveTab] = useState('appearance'); // 'appearance' | 'feed-rules' | 'account'

  // Theme export/import & sync state
  const [importText, setImportText] = useState('');
  const [themeFeedback, setThemeFeedback] = useState(null);
  const [savingTheme, setSavingTheme] = useState(false);

  // Account tab state
  const [exportingData, setExportingData] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [passwordStatus, setPasswordStatus] = useState(null);
  const [changingPassword, setChangingPassword] = useState(false);

  const [deletePassword, setDeletePassword] = useState('');
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [accountStatus, setAccountStatus] = useState(null);

  const handleSaveThemeToAccount = async () => {
    if (!user) {
      setThemeFeedback({ type: 'error', text: 'Sign in to sync your theme to your account.' });
      return;
    }
    setSavingTheme(true);
    setThemeFeedback(null);
    const res = await syncPreferences();
    setSavingTheme(false);
    if (res.ok) {
      setThemeFeedback({ type: 'success', text: 'Theme preferences saved to your account.' });
    } else {
      setThemeFeedback({ type: 'error', text: res.error || 'Failed to save theme.' });
    }
  };

  const handleCopyThemeJson = async () => {
    try {
      await navigator.clipboard.writeText(exportThemeCode());
      setThemeFeedback({ type: 'success', text: 'Theme JSON copied to clipboard.' });
    } catch {
      setThemeFeedback({ type: 'error', text: 'Clipboard unavailable in this browser.' });
    }
  };

  const handleImportTheme = () => {
    const res = importThemeCode(importText);
    if (res.ok) {
      setImportText('');
      setThemeFeedback({ type: 'success', text: 'Theme imported and applied cleanly.' });
    } else {
      setThemeFeedback({ type: 'error', text: res.error || 'Invalid theme JSON.' });
    }
  };

  const handleExportData = async () => {
    setExportingData(true);
    setAccountStatus(null);
    try {
      const data = await api.exportMyData();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `oddspot-export-${user?.username || 'account'}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setAccountStatus({ type: 'success', text: 'Downloaded your complete JSON data archive.' });
    } catch (err) {
      setAccountStatus({ type: 'error', text: err.message || 'Failed to export account data.' });
    } finally {
      setExportingData(false);
    }
  };

  const handleChangePassword = async (e) => {
    e.preventDefault();
    setChangingPassword(true);
    setPasswordStatus(null);
    try {
      const res = await api.changePassword({ currentPassword, newPassword });
      if (res?.token && user) {
        login(res.token, user, res.refreshToken);
      }
      setCurrentPassword('');
      setNewPassword('');
      setPasswordStatus({ type: 'success', text: 'Password updated and old sessions invalidated.' });
    } catch (err) {
      setPasswordStatus({ type: 'error', text: err.message || 'Failed to update password.' });
    } finally {
      setChangingPassword(false);
    }
  };

  const handleLogoutAll = async () => {
    try {
      await api.terminateAllSessions();
    } catch {
      // still log out locally
    } finally {
      await logout();
    }
  };

  const handleDeleteAccount = async (e) => {
    e.preventDefault();
    if (!window.confirm('Permanently delete your account? Posts and comments will be anonymized.')) {
      return;
    }
    setDeletingAccount(true);
    setAccountStatus(null);
    try {
      await api.deleteMyAccount(deletePassword);
      await logout();
    } catch (err) {
      setAccountStatus({ type: 'error', text: err.message || 'Failed to delete account.' });
      setDeletingAccount(false);
    }
  };

  return (
    <div className="settings-palette-page">
      {/* Header */}
      <div className="palette-header-row" style={{ marginTop: '12px' }}>
        <div className="palette-header-titles">
          <h1 className="palette-main-title">Studio &amp; Account Settings</h1>
          <p className="palette-subtitle">
            Customize themes with live WCAG contrast verification, build custom discovery rules, or export &amp; manage your account.
          </p>
        </div>

        <div className="active-config-controller">
          <span className="active-config-indicator" />
          <span className="active-config-name">
            {THEME_PRESETS[preset]?.name || preset} ({contrastRatio}:1)
          </span>
          <button type="button" className="btn-reset-preset" onClick={resetToPreset}>
            Reset Preset
          </button>
        </div>
      </div>

      {/* Top Navigation Tabs */}
      <div className="palette-filter-tabs" role="tablist" aria-label="Settings Sections">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'appearance'}
          className={`palette-tab-btn ${activeTab === 'appearance' ? 'active' : ''}`}
          onClick={() => setActiveTab('appearance')}
        >
          🎨 Appearance (8 Presets)
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'feed-rules'}
          className={`palette-tab-btn ${activeTab === 'feed-rules' ? 'active' : ''}`}
          onClick={() => setActiveTab('feed-rules')}
        >
          🛠️ Feed Rules
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'account'}
          className={`palette-tab-btn ${activeTab === 'account' ? 'active' : ''}`}
          onClick={() => setActiveTab('account')}
        >
          🔐 Account &amp; Privacy
        </button>
      </div>

      {/* TAB 1: APPEARANCE */}
      {activeTab === 'appearance' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
          {themeFeedback && (
            <div className={themeFeedback.type === 'error' ? 'alert-error' : 'alert-success'}>
              {themeFeedback.text}
            </div>
          )}

          {/* 8 Real Theme Presets Grid */}
          <section className="palette-eight-grid">
            {THEMES.map((item) => {
              const presetObj = THEME_PRESETS[item.id];
              const isSelected = preset === item.id;
              const colors = presetObj?.colors || {};
              return (
                <div
                  key={item.id}
                  className={`palette-theme-card ${isSelected ? 'active' : ''}`}
                  style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: '12px' }}
                >
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                      <span className="theme-card-eyebrow">{item.icon} {item.badge}</span>
                      <span className="badge-wcag-pass">{item.ratio}</span>
                    </div>
                    <h3 className="theme-card-title-serif" style={{ margin: '0 0 6px' }}>
                      {item.name}
                    </h3>
                    <p className="theme-desc-text" style={{ margin: '0 0 10px' }}>
                      {item.description}
                    </p>
                    <div className="theme-swatches-row">
                      {['--bg-primary', '--accent-primary', '--accent-cta', '--text-primary'].map((varKey) => (
                        <span
                          key={varKey}
                          className="theme-swatch-rect"
                          title={`${varKey}: ${colors[varKey] || ''}`}
                          style={{ background: colors[varKey] || '#FFFFFF', border: '1px solid var(--border-subtle)' }}
                        />
                      ))}
                    </div>
                  </div>

                  <button
                    type="button"
                    className={isSelected ? 'btn-apply-theme' : 'btn-theme-tokens'}
                    onClick={() => setTheme(item.id)}
                  >
                    {isSelected ? '✓ Active Preset' : 'Apply Preset'}
                  </button>
                </div>
              );
            })}
          </section>

          {/* Custom Colors, Typography & WCAG Contrast Check */}
          <section className="simulation-testbench-card" style={{ padding: '20px' }}>
            <div className="testbench-split-grid">
              <div>
                <h2 className="inspector-title" style={{ marginTop: 0 }}>
                  Custom Color Overrides &amp; Typography
                </h2>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '12px', marginBottom: '16px' }}>
                  {EDITABLE_VARS.map(({ key, label }) => (
                    <label
                      key={key}
                      className="inline-label"
                      style={{
                        display: 'flex',
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '8px',
                        width: '100%',
                        padding: '8px 10px',
                        borderRadius: '8px',
                        border: '1px solid var(--border-subtle)',
                        background: 'var(--bg-subtle, #FAF6F0)',
                        fontSize: '12px',
                        fontWeight: 600,
                      }}
                    >
                      <span>{label}</span>
                      <input
                        type="color"
                        value={effectiveColors[key] || '#FFFFFF'}
                        onChange={(e) => setColorOverride(key, e.target.value)}
                        style={{ width: '32px', height: '28px', padding: 0, border: 'none', cursor: 'pointer' }}
                      />
                    </label>
                  ))}
                </div>

                <div style={{ display: 'flex', gap: '16px', flexWrap: 'wrap', alignItems: 'center' }}>
                  <label className="inline-label" style={{ fontSize: '13px', fontWeight: 600 }}>
                    <span>Font Stack:</span>
                    <select
                      value={effectiveFont}
                      onChange={(e) => setFontFamily(e.target.value)}
                      style={{ width: 'auto', padding: '6px 10px', borderRadius: '6px', border: '1px solid var(--border-subtle)' }}
                    >
                      {FONT_OPTIONS.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.name}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="inline-label" style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontSize: '13px', fontWeight: 600, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={Boolean(effectiveGlow)}
                      onChange={(e) => setNeonGlow(e.target.checked)}
                    />
                    <span>Enable Accent Glow</span>
                  </label>
                </div>
              </div>

              {/* WCAG Contrast & Save */}
              <div className="contrast-inspector-pane">
                <div className="inspector-title-row">
                  <h3 className="inspector-title" style={{ margin: 0 }}>WCAG 2.2 Contrast Guard</h3>
                  <span className="badge-wcag-tag">{contrastRatio}:1 {isLowContrast ? 'LOW' : 'PASS'}</span>
                </div>
                <p className="inspector-subtext">
                  Minimum 4.5:1 ratio checked live between canvas background and primary text ink.
                </p>
                {isLowContrast && (
                  <button
                    type="button"
                    className="btn-secondary btn-small"
                    onClick={fixContrast}
                    style={{ marginBottom: '12px' }}
                  >
                    ⚡ Auto-Fix Contrast
                  </button>
                )}

                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '8px' }}>
                  <button
                    type="button"
                    className="btn-primary"
                    disabled={savingTheme}
                    onClick={handleSaveThemeToAccount}
                  >
                    {savingTheme ? 'Saving...' : '💾 Save Theme to Account'}
                  </button>
                  <button type="button" className="btn-secondary" onClick={handleCopyThemeJson}>
                    📋 Share / Copy JSON
                  </button>
                </div>

                <div style={{ marginTop: '14px' }}>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, marginBottom: '6px' }}>
                    Import Theme JSON
                  </label>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <input
                      type="text"
                      value={importText}
                      onChange={(e) => setImportText(e.target.value)}
                      placeholder='{"version":1,"preset":"sunburst",...}'
                      style={{ flex: 1, padding: '8px 10px', borderRadius: '6px', border: '1px solid var(--border-subtle)' }}
                    />
                    <button type="button" className="btn-secondary" onClick={handleImportTheme}>
                      Import
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </section>
        </div>
      )}

      {/* TAB 2: FEED RULES */}
      {activeTab === 'feed-rules' && (
        <section className="simulation-testbench-card" style={{ padding: '20px' }}>
          <FeedRuleBuilder />
        </section>
      )}

      {/* TAB 3: ACCOUNT & PRIVACY */}
      {activeTab === 'account' && (
        <section className="simulation-testbench-card" style={{ padding: '24px' }}>
          {!user ? (
            <div style={{ textAlign: 'center', padding: '24px 0' }}>
              <h2>Sign in to manage account security</h2>
              <p style={{ color: 'var(--text-secondary)' }}>
                Log in to export your data, rotate sessions, update your password, or delete your account.
              </p>
              <button type="button" className="btn-primary" onClick={() => navigate('#/login')}>
                Log In
              </button>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
              {accountStatus && (
                <div className={accountStatus.type === 'error' ? 'alert-error' : 'alert-success'}>
                  {accountStatus.text}
                </div>
              )}

              {/* Profile Overview */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px', padding: '14px', borderRadius: '8px', background: 'var(--bg-subtle, #FAF6F0)', border: '1px solid var(--border-subtle)' }}>
                <div>
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>USERNAME</div>
                  <div style={{ fontWeight: 700 }}>@{user.username}</div>
                </div>
                <div>
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>EMAIL</div>
                  <div style={{ fontWeight: 700 }}>{user.email || '—'}</div>
                </div>
                <div>
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>ROLE</div>
                  <div style={{ fontWeight: 700 }}>{(user.role || 'user').toUpperCase()}</div>
                </div>
                <div>
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>TRUST SCORE</div>
                  <div style={{ fontWeight: 700 }}>
                    {typeof user.trust === 'number' ? user.trust : user.trust?.score ?? 1.0}
                  </div>
                </div>
              </div>

              {/* GDPR Export & Sessions */}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px' }}>
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={exportingData}
                  onClick={handleExportData}
                >
                  {exportingData ? 'Preparing Export...' : '📦 Download My Data (GDPR JSON)'}
                </button>
                <button type="button" className="btn-secondary" onClick={handleLogoutAll}>
                  🚪 Log Out of All Sessions
                </button>
              </div>

              {/* Change Password */}
              <form onSubmit={handleChangePassword} className="form-stack" style={{ maxWidth: '420px' }}>
                <h3 style={{ margin: 0 }}>Change Password</h3>
                {passwordStatus && (
                  <div className={passwordStatus.type === 'error' ? 'alert-error' : 'alert-success'}>
                    {passwordStatus.text}
                  </div>
                )}
                <label>
                  Current Password
                  <input
                    type="password"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    required
                  />
                </label>
                <label>
                  New Password (min 8 characters)
                  <input
                    type="password"
                    minLength={8}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    required
                  />
                </label>
                <div>
                  <button type="submit" className="btn-primary" disabled={changingPassword}>
                    {changingPassword ? 'Updating...' : 'Update Password'}
                  </button>
                </div>
              </form>

              {/* Delete Account */}
              <form
                onSubmit={handleDeleteAccount}
                className="form-stack"
                style={{
                  maxWidth: '460px',
                  padding: '16px',
                  borderRadius: '10px',
                  border: '1px solid rgba(220, 38, 38, 0.35)',
                  background: 'rgba(220, 38, 38, 0.04)',
                }}
              >
                <h3 style={{ margin: 0, color: '#B91C1C' }}>Danger Zone: Delete Account</h3>
                <p style={{ margin: 0, fontSize: '13px', color: 'var(--text-secondary)' }}>
                  Deletes personal profile, votes, reactions, visits, memberships, notifications, and tokens, while anonymizing historical spot contributions.
                </p>
                <label>
                  Confirm Current Password
                  <input
                    type="password"
                    value={deletePassword}
                    onChange={(e) => setDeletePassword(e.target.value)}
                    required
                  />
                </label>
                <div>
                  <button
                    type="submit"
                    className="btn-danger-outline"
                    disabled={deletingAccount || !deletePassword}
                  >
                    {deletingAccount ? 'Deleting Account...' : 'Permanently Delete Account'}
                  </button>
                </div>
              </form>
            </div>
          )}
        </section>
      )}
    </div>
  );
}

export default SettingsPage;
