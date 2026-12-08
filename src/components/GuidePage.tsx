import type { ReactNode } from "react";
import { BookOpen, Calculator, Factory, FileSignature, HelpCircle, Megaphone, Smartphone, type LucideIcon } from "lucide-react";
import { useAppStore } from "../store/useAppStore";
import type { ModuleId } from "../data/modules";

// Trang "Hướng dẫn sử dụng" (#/huong-dan): ngắn gọn, mỗi mục vài bước — cho người dùng mới, không cần biết kế toán.

function Section({ id, icon: Icon, title, open, children }: { id: string; icon: LucideIcon; title: string; open?: ModuleId; children: ReactNode }) {
  const openModule = useAppStore((s) => s.openModule);
  return (
    <section id={id} className="bg-white rounded-xl border border-black/10 p-6 scroll-mt-4">
      <div className="flex items-center gap-3 mb-3">
        <span className="w-9 h-9 rounded-lg bg-accent/15 text-accent flex items-center justify-center shrink-0">
          <Icon size={18} />
        </span>
        <h2 className="text-lg font-semibold tracking-tight flex-1">{title}</h2>
        {open && (
          <button onClick={() => openModule(open)} className="text-[12px] font-medium px-3 py-1.5 rounded-md bg-ink text-white hover:opacity-90">
            Mở {title} →
          </button>
        )}
      </div>
      <div className="text-[14px] leading-relaxed text-black/75 space-y-2 guide-body">{children}</div>
    </section>
  );
}

const Steps = ({ items }: { items: ReactNode[] }) => (
  <ol className="list-decimal pl-5 space-y-1.5">
    {items.map((x, i) => (
      <li key={i}>{x}</li>
    ))}
  </ol>
);

const Tip = ({ children }: { children: ReactNode }) => (
  <p className="text-[13px] bg-accent/10 border-l-2 border-accent rounded-r px-3 py-2 text-black/70">💡 {children}</p>
);

const TOC: [string, string][] = [
  ["bat-dau", "Bắt đầu"],
  ["hop-dong", "Hợp đồng online"],
  ["ke-toan", "Kế toán — thu chi"],
  ["dien-thoai", "App điện thoại"],
  ["san-xuat", "Quản lý sản xuất"],
  ["sales", "Sales & Marketing"],
  ["hoi-dap", "Câu hỏi thường gặp"],
];

export default function GuidePage() {
  return (
    <div className="absolute inset-0 overflow-y-auto thin-scroll bg-bg">
      <div className="max-w-5xl mx-auto px-6 py-8 flex gap-8">
        <nav className="hidden lg:block w-48 shrink-0 sticky top-8 self-start text-[13px]">
          <div className="text-[10px] tracking-[0.22em] text-black/40 font-mono mb-2">MỤC LỤC</div>
          {TOC.map(([id, label]) => (
            <button
              key={id}
              onClick={() => document.getElementById(id)?.scrollIntoView({ behavior: "smooth" })}
              className="block w-full text-left py-1.5 text-black/60 hover:text-black"
            >
              {label}
            </button>
          ))}
        </nav>

        <div className="flex-1 min-w-0 space-y-5">
          <header className="mb-2">
            <div className="text-[10px] tracking-[0.22em] text-black/40 font-mono">QUẢN TRỊ DOANH NGHIỆP</div>
            <h1 className="text-2xl font-semibold tracking-tight mt-1">Hướng dẫn sử dụng</h1>
            <p className="text-[14px] text-black/60 mt-1">
              Một nơi để làm hợp đồng, ghi thu chi và quản lý sản phẩm. Mọi dữ liệu nằm trên Google Drive của chính bạn.
            </p>
          </header>

          <Section id="bat-dau" icon={BookOpen} title="Bắt đầu">
            <Steps
              items={[
                <>Chọn một mục ở menu bên trái (hoặc bấm vào khối trên sơ đồ) để mở.</>,
                <>
                  Lần đầu, vào <b>Thiết lập</b> (cuối menu trái), bấm <b>Đăng nhập với Google</b> bằng tài khoản Google của
                  công ty. App tự tạo thư mục <b>PSI_DOCS</b> trên Drive để lưu mọi thứ; thu chi, kế toán và sản xuất tự đồng
                  bộ lên đó.
                </>,
                <>
                  Chưa muốn đăng nhập? Kế toán và Quản lý sản xuất có chế độ <b>dùng thử</b>, lưu tạm trong trình duyệt. Kết
                  nối Drive sau cũng được: các khoản đã ghi khi dùng thử được tự chép lên Drive.
                </>,
              ]}
            />
            <Tip>Khi đang mở một mục, menu trái thu gọn thành dải icon — rê chuột vào để mở rộng.</Tip>
          </Section>

          <Section id="hop-dong" icon={FileSignature} title="Hợp đồng online" open="contracts">
            <Steps
              items={[
                <>Chọn một <b>mẫu hợp đồng</b> (lao động, dịch vụ, mua bán…).</>,
                <>Điền thông tin các bên, nội dung, giá trị — xem trước ngay bên cạnh.</>,
                <>
                  Bấm <b>Tải PDF</b> để tải về, hoặc <b>Lưu PDF lên Drive</b>. File được xếp vào{" "}
                  <code>PSI_DOCS/Hop_dong_va_hoa_don/&lt;năm&gt;/&lt;quý&gt;</code>.
                </>,
                <>
                  Có giấy tờ giấy? Dùng <b>Lưu tài liệu</b> (trong Hợp đồng online): chọn ảnh / PDF, đặt tên gợi nhớ, gắn tag rồi lưu.
                </>,
              ]}
            />
          </Section>

          <Section id="ke-toan" icon={Calculator} title="Kế toán" open="accounting">
            <p>
              Mặc định là <b>chế độ đơn giản</b>: chỉ cần ghi mỗi khoản thu, khoản chi kèm ảnh chứng từ.
            </p>
            <Steps
              items={[
                <>
                  Bấm <b>＋ Thu</b> hoặc <b>＋ Chi</b>.
                </>,
                <>Chọn / chụp ảnh hoá đơn, biên lai (nhiều trang được ghép thành 1 PDF).</>,
                <>
                  Chọn <b>loại</b> (mua hàng có hoá đơn, trả lương, chi khác…), nhập <b>số tiền đã gồm VAT</b> và{" "}
                  <b>nội dung</b>, chọn chuyển khoản hay tiền mặt.
                </>,
                <>
                  Bấm <b>Lưu</b>. App làm 3 việc: lưu chứng từ vào hồ sơ, ghi một dòng vào <b>Nhật ký thu chi</b> (kèm link
                  “Mở hồ sơ”), và hạch toán vào sổ.
                </>,
              ]}
            />
            <Tip>
              Thuế GTGT mặc định (10% hoặc 8%) đặt một lần ở <b>Kế toán → Thiết lập</b>. Khoản có hoá đơn sẽ tự tách tiền
              hàng và tiền thuế.
            </Tip>
            <p>
              Sổ là file Google Sheets <code>PSI_DOCS/So_thu_chi</code> — mở được bằng Excel, chia sẻ được cho giám đốc / kế
              toán. Cần báo cáo tài chính, tờ khai thuế? Vào <b>Thiết lập → Chế độ sử dụng → Kế toán đầy đủ</b>; dữ liệu
              đã ghi dùng tiếp, không phải nhập lại.
            </p>
          </Section>

          <Section id="dien-thoai" icon={Smartphone} title="App điện thoại (Doc Vault)">
            <Steps
              items={[
                <>Cài app Doc Vault, đăng nhập <b>cùng tài khoản Google</b> với web.</>,
                <>
                  Tab <b>Thu chi</b>: bấm ＋ Thu / ＋ Chi, chụp hoá đơn, nhập số tiền — ghi thẳng vào cùng file{" "}
                  <code>So_thu_chi</code>, web thấy ngay.
                </>,
                <>Mất mạng vẫn nhập được: khoản mới hiện “chưa đồng bộ” và tự gửi khi có mạng lại.</>,
                <>Tab Ảnh → PDF / Chụp: chụp giấy tờ thành PDF và lưu vào PSI_DOCS như trên web.</>,
              ]}
            />
          </Section>

          <Section id="san-xuat" icon={Factory} title="Quản lý sản xuất" open="production">
            <Steps
              items={[
                <>Danh sách sản phẩm (sạc xe, xe điện, pin…) — bấm vào một sản phẩm để xem chi tiết.</>,
                <>
                  Mục <b>BOM</b>: linh kiện, số lượng, nhà cung cấp, lead time, giá — tự tính giá vốn; <b>Xuất Excel</b> khi
                  cần gửi đi.
                </>,
                <>
                  <b>Bản vẽ / tài liệu</b>: tải file lên, lưu vào <code>PSI_DOCS/San_xuat/&lt;mã SP&gt;</code>.
                </>,
                <>
                  Trang <b>Nhà cung cấp</b>: thông tin liên hệ và các linh kiện mỗi nhà cung cấp đang giao.
                </>,
              ]}
            />
            <Tip>Lần đầu mở có sẵn dữ liệu mẫu để xem thử — sửa hoặc xoá thoải mái.</Tip>
          </Section>

          <Section id="sales" icon={Megaphone} title="Sales & Marketing">
            <p>Đang phát triển: quản lý khách hàng tiềm năng, báo giá, chiến dịch. Hợp đồng chốt sẽ chuyển sang Hợp đồng online, doanh thu vào Kế toán.</p>
          </Section>

          <Section id="hoi-dap" icon={HelpCircle} title="Câu hỏi thường gặp">
            <dl className="space-y-3">
              <div>
                <dt className="font-semibold text-black/85">Dữ liệu của tôi nằm ở đâu?</dt>
                <dd>Trên Google Drive của tài khoản bạn đăng nhập, trong thư mục PSI_DOCS. App không giữ bản sao trên máy chủ.</dd>
              </div>
              <div>
                <dt className="font-semibold text-black/85">Người khác trong công ty xem được không?</dt>
                <dd>Chia sẻ thư mục PSI_DOCS (hoặc file So_thu_chi) trên Google Drive như mọi file khác.</dd>
              </div>
              <div>
                <dt className="font-semibold text-black/85">Đang dùng thử, muốn chuyển sang Google Drive?</dt>
                <dd>Vào Thiết lập và đăng nhập Google: sổ tự chuyển lên Drive, các khoản đã ghi khi dùng thử được chép sang.</dd>
              </div>
              <div>
                <dt className="font-semibold text-black/85">Lỡ nhập sai một khoản?</dt>
                <dd>Bật chế độ kế toán đầy đủ để sửa / xoá ở trang Hoá đơn hoặc Thu chi khác, hoặc nhờ kế toán sửa.</dd>
              </div>
            </dl>
          </Section>
        </div>
      </div>
    </div>
  );
}
