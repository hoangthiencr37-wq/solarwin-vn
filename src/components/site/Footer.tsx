import { useSiteContent } from "@/lib/content/site";
import logoRed from "@/assets/real/logo.jpg";
import { Phone, Mail, MapPin } from "lucide-react";

export function Footer() {
  const cms = useSiteContent("Footer");
  return (
    <footer className="bg-charcoal text-charcoal-foreground pt-16 pb-8">
      <div className="container mx-auto px-4 lg:px-8">
        <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-10">
          <div>
            <div className="flex items-center gap-3">
              <img
                src={logoRed}
                alt="Solar Win logo"
                className="w-10 h-10 object-contain rounded-md"
              />
              <div>
                <div className="font-bold text-lg">
                  {cms.text("text01", "Solar")}
                  <span className="text-solar">{cms.text("text02", "Win")}</span>
                </div>
                <div className="text-xs text-white/60">
                  {cms.text("text03", "Dựng xây tổ ấm Việt")}
                </div>
              </div>
            </div>
            <p className="mt-4 text-sm text-white/70">
              {cms.text(
                "text04",
                "Solar Win – Chuyên tư vấn, thiết kế và thi công điện năng lượng mặt trời tại Nghệ An và các tỉnh lân cận.",
              )}
            </p>
          </div>

          <div>
            <h4 className="font-bold mb-4 text-solar">{cms.text("text05", "Dịch vụ")}</h4>
            <ul className="space-y-2 text-sm text-white/70">
              <li>
                <a href="#services" className="hover:text-solar">
                  {cms.text("text06", "Điện mặt trời hộ gia đình")}
                </a>
              </li>
              <li>
                <a href="#services" className="hover:text-solar">
                  {cms.text("text07", "Điện mặt trời doanh nghiệp")}
                </a>
              </li>
              <li>
                <a href="#services" className="hover:text-solar">
                  {cms.text("text08", "Pin lưu trữ – Hybrid")}
                </a>
              </li>
              <li>
                <a href="#services" className="hover:text-solar">
                  {cms.text("text09", "Trạm sạc xe điện")}
                </a>
              </li>
              <li>
                <a href="#services" className="hover:text-solar">
                  {cms.text("text10", "Bảo trì & nâng cấp")}
                </a>
              </li>
            </ul>
          </div>

          <div>
            <h4 className="font-bold mb-4 text-solar">{cms.text("text11", "Liên kết")}</h4>
            <ul className="space-y-2 text-sm text-white/70">
              <li>
                <a href="#about" className="hover:text-solar">
                  {cms.text("text12", "Giới thiệu")}
                </a>
              </li>
              <li>
                <a href="#projects" className="hover:text-solar">
                  {cms.text("text13", "Dự án")}
                </a>
              </li>
              <li>
                <a href="#why" className="hover:text-solar">
                  {cms.text("text14", "Tại sao chọn")}
                </a>
              </li>
              <li>
                <a href="#testimonials" className="hover:text-solar">
                  {cms.text("text15", "Đánh giá")}
                </a>
              </li>
              <li>
                <a href="/#quote" className="hover:text-solar">
                  {cms.text("text16", "Báo giá")}
                </a>
              </li>
            </ul>
          </div>

          <div>
            <h4 className="font-bold mb-4 text-solar">{cms.text("text17", "Liên hệ")}</h4>
            <ul className="space-y-3 text-sm text-white/70">
              <li className="flex items-start gap-2">
                <Phone className="w-4 h-4 mt-0.5 text-solar" />{" "}
                <a
                  href={cms.contact("phonePrimary", "0868888826", "tel:")}
                  className="hover:text-solar"
                >
                  {cms.contact("phonePrimaryLabel", "0868 888 826")}
                </a>
              </li>
              <li className="flex items-start gap-2">
                <Phone className="w-4 h-4 mt-0.5 text-solar" />{" "}
                <a
                  href={cms.contact("phoneSecondary", "0972545686", "tel:")}
                  className="hover:text-solar"
                >
                  {cms.contact("phoneSecondaryLabel", "0972 545 686")}
                </a>
              </li>
              <li className="flex items-start gap-2">
                <Mail className="w-4 h-4 mt-0.5 text-solar" />{" "}
                <a
                  href={cms.contact("email", "info@solarwin.vn", "mailto:")}
                  className="hover:text-solar"
                >
                  {cms.contact("email", "info@solarwin.vn")}
                </a>
              </li>
              <li className="flex items-start gap-2">
                <MapPin className="w-4 h-4 mt-0.5 text-solar" />
                {cms.text("text18", " Đường/72m Vòng xuyến, Vinh Hưng, Nghệ An 43000, Việt Nam")}
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-12 pt-6 border-t border-white/10 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-white/50">
          <div>
            © {new Date().getFullYear()}
            {cms.text("text19", " Solar Win. Tất cả quyền được bảo lưu.")}
          </div>
          <div>{cms.text("text20", "Điện mặt trời Nghệ An · Inverter Hybrid · Pin lưu trữ")}</div>
        </div>
      </div>
    </footer>
  );
}
