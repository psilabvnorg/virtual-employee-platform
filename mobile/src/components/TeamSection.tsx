import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Book, JsonStore, Member, MemberRole, SharedRoot } from 'docvault-core';
import { TeamDashboard } from './TeamDashboard';
import { ConfirmDialog } from './ConfirmDialog';
import { type TeamView, changeMemberRole, copyText, inviteLink, inviteMember, revokeMember, rootFromLink, shareText, switchRoot, unsentBeforeSwitch, verifyRoot } from '../lib/team';

type Role = Exclude<MemberRole, 'owner'>;
const ROLES: Role[] = ['writer', 'reader'];
const sectionLabel = 'text-xs text-dim uppercase tracking-wider font-semibold mb-2';
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * Cài đặt → Sổ công ty & nhân viên.
 * Chủ: mời Gmail nhân viên (Nhập liệu / Chỉ xem), đổi quyền, thu hồi. Nhân viên: thấy đang dùng sổ của ai, về thư mục của mình.
 * Ai cũng thấy "Sổ công ty được chia sẻ cho bạn" để chuyển sang.
 */
export function TeamSection({
  team,
  pendingCommits,
  store,
  book,
  onLogin,
}: {
  team: TeamView;
  pendingCommits: number;
  store: JsonStore | null;
  book: Book | null;
  onLogin: () => void;
}) {
  const { t } = useTranslation();
  const { root, access, members, shared, loading, error, needsLogin, reload } = team;
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Role>('writer');
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState('');
  const [revoke, setRevoke] = useState<Member | null>(null);
  const [useTarget, setUseTarget] = useState<SharedRoot | 'mine' | null>(null);
  /** Link mời đang hiện (sau khi mời / bấm 🔗) */
  const [linkFor, setLinkFor] = useState<{ email: string; url: string } | null>(null);
  const [joinText, setJoinText] = useState('');

  const run = async (label: string, fn: () => Promise<unknown>, done?: string) => {
    setBusy(label);
    setNote('');
    try {
      await fn();
      if (done) setNote(done);
      reload();
    } catch (e) {
      setNote(msg(e));
    } finally {
      setBusy('');
    }
  };

  const askSwitch = async (target: SharedRoot | 'mine') => {
    const n = await unsentBeforeSwitch(pendingCommits).catch(() => 0);
    if (n) return setNote(t('team_unsent', { n }));
    if (target === 'mine') return setUseTarget(target);
    // sổ nhớ từ link mời có thể đã bị thu hồi: kiểm tra quyền trước khi đổi
    setBusy(t('loading'));
    setNote('');
    try {
      setUseTarget(await verifyRoot(target.id));
    } catch (e) {
      setNote(joinError(e));
      reload();
    } finally {
      setBusy('');
    }
  };

  const joinError = (e: unknown) => {
    const kind = (e as { kind?: string }).kind;
    if (e instanceof Error && e.message === 'bad_link') return t('team_join_bad');
    if (kind === 'not_invited') return t('team_join_not_invited');
    if (kind === 'not_root') return t('team_join_bad');
    return msg(e);
  };

  const company = root?.name ?? '';
  const from = access?.ownerName || access?.ownerEmail || '';
  const showLink = (email: string) => root && setLinkFor({ email, url: inviteLink(root, from) });
  const inviteText = (l: { email: string; url: string }) => t('team_link_msg', { company, email: l.email, url: l.url });

  const openLink = async () => {
    const text = joinText.trim();
    if (!text) return;
    setBusy(t('loading'));
    setNote('');
    try {
      const r = await rootFromLink(text);
      if (r.id === root?.id) {
        setNote(t('team_join_same'));
        return;
      }
      setJoinText('');
      const n = await unsentBeforeSwitch(pendingCommits).catch(() => 0);
      if (n) return setNote(t('team_unsent', { n }));
      if (r.owner) return setUseTarget('mine');
      setUseTarget(r);
    } catch (e) {
      setNote(joinError(e));
    } finally {
      setBusy('');
    }
  };

  const online = navigator.onLine;
  const roleLabel = (r: MemberRole) => t(`team_role_${r}`);
  const chip = (active: boolean) =>
    `flex-1 min-h-[40px] rounded-lg text-sm font-semibold transition-colors disabled:opacity-60 ${active ? 'bg-accent text-on-accent' : 'text-dim'}`;

  return (
    <section>
      <p className={sectionLabel}>{t('team_title')}</p>
      <div className="bg-surface rounded-2xl p-4 space-y-3">
        {!online ? (
          <p className="text-dim text-xs">{t('team_offline')}</p>
        ) : needsLogin ? (
          <>
            <p className="text-amber-300 text-xs leading-relaxed">{t('team_session_expired')}</p>
            <button type="button" onClick={onLogin} className="w-full min-h-[48px] rounded-xl bg-accent text-on-accent text-sm font-semibold active:opacity-80">
              {t('sign_in_google')}
            </button>
          </>
        ) : loading && !access ? (
          <p className="text-dim text-xs">{t('loading')}</p>
        ) : error ? (
          <>
            <p className="text-red-400 text-xs break-words">{error}</p>
            <button type="button" onClick={reload} className="w-full min-h-[44px] rounded-xl border border-muted text-fg2 text-sm font-semibold active:opacity-70">
              {t('try_again')}
            </button>
          </>
        ) : access?.owner ? (
          <>
            <p className="text-fg font-semibold">{t('team_dash_title')}</p>
            <TeamDashboard store={store} members={members} version={book} />
            <p className="text-fg font-semibold pt-3 border-t border-muted/60">{t('team_manage')}</p>
            <p className="text-fg2 text-sm">{t('team_mine', { name: root?.name ?? '' })}</p>
            <p className="text-dim text-xs leading-relaxed">{t('team_hint')}</p>
            <ul className="divide-y divide-muted/60">
              {members.map((m) => (
                <li key={m.id} className="py-2.5 space-y-2">
                  <div className="flex items-center gap-2">
                    <div className="flex-1 min-w-0">
                      <p className="text-fg text-sm font-semibold truncate">{m.name || m.email}</p>
                      {m.name && <p className="text-dim text-xs truncate">{m.email}</p>}
                    </div>
                    {m.role === 'owner' ? (
                      <span className="text-xs font-semibold text-accent">{roleLabel('owner')}</span>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => showLink(m.email)}
                          aria-label={t('team_link_btn')}
                          className="min-h-[36px] px-3 rounded-lg border border-muted text-fg2 text-xs font-semibold active:opacity-70"
                        >
                          🔗 {t('team_link_btn')}
                        </button>
                        <button type="button" disabled={!!busy} onClick={() => setRevoke(m)} className="min-h-[36px] px-3 rounded-lg border border-red-500/40 text-red-400 text-xs font-semibold disabled:opacity-50">
                          {t('team_revoke')}
                        </button>
                      </>
                    )}
                  </div>
                  {m.role !== 'owner' && (
                    <div className="bg-ink rounded-xl p-1 flex gap-1">
                      {ROLES.map((r) => (
                        <button
                          key={r}
                          type="button"
                          aria-pressed={m.role === r}
                          disabled={!!busy || m.role === r}
                          onClick={() => run(t('saving'), () => changeMemberRole(root!.id, m, r), `${m.email}: ${roleLabel(r)}`)}
                          className={chip(m.role === r)}
                        >
                          {roleLabel(r)}
                        </button>
                      ))}
                    </div>
                  )}
                </li>
              ))}
            </ul>
            <form
              className="space-y-2 pt-1"
              onSubmit={(e) => {
                e.preventDefault();
                const to = email.trim();
                if (!to) return;
                void run(t('saving'), async () => {
                  const url = inviteLink(root!, from);
                  await inviteMember(root!.id, to, role, t('team_invite_msg', { company, url }));
                  setEmail('');
                  setLinkFor({ email: to.toLowerCase(), url });
                }, t('team_invited', { email: to }));
              }}
            >
              <input
                type="email"
                inputMode="email"
                autoCapitalize="none"
                autoCorrect="off"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={t('team_invite_email')}
                className="w-full min-h-[48px] bg-ink rounded-xl px-3 text-fg text-base border border-muted focus:border-accent outline-none"
              />
              <div className="bg-ink rounded-xl p-1 flex gap-1">
                {ROLES.map((r) => (
                  <button key={r} type="button" aria-pressed={role === r} onClick={() => setRole(r)} className={chip(role === r)}>
                    {roleLabel(r)}
                  </button>
                ))}
              </div>
              <p className="text-dim text-xs">{t(`team_role_${role}_hint`)}</p>
              <button type="submit" disabled={!!busy || !email.trim()} className="w-full min-h-[48px] rounded-xl bg-accent text-on-accent text-sm font-semibold active:opacity-80 disabled:opacity-50">
                {t('team_invite')}
              </button>
            </form>
            {linkFor && (
              <div className="rounded-xl border border-accent/40 bg-ink p-3 space-y-2">
                <p className="text-fg text-sm font-semibold">{t('team_link_title', { email: linkFor.email })}</p>
                <p className="text-dim text-xs leading-relaxed">{t('team_link_hint')}</p>
                <input readOnly value={linkFor.url} onFocus={(e) => e.currentTarget.select()} className="w-full min-h-[40px] bg-surface rounded-lg px-2 text-fg2 text-xs border border-muted" />
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => copyText(linkFor.url).then(() => setNote(t('team_copied')), (e) => setNote(msg(e)))}
                    className="flex-1 min-h-[44px] rounded-xl bg-accent text-on-accent text-sm font-semibold active:opacity-80"
                  >
                    {t('team_copy_link')}
                  </button>
                  <button
                    type="button"
                    onClick={() => shareText(t('team_link_share_title', { company }), inviteText(linkFor), linkFor.url).then((r) => r === 'copied' && setNote(t('team_copied')), (e) => setNote(msg(e)))}
                    className="flex-1 min-h-[44px] rounded-xl border border-muted text-fg2 text-sm font-semibold active:opacity-70"
                  >
                    {t('team_share')}
                  </button>
                </div>
              </div>
            )}
            <p className="text-dim text-xs leading-relaxed">{t('team_note')}</p>
          </>
        ) : access ? (
          <>
            <p className="text-fg2 text-sm leading-relaxed">
              {t('team_using', { name: root?.name ?? '', owner: access.ownerName || access.ownerEmail || '?', role: roleLabel(access.canEdit ? 'writer' : 'reader') })}
            </p>
            <button type="button" disabled={!!busy} onClick={() => void askSwitch('mine')} className="w-full min-h-[44px] rounded-xl border border-muted text-fg2 text-sm font-semibold active:opacity-70 disabled:opacity-50">
              {t('team_use_mine')}
            </button>
          </>
        ) : null}

        {online && shared.length > 0 && (
          <div className="pt-2 border-t border-muted/60 space-y-2">
            <p className="text-fg font-semibold text-sm">{t('team_shared_title')}</p>
            {shared.map((r) => (
              <div key={r.id} className="flex items-center gap-2">
                <div className="flex-1 min-w-0">
                  <p className="text-fg text-sm font-semibold truncate">{r.name}</p>
                  <p className="text-dim text-xs truncate">
                    {t('team_shared_by', { owner: r.ownerName || r.ownerEmail || '?' })} · {roleLabel(r.canEdit ? 'writer' : 'reader')}
                  </p>
                </div>
                <button type="button" disabled={!!busy} onClick={() => void askSwitch(r)} className="min-h-[40px] px-4 rounded-xl bg-accent text-on-accent text-sm font-semibold active:opacity-80 disabled:opacity-50">
                  {t('team_use')}
                </button>
              </div>
            ))}
          </div>
        )}
        {online && !needsLogin && access && (
          <form
            className="pt-2 border-t border-muted/60 space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              void openLink();
            }}
          >
            <p className="text-fg font-semibold text-sm">{t('team_join_label')}</p>
            <input
              value={joinText}
              onChange={(e) => setJoinText(e.target.value)}
              placeholder={t('team_join_placeholder')}
              autoCapitalize="none"
              autoCorrect="off"
              className="w-full min-h-[44px] bg-ink rounded-xl px-3 text-fg text-sm border border-muted focus:border-accent outline-none"
            />
            <button type="submit" disabled={!!busy || !joinText.trim()} className="w-full min-h-[44px] rounded-xl border border-muted text-fg2 text-sm font-semibold active:opacity-70 disabled:opacity-50">
              {t('team_join_open')}
            </button>
          </form>
        )}
        {(busy || note) && <p className="text-dim text-xs leading-relaxed break-words">{busy || note}</p>}
      </div>

      <ConfirmDialog
        open={!!revoke}
        title={t('team_revoke_title')}
        message={t('team_revoke_desc', { email: revoke?.email ?? '' })}
        confirmLabel={t('team_revoke')}
        danger
        onConfirm={() => {
          const m = revoke!;
          setRevoke(null);
          void run(t('saving'), () => revokeMember(root!.id, m), t('team_revoked', { email: m.email }));
        }}
        onCancel={() => setRevoke(null)}
      />
      <ConfirmDialog
        open={!!useTarget}
        title={t(useTarget === 'mine' ? 'team_use_mine' : 'team_use_title')}
        message={
          useTarget && useTarget !== 'mine'
            ? t('team_use_desc', { name: useTarget.name, owner: useTarget.ownerName || useTarget.ownerEmail || '?' })
            : t('team_use_mine_desc')
        }
        confirmLabel={t(useTarget === 'mine' ? 'team_use_mine' : 'team_use')}
        onConfirm={() => {
          const target = useTarget;
          setUseTarget(null);
          void run(t('loading'), () => switchRoot(target === 'mine' ? null : target));
        }}
        onCancel={() => setUseTarget(null)}
      />
    </section>
  );
}
