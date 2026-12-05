import { useMemo, useState } from 'react';
import { useAutoBetStore } from '../../store/autoBetStore';
import { useProfilesStore } from '../../store/profilesStore';
import { buildSettingsUpdate, checkChanges, formatPatchValue, type ProposedChange } from '../../utils/aiSettingsPatch';

interface Props {
  changes: ProposedChange[];
  sportSlugs?: string[];
  /** Offer "Apply & save as profile" with this suggested name. */
  profileName?: string;
}

/**
 * Before/after list of AI-proposed AutoBet changes. Safe changes start checked; risky ones (looser limits,
 * higher stakes, dry run off) are red and unchecked. Nothing changes until the user clicks Apply.
 */
export function AiChangesPreview({ changes, sportSlugs, profileName }: Props) {
  const settings = useAutoBetStore((s) => s.settings);
  const updateSettings = useAutoBetStore((s) => s.updateSettings);
  const isRunning = useAutoBetStore((s) => s.isRunning);
  const saveProfile = useProfilesStore((s) => s.saveProfile);
  const setLastLoaded = useProfilesStore((s) => s.setLastLoaded);

  // Checked against the settings at the time the answer arrived, so the list does not jump while editing.
  const [baseSettings] = useState(settings);
  const checked = useMemo(() => checkChanges(changes, baseSettings, { sportSlugs }), [changes, baseSettings, sportSlugs]);
  const [selected, setSelected] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(checked.map((c) => [c.field, c.valid && !c.unchanged && !c.risky]))
  );
  const [name, setName] = useState(profileName || '');
  const [done, setDone] = useState<string | null>(null);

  const actionable = checked.filter((c) => c.valid && !c.unchanged);
  if (checked.length === 0) return <p className="ai-muted">No settings changes proposed.</p>;

  const apply = (asProfile: boolean) => {
    const current = useAutoBetStore.getState().settings;
    const picked = checked.filter((c) => selected[c.field]);
    const update = buildSettingsUpdate(picked, current);
    if (Object.keys(update).length === 0) return;
    updateSettings(update);
    if (asProfile && name.trim()) {
      saveProfile(name.trim(), { autoBet: { ...current, ...update, enabled: false } });
      setLastLoaded('autobet', name.trim());
      setDone(`Applied ${picked.length} change(s) and saved profile "${name.trim()}".`);
    } else {
      setDone(`Applied ${picked.length} change(s).`);
    }
  };

  const pickedCount = actionable.filter((c) => selected[c.field]).length;

  return (
    <div className="ai-changes">
      <table className="ai-changes-table">
        <thead>
          <tr>
            <th aria-label="Apply" />
            <th>Setting</th>
            <th>Now</th>
            <th>Proposed</th>
            <th>Why</th>
          </tr>
        </thead>
        <tbody>
          {checked.map((c) => (
            <tr key={c.field} className={`${c.risky ? 'is-risky' : ''} ${!c.valid ? 'is-invalid' : ''}`.trim()}>
              <td>
                <input
                  type="checkbox"
                  aria-label={`Apply ${c.label}`}
                  disabled={!c.valid || c.unchanged || Boolean(done)}
                  checked={Boolean(selected[c.field])}
                  onChange={(e) => setSelected((s) => ({ ...s, [c.field]: e.target.checked }))}
                />
              </td>
              <td>{c.label}</td>
              <td className="ai-mono">{formatPatchValue(c.before)}</td>
              <td className="ai-mono">
                {c.valid ? formatPatchValue(c.after) : '—'}
                {c.risky && <span className="ai-risk-tag">{c.riskNote}</span>}
                {!c.valid && <span className="ai-invalid-tag">ignored: {c.problem}</span>}
                {c.unchanged && <span className="ai-muted"> (already set)</span>}
              </td>
              <td>{c.reason}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {checked.some((c) => c.risky) && (
        <p className="ai-text-warn">Red rows loosen a limit, raise the stake or turn real betting on. They are not selected; tick them only if you want that.</p>
      )}
      {done ? (
        <p className="ai-text-ok">{done}</p>
      ) : actionable.length > 0 ? (
        <div className="ai-actions">
          <button type="button" className="sports-secondary-btn" disabled={pickedCount === 0} onClick={() => apply(false)}>
            Apply {pickedCount} change(s)
          </button>
          {profileName !== undefined && (
            <>
              <input className="ai-profile-name" value={name} placeholder="Profile name" onChange={(e) => setName(e.target.value)} />
              <button type="button" className="sports-secondary-btn" disabled={pickedCount === 0 || !name.trim()} onClick={() => apply(true)}>
                Apply & save as profile
              </button>
            </>
          )}
          {isRunning && <span className="ai-muted">AutoBet is running: some changes apply on the next scan.</span>}
        </div>
      ) : (
        <p className="ai-muted">Nothing to apply.</p>
      )}
    </div>
  );
}
