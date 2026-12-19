import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { type JsonStore, type Member, formatVnd, teamDashboard, teamPeriod, todayVn, userKey } from 'docvault-core';

type Period = 'month' | 'prev' | 'year' | 'all';
const PERIODS: Period[] = ['month', 'prev', 'year', 'all'];
/** Hoạt động gần đây: mặc định chỉ vài dòng mới nhất, bấm để xem hết */
const RECENT_SHOWN = 3;
const RECENT_MAX = 50;

const fmtAt = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });
};

/** Dashboard phân quyền (chủ sổ): số người theo quyền, mỗi người nhập bao nhiêu khoản / thu / chi, hoạt động gần đây. */
export function TeamDashboard({ store, members, version }: { store: JsonStore | null; members: Member[]; version: unknown }) {
  const { t } = useTranslation();
  const [period, setPeriod] = useState<Period>('month');
  const [recentOpen, setRecentOpen] = useState(false);
  const d = useMemo(() => (store ? teamDashboard(store, { ...teamPeriod(period, todayVn()), recent: recentOpen ? RECENT_MAX : RECENT_SHOWN }) : null), [store, period, version, recentOpen]);
  if (!store || !d) return <p className="text-dim text-xs">{t('team_dash_no_book')}</p>;

  const stats = new Map(d.users.map((u) => [u.user, u]));
  const known = new Set(members.map((m) => m.email));
  const rows = [
    ...members.map((m) => ({ key: m.id, title: m.name || m.email, sub: m.name ? m.email : '', role: t(`team_role_${m.role}`), s: stats.get(m.email), dim: false })),
    ...d.users
      .filter((u) => !known.has(u.user))
      .map((u) => ({ key: `u:${u.user}`, title: u.user || t('team_dash_unknown'), sub: '', role: u.user ? t('team_dash_gone') : '—', s: u, dim: true })),
  ];
  const nameOf = (u: string) => {
    const k = userKey(u);
    const m = members.find((x) => x.email === k);
    return k ? m?.name || k : t('team_dash_unknown');
  };
  const n = (role: Member['role']) => members.filter((m) => m.role === role).length;
  const tile = (value: React.ReactNode, label: string) => (
    <div className="bg-ink rounded-xl p-3">
      <p className="text-fg text-xl font-bold tabular-nums leading-tight">{value}</p>
      <p className="text-dim text-xs mt-0.5">{label}</p>
    </div>
  );

  return (
    <div className="space-y-3">
      <div className="bg-ink rounded-xl p-1 flex gap-1">
        {PERIODS.map((p) => (
          <button
            key={p}
            type="button"
            aria-pressed={period === p}
            onClick={() => setPeriod(p)}
            className={`flex-1 min-h-[36px] rounded-lg text-xs font-semibold transition-colors ${period === p ? 'bg-accent text-on-accent' : 'text-dim'}`}
          >
            {t(`team_dash_${p}`)}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2">
        {tile(members.length, t('team_dash_people'))}
        {tile(d.total.entries, t('team_dash_entries'))}
        {tile(n('writer'), t('team_role_writer'))}
        {tile(n('reader'), t('team_role_reader'))}
      </div>
      <ul className="space-y-2">
        {rows.map((r) => (
          <li key={r.key} className={`bg-ink rounded-xl p-3 ${r.dim ? 'opacity-70' : ''}`}>
            <div className="flex items-start gap-2">
              <div className="flex-1 min-w-0">
                <p className="text-fg text-sm font-semibold truncate">{r.title}</p>
                {r.sub && <p className="text-dim text-xs truncate">{r.sub}</p>}
              </div>
              <span className="text-xs font-semibold text-accent shrink-0">{r.role}</span>
            </div>
            <div className="grid grid-cols-3 gap-2 mt-2 text-xs">
              <div>
                <p className="text-dim">{t('team_dash_entries_short')}</p>
                <p className="text-fg font-semibold tabular-nums">{r.s?.entries ?? 0}</p>
              </div>
              <div>
                <p className="text-dim">{t('cash_in')}</p>
                <p className="text-accent font-semibold tabular-nums">{formatVnd(r.s?.thu ?? 0)}</p>
              </div>
              <div>
                <p className="text-dim">{t('cash_out')}</p>
                <p className="text-red-400 font-semibold tabular-nums">{formatVnd(r.s?.chi ?? 0)}</p>
              </div>
            </div>
            <p className="text-dim text-[11px] mt-1.5">
              {t('team_dash_last')}: {r.s?.lastAt ? fmtAt(r.s.lastAt) : t('team_dash_never')}
            </p>
          </li>
        ))}
      </ul>
      {rows.some((r) => r.key === 'u:') && <p className="text-dim text-[11px] leading-relaxed">{t('team_dash_unknown_hint')}</p>}
      <div>
        <p className="text-fg font-semibold text-sm mb-1.5">{t('team_dash_recent')}</p>
        {d.recent.length ? (
          <ul className="divide-y divide-muted/60">
            {d.recent.map((l, i) => (
              <li key={`${l.at}-${i}`} className="py-2 text-xs">
                <p className="text-dim">
                  {fmtAt(l.at)} · <span className="text-fg2 font-semibold">{nameOf(l.user)}</span>
                </p>
                <p className="text-fg break-words">
                  <b>{l.action}</b> {l.detail}
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-dim text-xs">{t('team_dash_no_activity')}</p>
        )}
        {d.recentTotal > RECENT_SHOWN && (
          <button type="button" onClick={() => setRecentOpen((o) => !o)} className="w-full min-h-[40px] mt-1 rounded-xl border border-muted text-fg2 text-xs font-semibold active:opacity-70">
            {recentOpen ? t('team_dash_less') : t('team_dash_more', { n: Math.min(d.recentTotal, RECENT_MAX) - RECENT_SHOWN })}
          </button>
        )}
      </div>
    </div>
  );
}
