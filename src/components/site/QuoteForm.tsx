import { useState, useEffect } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { CheckCircle2, Send } from "lucide-react";

const schema = z.object({
  name: z.string().trim().min(2, "Vui lòng nhập họ tên").max(80),
  phone: z
    .string()
    .trim()
    .regex(/^[0-9+\s().-]{8,15}$/, "Số điện thoại không hợp lệ"),
  address: z.string().trim().min(3, "Vui lòng nhập địa chỉ").max(200),
  bill: z.string().trim().max(50).optional(),
  need: z.string().trim().max(50),
  note: z.string().trim().max(1000).optional(),
});

export function QuoteForm() {
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);

  const [bill, setBill] = useState("");
  const [need, setNeed] = useState("ho-gia-dinh");
  const [note, setNote] = useState("");

  useEffect(() => {
    const handleApply = (e: Event) => {
      const customEvent = e as CustomEvent;
      const {
        bill: calculatedBill,
        customerType,
        systemType,
        sizeKwp,
        panelCount,
        costEstimate,
      } = customEvent.detail;

      setBill(calculatedBill.toLocaleString("vi-VN") + " đ");

      if (customerType === "business") {
        setNeed("doanh-nghiep");
      } else if (systemType === "hybrid") {
        setNeed("pin-luu-tru");
      } else {
        setNeed("ho-gia-dinh");
      }

      const typeText = systemType === "hybrid" ? "Hybrid (có lưu trữ)" : "Hòa lưới (không lưu trữ)";
      setNote(
        `Đã tính toán từ công cụ:\n- Giải pháp đề xuất: Hệ ${typeText}\n- Công suất: ${sizeKwp} kWp (${panelCount} tấm pin 580Wp)\n- Chi phí dự kiến: ${costEstimate}`
      );
    };

    window.addEventListener("solar-calculator-apply", handleApply);
    return () => {
      window.removeEventListener("solar-calculator-apply", handleApply);
    };
  }, []);

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const data = Object.fromEntries(fd.entries());
    const result = schema.safeParse(data);
    if (!result.success) {
      toast.error(result.error.issues[0].message);
      return;
    }
    setLoading(true);
    setTimeout(() => {
      setLoading(false);
      setDone(true);
      toast.success("Đã gửi yêu cầu! Solar Win sẽ liên hệ trong 15 phút.");
      (e.target as HTMLFormElement).reset();
      setBill("");
      setNeed("ho-gia-dinh");
      setNote("");
    }, 900);
  };

  return (
    <section id="quote" className="py-20 lg:py-28 bg-background">
      <div className="container mx-auto px-4 lg:px-8">
        <div className="grid lg:grid-cols-5 gap-10 lg:gap-16 items-center">
          <div className="lg:col-span-2">
            <span className="text-sm font-semibold text-primary uppercase tracking-wider">
              Báo giá miễn phí
            </span>
            <h2 className="mt-3 text-3xl lg:text-5xl font-bold leading-tight">
              Tính toán <span className="text-gradient-sun">giải pháp riêng</span> cho bạn
            </h2>
            <p className="mt-5 text-muted-foreground text-lg">
              Để lại thông tin, đội ngũ kỹ sư Solar Win sẽ khảo sát, tư vấn miễn phí và gửi báo giá
              chi tiết trong vòng 24 giờ.
            </p>
            <ul className="mt-6 space-y-3">
              {[
                "Khảo sát miễn phí tận nơi",
                "Tư vấn giải pháp tối ưu chi phí",
                "Báo giá minh bạch, không phát sinh",
                "Hỗ trợ vay vốn 0% lãi suất",
              ].map((x) => (
                <li key={x} className="flex items-center gap-3">
                  <CheckCircle2 className="w-5 h-5 text-primary flex-shrink-0" />
                  <span className="font-medium">{x}</span>
                </li>
              ))}
            </ul>
          </div>

          <form
            onSubmit={submit}
            className="lg:col-span-3 p-6 lg:p-10 rounded-3xl bg-card border border-border shadow-elevated space-y-4"
          >
            <div className="grid sm:grid-cols-2 gap-4">
              <Field label="Họ và tên *" name="name" placeholder="Nguyễn Văn A" />
              <Field label="Số điện thoại *" name="phone" type="tel" placeholder="0868 888 826" />
              <Field
                label="Địa chỉ lắp đặt *"
                name="address"
                placeholder="Phường, Thành phố Vinh"
                className="sm:col-span-2"
              />
              <Field
                label="Tiền điện hàng tháng"
                name="bill"
                placeholder="VD: 2.000.000đ"
                value={bill}
                onChange={(e) => setBill(e.target.value)}
              />
              <div>
                <label className="block text-sm font-semibold mb-2">Nhu cầu lắp đặt</label>
                <select
                  name="need"
                  value={need}
                  onChange={(e) => setNeed(e.target.value)}
                  className="w-full h-12 px-4 rounded-xl border border-border bg-background focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none transition"
                >
                  <option value="ho-gia-dinh">Hộ gia đình</option>
                  <option value="doanh-nghiep">Doanh nghiệp / Nhà xưởng</option>
                  <option value="pin-luu-tru">Pin lưu trữ / Hybrid</option>
                  <option value="tram-sac">Trạm sạc xe điện</option>
                  <option value="bao-tri">Bảo trì hệ thống</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-sm font-semibold mb-2">Lời nhắn / Yêu cầu thêm</label>
              <textarea
                name="note"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Nhập thêm ghi chú hoặc yêu cầu cụ thể của bạn..."
                className="w-full h-24 p-4 rounded-xl border border-border bg-background focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none transition resize-none text-sm"
              />
            </div>

            <button
              type="submit"
              disabled={loading || done}
              className="w-full h-14 rounded-full bg-gradient-primary text-primary-foreground font-bold shadow-glow hover:scale-[1.02] disabled:opacity-70 disabled:cursor-not-allowed transition-transform flex items-center justify-center gap-2 cursor-pointer"
            >
              {done ? (
                <>
                  <CheckCircle2 className="w-5 h-5" /> Đã gửi thành công
                </>
              ) : loading ? (
                "Đang gửi..."
              ) : (
                <>
                  Gửi yêu cầu báo giá <Send className="w-4 h-4" />
                </>
              )}
            </button>
            <p className="text-xs text-center text-muted-foreground pt-1">
              Bằng việc gửi, bạn đồng ý cho Solar Win liên hệ tư vấn về dịch vụ.
            </p>
          </form>
        </div>
      </div>
    </section>
  );
}

function Field({
  label,
  name,
  type = "text",
  placeholder,
  className = "",
  value,
  onChange,
}: {
  label: string;
  name: string;
  type?: string;
  placeholder?: string;
  className?: string;
  value?: string;
  onChange?: (e: React.ChangeEvent<HTMLInputElement>) => void;
}) {
  return (
    <div className={className}>
      <label className="block text-sm font-semibold mb-2">{label}</label>
      <input
        name={name}
        type={type}
        placeholder={placeholder}
        value={value}
        onChange={onChange}
        className="w-full h-12 px-4 rounded-xl border border-border bg-background focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none transition"
      />
    </div>
  );
}
