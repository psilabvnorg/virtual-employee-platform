// Bộ mẫu biểu: mỗi báo cáo là một file JSON (mã chỉ tiêu, tên, cách tính). Engine chỉ đọc mẫu và tính.
// Khi Bộ Tài chính đổi mẫu: thêm thư mục mới (vd. tt133-v2/) và đăng ký ở TEMPLATE_SETS — không sửa engine.
import type { Regime } from '../chart.ts';
import tt133B01 from './tt133/B01a-DNN.json' with { type: 'json' };
import tt133B02 from './tt133/B02-DNN.json' with { type: 'json' };
import tt133B03 from './tt133/B03-DNN.json' with { type: 'json' };
import tt133B09 from './tt133/B09-DNN.json' with { type: 'json' };
import tt133F01 from './tt133/F01-DNN.json' with { type: 'json' };
import tt132B01 from './tt132/B01-DNSN.json' with { type: 'json' };
import tt132B02 from './tt132/B02-DNSN.json' with { type: 'json' };
import tt132B03 from './tt132/B03-DNSN.json' with { type: 'json' };
import tt132B09 from './tt132/B09-DNSN.json' with { type: 'json' };
import tt132F01 from './tt132/F01-DNSN.json' with { type: 'json' };

export type ReportKind = 'balance' | 'income' | 'cashflow' | 'trial' | 'notes';

export interface TemplateRow {
  code?: string;
  label: string;
  expr?: string;
  heading?: boolean;
  bold?: boolean;
  italic?: boolean;
  total?: boolean;
  hidden?: boolean;
}

export interface ReportTemplate {
  id: string;
  title: string;
  subtitle?: string;
  kind: ReportKind;
  /** Bảng cân đối giữa năm: dồn số dư TK loại 5–9 vào 4212 */
  virtualClose?: boolean;
  /** false = không phải nộp (vẫn lập để quản trị) */
  submit?: boolean;
  submitNote?: string;
  columns: { id: string; label: string }[];
  rows: TemplateRow[];
  checks: { label: string; left: string; right: string }[];
  sections?: { title: string; text?: string; table?: string }[];
}

export interface TemplateSet {
  id: string;
  regime: Regime;
  label: string;
  /** Ghi chú hiện trên trang Báo cáo */
  note?: string;
  reports: Record<ReportKind, ReportTemplate>;
}

const t = (x: unknown) => x as ReportTemplate;

export const TEMPLATE_SETS: Readonly<Record<string, TemplateSet>> = {
  tt133: {
    id: 'tt133',
    regime: 'tt133',
    label: 'TT 133/2016 — DN nhỏ và vừa',
    reports: { balance: t(tt133B01), income: t(tt133B02), cashflow: t(tt133B03), trial: t(tt133F01), notes: t(tt133B09) },
  },
  tt132: {
    id: 'tt132',
    regime: 'tt132',
    label: 'TT 132/2018 — DN siêu nhỏ',
    note: 'Bộ mẫu -DNSN cần kế toán xác nhận chỉ tiêu theo quy định hiện hành.',
    reports: { balance: t(tt132B01), income: t(tt132B02), cashflow: t(tt132B03), trial: t(tt132F01), notes: t(tt132B09) },
  },
};

/** Bộ mẫu theo cấu hình công ty (templateSet), mặc định theo chế độ kế toán. */
export function templateSetFor(company: { regime: Regime; templateSet?: string }): TemplateSet {
  return (company.templateSet && TEMPLATE_SETS[company.templateSet]) || TEMPLATE_SETS[company.regime] || TEMPLATE_SETS.tt133;
}
