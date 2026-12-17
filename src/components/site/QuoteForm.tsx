import { localSite, quoteEndpoint, useSiteContent } from "@/lib/content/site";
import { useState, useEffect, useRef } from "react";
import { toast } from "sonner";
import { CheckCircle2, Send } from "lucide-react";
import { quoteFields } from "../../../shared/content";

type Turnstile = {
  render: (target: HTMLElement, options: Record<string, unknown>) => string;
  reset: (id: string) => void;
  remove: (id: string) => void;
};
const turnstile = () => (window as Window & { turnstile?: Turnstile }).turnstile;

export function QuoteForm() {
  const cms = useSiteContent("QuoteForm");
  const [loading, setLoading] = useState(false);
  const [interactive, setInteractive] = useState(false);
  const [done, setDone] = useState(false);
  const [token, setToken] = useState("");
  const [message, setMessage] = useState("");
  const challengeRef = useRef<HTMLDivElement>(null);
  const widget = useRef<string | null>(null);
  const inFlight = useRef(false);
  const attempt = useRef<{ data: string; id: string } | null>(null);
  const siteKey = import.meta.env.VITE_TURNSTILE_SITE_KEY;

  const [bill, setBill] = useState("");
  const [need, setNeed] = useState("ho-gia-dinh");
  const [note, setNote] = useState("");

  useEffect(() => {
    setInteractive(true);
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
        `Đã tính toán từ công cụ:\n- Giải pháp đề xuất: Hệ ${typeText}\n- Công suất: ${sizeKwp} kWp (${panelCount} tấm pin 580Wp)\n- Chi phí dự kiến: ${costEstimate}`,
      );
    };

    window.addEventListener("solar-calculator-apply", handleApply);
    return () => {
      window.removeEventListener("solar-calculator-apply", handleApply);
    };
  }, []);

  useEffect(() => {
    if (localSite || !siteKey || !challengeRef.current) return;
    const render = () => {
      if (!widget.current && challengeRef.current) {
        widget.current =
          turnstile()?.render(challengeRef.current, {
            sitekey: siteKey,
            action: "quote-request",
            language: "vi",
            callback: (value: string) => setToken(value),
            "expired-callback": () => setToken(""),
            "error-callback": () => setToken(""),
          }) ?? null;
      }
    };
    if (turnstile()) render();
    let script = document.querySelector<HTMLScriptElement>("script[data-solarwin-turnstile]");
    if (!script) {
      script = document.createElement("script");
      script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      script.async = true;
      script.dataset.solarwinTurnstile = "true";
      document.head.append(script);
    }
    script.addEventListener("load", render);
    return () => {
      script.removeEventListener("load", render);
      if (widget.current) turnstile()?.remove(widget.current);
      widget.current = null;
    };
  }, [siteKey]);

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (inFlight.current || done) return;
    const form = e.currentTarget;
    const fd = new FormData(form);
    const data = Object.fromEntries(fd.entries());
    const result = quoteFields.safeParse(data);
    if (!result.success) {
      setMessage(result.error.issues[0].message);
      return;
    }
    if (!localSite && !token) {
      setMessage("Vui lòng hoàn thành xác minh hoặc liên hệ Solar Win qua hotline.");
      return;
    }
    const serialized = JSON.stringify(result.data);
    if (attempt.current?.data !== serialized)
      attempt.current = { data: serialized, id: crypto.randomUUID() };
    setMessage("");
    inFlight.current = true;
    setLoading(true);
    try {
      const response = await fetch(quoteEndpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...result.data,
          requestKey: attempt.current.id,
          challenge: localSite ? "solarwin-offline-challenge" : token,
        }),
        signal: AbortSignal.timeout(10_000),
      });
      const saved = await response.json().catch(() => ({}));
      if (!response.ok || !saved.id)
        throw new Error(saved.error || "Chưa gửi được yêu cầu. Vui lòng thử lại hoặc gọi hotline.");
      setDone(true);
      toast.success("Yêu cầu đã được lưu. Solar Win sẽ liên hệ để tư vấn.");
      form.reset();
      setBill("");
      setNeed("ho-gia-dinh");
      setNote("");
    } catch (error) {
      setMessage(
        error instanceof Error && error.name === "Error"
          ? error.message
          : "Chưa xác nhận được yêu cầu. Vui lòng gửi lại hoặc gọi hotline.",
      );
      if (widget.current) turnstile()?.reset(widget.current);
      setToken("");
    } finally {
      inFlight.current = false;
      setLoading(false);
    }
  };

  return (
    <section id="quote" className="py-20 lg:py-28 bg-background">
      <div className="container mx-auto px-4 lg:px-8">
        <div className="grid lg:grid-cols-5 gap-10 lg:gap-16 items-center">
          <div className="lg:col-span-2">
            <span className="text-sm font-semibold text-primary uppercase tracking-wider">
              {cms.text("text01", "Báo giá miễn phí")}
            </span>
            <h2 className="mt-3 text-3xl lg:text-5xl font-bold leading-tight">
              {cms.text("text02", "Tính toán ")}
              <span className="text-gradient-sun">{cms.text("text03", "giải pháp riêng")}</span>
              {cms.text("text04", " cho bạn")}
            </h2>
            <p className="mt-5 text-muted-foreground text-lg">
              {cms.text(
                "text05",
                "Để lại thông tin, đội ngũ kỹ sư Solar Win sẽ khảo sát, tư vấn miễn phí và gửi báo giá chi tiết trong vòng 24 giờ.",
              )}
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
            method="post"
            onSubmit={submit}
            className="lg:col-span-3 p-6 lg:p-10 rounded-3xl bg-card border border-border shadow-elevated space-y-4"
          >
            <div className="grid sm:grid-cols-2 gap-4">
              <Field
                label={cms.text("label01", "Họ và tên *")}
                name="name"
                placeholder={cms.text("placeholder01", "Nguyễn Văn A")}
              />
              <Field
                label={cms.text("label02", "Số điện thoại *")}
                name="phone"
                type="tel"
                placeholder={cms.text("placeholder02", "0868 888 826")}
              />
              <Field
                label={cms.text("label03", "Địa chỉ lắp đặt *")}
                name="address"
                placeholder={cms.text("placeholder03", "Phường, Thành phố Vinh")}
                className="sm:col-span-2"
              />
              <Field
                label={cms.text("label04", "Tiền điện hàng tháng")}
                name="bill"
                placeholder={cms.text("placeholder04", "VD: 2.000.000đ")}
                value={bill}
                onChange={(e) => setBill(e.target.value)}
              />
              <div>
                <label className="block text-sm font-semibold mb-2">
                  {cms.text("text06", "Nhu cầu lắp đặt")}
                </label>
                <select
                  name="need"
                  value={need}
                  onChange={(e) => setNeed(e.target.value)}
                  className="w-full h-12 px-4 rounded-xl border border-border bg-background focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none transition"
                >
                  <option value="ho-gia-dinh">{cms.text("text07", "Hộ gia đình")}</option>
                  <option value="doanh-nghiep">
                    {cms.text("text08", "Doanh nghiệp / Nhà xưởng")}
                  </option>
                  <option value="pin-luu-tru">{cms.text("text09", "Pin lưu trữ / Hybrid")}</option>
                  <option value="tram-sac">{cms.text("text10", "Trạm sạc xe điện")}</option>
                  <option value="bao-tri">{cms.text("text11", "Bảo trì hệ thống")}</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-sm font-semibold mb-2">
                {cms.text("text12", "Lời nhắn / Yêu cầu thêm")}
              </label>
              <textarea
                name="note"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={cms.text(
                  "placeholder05",
                  "Nhập thêm ghi chú hoặc yêu cầu cụ thể của bạn...",
                )}
                className="w-full h-24 p-4 rounded-xl border border-border bg-background focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none transition resize-none text-sm"
              />
            </div>

            {!localSite && siteKey && <div ref={challengeRef} />}
            {message && (
              <p role="alert" className="text-sm text-primary">
                {message}
              </p>
            )}
            <button
              type="submit"
              disabled={!interactive || loading || done}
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
                  {cms.text("text13", "Gửi yêu cầu báo giá ")}
                  <Send className="w-4 h-4" />
                </>
              )}
            </button>
            <p className="text-xs text-center text-muted-foreground pt-1">
              {cms.text(
                "text14",
                "Bằng việc gửi, bạn đồng ý cho Solar Win liên hệ tư vấn về dịch vụ.",
              )}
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
