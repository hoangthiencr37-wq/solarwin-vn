import { useSiteContent } from "@/lib/content/site";
import { useState, useEffect } from "react";
import {
  Coins,
  Sun,
  Layout,
  TrendingUp,
  HelpCircle,
  ArrowRight,
  Sparkles,
  Zap,
  CheckCircle,
} from "lucide-react";
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from "recharts";

export function SolarCalculator() {
  const cms = useSiteContent("SolarCalculator");
  const [isMounted, setIsMounted] = useState(false);
  const [customerType, setCustomerType] = useState<"household" | "business">("household");
  const [monthlyBill, setMonthlyBill] = useState(3000000);
  const [systemType, setSystemType] = useState<"hybrid" | "grid">("hybrid");

  useEffect(() => {
    setIsMounted(true);
  }, []);

  // Update default bills when switching customer type
  useEffect(() => {
    if (customerType === "business") {
      setMonthlyBill(30000000);
    } else {
      setMonthlyBill(3000000);
    }
  }, [customerType]);

  // Dynamic parameters based on inputs
  const pricePerKwh = customerType === "household" ? 2700 : 2200;
  const monthlyConsumptionKwh = monthlyBill / pricePerKwh;
  const sunshineHoursPerDay = 3.8; // Nghệ An average
  const generationPerKwpPerMonth = sunshineHoursPerDay * 30; // ~114 kWh

  // Households / Business target to offset ~80% of electricity bill
  const offsetRatio = 0.8;
  const rawSizeKwp = (monthlyConsumptionKwh * offsetRatio) / generationPerKwpPerMonth;
  const recommendedSizeKwp = Math.max(
    customerType === "household" ? 3.0 : 10.0,
    Math.round(rawSizeKwp * 10) / 10,
  );

  const panelWattageWp = 580; // 580Wp standard panel
  const panelCount = Math.ceil((recommendedSizeKwp * 1000) / panelWattageWp);
  const roofAreaSqM = panelCount * 3.0; // 3m2 per panel including frames/gaps

  const monthlySolarGenKwh = recommendedSizeKwp * generationPerKwpPerMonth;
  const monthlySavingVnd = Math.min(monthlyBill, monthlySolarGenKwh * pricePerKwh);
  const annualSavingVnd = monthlySavingVnd * 12;

  // Investment Cost (VND)
  // Hybrid: ~20M - 23M VND / kWp (includes lithium battery storage)
  // Grid-tied: ~12M - 14M VND / kWp
  const unitCostMin = systemType === "hybrid" ? 20000000 : 12000000;
  const unitCostMax = systemType === "hybrid" ? 23000000 : 14000000;
  const costMin = recommendedSizeKwp * unitCostMin;
  const costMax = recommendedSizeKwp * unitCostMax;
  const averageInvestment = (costMin + costMax) / 2;

  const paybackYears = Math.round((averageInvestment / annualSavingVnd) * 10) / 10;

  // 20-Year calculations with 3% electricity price inflation per year
  let totalSavings20Years = 0;
  let currentYearSaving = annualSavingVnd;
  for (let year = 1; year <= 20; year++) {
    totalSavings20Years += currentYearSaving;
    currentYearSaving *= 1.03;
  }
  const netSavings20Years = totalSavings20Years - averageInvestment;

  // Formatting helpers
  const formatCurrency = (val: number) => {
    if (val >= 1000000) {
      return `${(val / 1000000).toFixed(1).replace(".0", "")} triệu`;
    }
    return `${val.toLocaleString()} đ`;
  };

  const formatRawCurrency = (val: number) => {
    return `${val.toLocaleString("vi-VN")} đ`;
  };

  // Generate 15-year cumulative financial chart data
  const chartData = [];
  let cumNoSolar = 0;
  let cumWithSolar = averageInvestment;
  let yearlyBill = monthlyBill * 12;
  const yearlyRemainingBill = (monthlyBill - monthlySavingVnd) * 12;

  for (let year = 0; year <= 15; year++) {
    if (year === 0) {
      chartData.push({
        name: "Năm 0",
        "Không lắp điện mặt trời": 0,
        "Lắp điện mặt trời": Math.round(averageInvestment / 1000000),
      });
    } else {
      cumNoSolar += yearlyBill;
      cumWithSolar += yearlyRemainingBill;
      chartData.push({
        name: `Năm ${year}`,
        "Không lắp điện mặt trời": Math.round(cumNoSolar / 1000000),
        "Lắp điện mặt trời": Math.round(cumWithSolar / 1000000),
      });
      yearlyBill *= 1.03; // 3% inflation
    }
  }

  // Preset values for quick tapping
  const householdPresets = [1500000, 3000000, 5000000, 8000000];
  const businessPresets = [10000000, 30000000, 60000000, 100000000];
  const currentPresets = customerType === "household" ? householdPresets : businessPresets;

  const handleApplyToForm = () => {
    const event = new CustomEvent("solar-calculator-apply", {
      detail: {
        bill: monthlyBill,
        customerType: customerType,
        systemType: systemType,
        sizeKwp: recommendedSizeKwp,
        panelCount: panelCount,
        costEstimate: `${Math.round(costMin / 1000000)} - ${Math.round(costMax / 1000000)} triệu VNĐ`,
      },
    });
    window.dispatchEvent(event);
    document.getElementById("quote")?.scrollIntoView({ behavior: "smooth" });
  };

  return (
    <section id="calculator" className="py-20 lg:py-28 bg-secondary/30 relative overflow-hidden">
      {/* Background blobs */}
      <div className="absolute top-1/2 left-0 -translate-y-1/2 w-[500px] h-[500px] rounded-full bg-solar/10 blur-3xl" />
      <div className="absolute top-10 right-0 w-[400px] h-[400px] rounded-full bg-primary/5 blur-3xl" />

      <div className="container mx-auto px-4 lg:px-8 relative z-10">
        <div className="text-center max-w-3xl mx-auto">
          <span className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-white border border-border text-sm font-semibold text-primary uppercase tracking-wider shadow-sm">
            <Sparkles className="w-4 h-4 text-solar fill-solar" />
            {cms.text("text01", "Công cụ trực quan")}
          </span>
          <h2 className="mt-4 text-3xl lg:text-5xl font-bold">
            {cms.text("text02", "Tính Toán Tiết Kiệm ")}
            <span className="text-gradient-sun">{cms.text("text03", "Điện Mặt Trời")}</span>
          </h2>
          <p className="mt-4 text-muted-foreground text-base lg:text-lg">
            {cms.text(
              "text04",
              "Ước tính công suất lắp đặt tối ưu, sản lượng điện tạo ra và dự báo tài chính tiết kiệm trong 15 năm cho ngôi nhà hoặc doanh nghiệp của bạn tại Nghệ An.",
            )}
          </p>
        </div>

        <div className="mt-14 grid lg:grid-cols-12 gap-8 items-start">
          {/* Inputs Section */}
          <div className="lg:col-span-5 bg-card p-6 lg:p-8 rounded-3xl border border-border shadow-card space-y-6">
            <div>
              <label className="block text-sm font-bold mb-3 text-foreground/80">
                {cms.text("text05", "1. Loại hình công trình")}
              </label>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setCustomerType("household")}
                  className={`py-3 px-4 rounded-xl border text-sm font-bold transition-all duration-200 cursor-pointer ${
                    customerType === "household"
                      ? "bg-primary border-primary text-white shadow-md shadow-primary/20"
                      : "bg-background border-border text-muted-foreground hover:bg-secondary/50"
                  }`}
                >
                  {cms.text("text06", "🏡 Hộ gia đình")}
                </button>
                <button
                  type="button"
                  onClick={() => setCustomerType("business")}
                  className={`py-3 px-4 rounded-xl border text-sm font-bold transition-all duration-200 cursor-pointer ${
                    customerType === "business"
                      ? "bg-primary border-primary text-white shadow-md shadow-primary/20"
                      : "bg-background border-border text-muted-foreground hover:bg-secondary/50"
                  }`}
                >
                  {cms.text("text07", "🏭 Doanh nghiệp")}
                </button>
              </div>
            </div>

            <div>
              <div className="flex justify-between items-end mb-2">
                <label className="block text-sm font-bold text-foreground/80">
                  {cms.text("text08", "2. Tiền điện trung bình hàng tháng")}
                </label>
                <span className="text-lg font-extrabold text-primary">
                  {formatRawCurrency(monthlyBill)}
                </span>
              </div>

              {/* Range Slider */}
              <div className="py-2">
                <input
                  type="range"
                  min={customerType === "household" ? 1000000 : 5000000}
                  max={customerType === "household" ? 15000000 : 150000000}
                  step={customerType === "household" ? 500000 : 5000000}
                  value={monthlyBill}
                  onChange={(e) => setMonthlyBill(Number(e.target.value))}
                  className="w-full h-2 bg-secondary rounded-lg appearance-none cursor-pointer accent-primary focus:outline-none"
                />
              </div>

              {/* Quick Bill Presets */}
              <div className="mt-3 flex flex-wrap gap-2">
                {currentPresets.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setMonthlyBill(preset)}
                    className={`py-1.5 px-3 rounded-lg border text-xs font-semibold transition-all cursor-pointer ${
                      monthlyBill === preset
                        ? "bg-solar/20 border-solar text-solar-foreground"
                        : "bg-background border-border text-muted-foreground hover:bg-secondary/50"
                    }`}
                  >
                    {formatCurrency(preset)}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-sm font-bold mb-3 text-foreground/80">
                {cms.text("text09", "3. Giải pháp lắp đặt đề xuất")}
              </label>
              <div className="space-y-3">
                <div
                  onClick={() => setSystemType("hybrid")}
                  className={`p-4 rounded-2xl border-2 transition-all cursor-pointer flex items-start gap-3 select-none ${
                    systemType === "hybrid"
                      ? "border-primary bg-primary/5"
                      : "border-border bg-background hover:bg-secondary/30"
                  }`}
                >
                  <input
                    type="radio"
                    name="system_type"
                    checked={systemType === "hybrid"}
                    onChange={() => setSystemType("hybrid")}
                    className="mt-1 accent-primary cursor-pointer"
                  />
                  <div>
                    <div className="font-bold text-sm flex items-center gap-1.5 text-foreground">
                      {cms.text("text10", "Hệ Hybrid (Có pin lưu trữ Lithium)")}
                      <span className="text-[10px] bg-primary/10 text-primary px-1.5 py-0.5 rounded-full">
                        {cms.text("text11", "Khuyên dùng")}
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground mt-1">
                      {cms.text(
                        "text12",
                        "Hoạt động ổn định cả khi mất điện 24/7. Tối ưu sử dụng năng lượng tự sản tự tiêu vào ban đêm.",
                      )}
                    </p>
                  </div>
                </div>

                <div
                  onClick={() => setSystemType("grid")}
                  className={`p-4 rounded-2xl border-2 transition-all cursor-pointer flex items-start gap-3 select-none ${
                    systemType === "grid"
                      ? "border-primary bg-primary/5"
                      : "border-border bg-background hover:bg-secondary/30"
                  }`}
                >
                  <input
                    type="radio"
                    name="system_type"
                    checked={systemType === "grid"}
                    onChange={() => setSystemType("grid")}
                    className="mt-1 accent-primary cursor-pointer"
                  />
                  <div>
                    <div className="font-bold text-sm text-foreground">
                      {cms.text("text13", "Hệ Hòa Lưới (Không lưu trữ)")}
                    </div>
                    <p className="text-xs text-muted-foreground mt-1">
                      {cms.text(
                        "text14",
                        "Chi phí lắp đặt rẻ nhất, thời gian hoàn vốn cực nhanh (4 - 5 năm). Tự động ngắt khi lưới điện gặp sự cố.",
                      )}
                    </p>
                  </div>
                </div>
              </div>
            </div>

            <div className="pt-2">
              <button
                type="button"
                onClick={handleApplyToForm}
                className="w-full h-13 rounded-full bg-gradient-primary text-white font-bold shadow-glow hover:scale-[1.02] transition-transform flex items-center justify-center gap-2 cursor-pointer text-sm"
              >
                {cms.text("text15", "Áp dụng cấu hình & Nhận báo giá chi tiết")}
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Results Section */}
          <div className="lg:col-span-7 space-y-6">
            {/* Numeric Indicators */}
            <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
              <div className="p-5 rounded-2xl bg-card border border-border shadow-card flex flex-col justify-between">
                <div className="flex items-center gap-2 text-muted-foreground text-xs font-semibold uppercase tracking-wider">
                  <Zap className="w-4 h-4 text-solar" />
                  {cms.text("text16", "Công suất đề xuất")}
                </div>
                <div className="mt-3">
                  <span className="text-2xl sm:text-3xl font-extrabold text-foreground">
                    {recommendedSizeKwp}
                  </span>
                  <span className="ml-1 text-sm font-bold text-muted-foreground">
                    {cms.text("text17", "kWp")}
                  </span>
                </div>
              </div>

              <div className="p-5 rounded-2xl bg-card border border-border shadow-card flex flex-col justify-between">
                <div className="flex items-center gap-2 text-muted-foreground text-xs font-semibold uppercase tracking-wider">
                  <Layout className="w-4 h-4 text-blue-500" />
                  {cms.text("text18", "Pin & Diện tích mái")}
                </div>
                <div className="mt-3">
                  <div className="text-base sm:text-lg font-extrabold text-foreground">
                    {panelCount}
                    {cms.text("text19", " tấm pin (580Wp)")}
                  </div>
                  <div className="text-xs font-semibold text-muted-foreground mt-0.5">
                    {cms.text("text20", "Diện tích cần: ~")}
                    {roofAreaSqM.toFixed(0)}
                    {cms.text("text21", " m²")}
                  </div>
                </div>
              </div>

              <div className="p-5 rounded-2xl bg-card border border-border shadow-card flex flex-col justify-between col-span-2 md:col-span-1">
                <div className="flex items-center gap-2 text-muted-foreground text-xs font-semibold uppercase tracking-wider">
                  <Sun className="w-4 h-4 text-amber-500" />
                  {cms.text("text22", "Sản lượng điện phát")}
                </div>
                <div className="mt-3">
                  <span className="text-2xl sm:text-3xl font-extrabold text-foreground">
                    {Math.round(monthlySolarGenKwh).toLocaleString("vi-VN")}
                  </span>
                  <span className="ml-1 text-sm font-bold text-muted-foreground">
                    {cms.text("text23", "kWh/tháng")}
                  </span>
                </div>
              </div>

              <div className="p-5 rounded-2xl bg-card border border-border shadow-card flex flex-col justify-between">
                <div className="flex items-center gap-2 text-muted-foreground text-xs font-semibold uppercase tracking-wider">
                  <Coins className="w-4 h-4 text-emerald-500" />
                  {cms.text("text24", "Tiết kiệm hàng năm")}
                </div>
                <div className="mt-3">
                  <span className="text-2xl sm:text-3xl font-extrabold text-emerald-600">
                    {formatCurrency(annualSavingVnd)}
                  </span>
                  <span className="ml-1 text-sm font-bold text-muted-foreground">
                    {cms.text("text25", "/năm")}
                  </span>
                </div>
              </div>

              <div className="p-5 rounded-2xl bg-card border border-border shadow-card flex flex-col justify-between">
                <div className="flex items-center gap-2 text-muted-foreground text-xs font-semibold uppercase tracking-wider">
                  <Coins className="w-4 h-4 text-purple-500" />
                  {cms.text("text26", "Mức đầu tư dự kiến")}
                </div>
                <div className="mt-3">
                  <div className="text-lg sm:text-xl font-extrabold text-purple-700">
                    {Math.round(costMin / 1000000)} - {Math.round(costMax / 1000000)}
                    {cms.text("text27", " triệu")}
                  </div>
                  <div className="text-[10px] text-muted-foreground font-semibold mt-0.5">
                    {cms.text("text28", "Đã bao gồm trọn gói thi công")}
                  </div>
                </div>
              </div>

              <div className="p-5 rounded-2xl bg-card border border-border shadow-card flex flex-col justify-between col-span-2 md:col-span-1">
                <div className="flex items-center gap-2 text-muted-foreground text-xs font-semibold uppercase tracking-wider">
                  <TrendingUp className="w-4 h-4 text-orange-500" />
                  {cms.text("text29", "Thời gian hoàn vốn")}
                </div>
                <div className="mt-3">
                  <span className="text-2xl sm:text-3xl font-extrabold text-foreground">
                    {paybackYears}
                  </span>
                  <span className="ml-1 text-sm font-bold text-muted-foreground">
                    {cms.text("text30", "năm")}
                  </span>
                  <div className="text-[10px] text-emerald-600 font-bold mt-0.5 flex items-center gap-0.5">
                    <CheckCircle className="w-3 h-3 shrink-0" />
                    {cms.text("text31", "Lợi nhuận 20+ năm sau hoàn vốn")}
                  </div>
                </div>
              </div>
            </div>

            {/* Financial chart */}
            <div className="bg-card p-5 lg:p-6 rounded-3xl border border-border shadow-card">
              <h3 className="text-sm font-bold mb-1 text-foreground flex items-center gap-1.5">
                {cms.text("text32", "📈 Biểu đồ so sánh chi phí tích lũy (15 năm)")}
              </h3>
              <p className="text-xs text-muted-foreground mb-4">
                {cms.text(
                  "text33",
                  "Điểm giao nhau là thời điểm hoàn vốn. Sau đó, hệ thống đem lại lợi nhuận hoàn toàn miễn phí. (Giá điện lưới giả định tăng 3%/năm)",
                )}
              </p>

              {isMounted ? (
                <div className="w-full h-[240px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart
                      data={chartData}
                      margin={{ top: 10, right: 10, left: -20, bottom: 0 }}
                    >
                      <defs>
                        <linearGradient id="colorNoSolar" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#D62828" stopOpacity={0.1} />
                          <stop offset="95%" stopColor="#D62828" stopOpacity={0} />
                        </linearGradient>
                        <linearGradient id="colorWithSolar" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#10B981" stopOpacity={0.1} />
                          <stop offset="95%" stopColor="#10B981" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E5E7EB" />
                      <XAxis
                        dataKey="name"
                        tickLine={false}
                        axisLine={false}
                        tick={{ fill: "#6B7280", fontSize: 10 }}
                      />
                      <YAxis
                        tickLine={false}
                        axisLine={false}
                        tickFormatter={(v) => `${v}tr`}
                        tick={{ fill: "#6B7280", fontSize: 10 }}
                      />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: "#FFFFFF",
                          border: "1px solid #E5E7EB",
                          borderRadius: "12px",
                          boxShadow: "0 4px 12px rgba(0, 0, 0, 0.08)",
                          fontSize: "12px",
                        }}
                        formatter={(value: any) => [`${Number(value).toLocaleString()} triệu`, ""]}
                      />
                      <Legend
                        verticalAlign="top"
                        height={36}
                        iconType="circle"
                        iconSize={8}
                        wrapperStyle={{ fontSize: "11px", fontWeight: 600 }}
                      />
                      <Area
                        type="monotone"
                        name="Nếu không lắp điện mặt trời"
                        dataKey="Không lắp điện mặt trời"
                        stroke="#D62828"
                        strokeWidth={2}
                        fillOpacity={1}
                        fill="url(#colorNoSolar)"
                      />
                      <Area
                        type="monotone"
                        name="Khi lắp điện mặt trời"
                        dataKey="Lắp điện mặt trời"
                        stroke="#10B981"
                        strokeWidth={2}
                        fillOpacity={1}
                        fill="url(#colorWithSolar)"
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <div className="h-[240px] flex items-center justify-center text-xs text-muted-foreground">
                  {cms.text("text34", "Đang vẽ biểu đồ tài chính...")}
                </div>
              )}
            </div>

            {/* Final Info block */}
            <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-100 flex items-start gap-3">
              <Sun className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
              <div>
                <h4 className="text-xs font-bold text-emerald-950">
                  {cms.text("text35", "Dự báo tổng tiền tiết kiệm được sau 20 năm vận hành")}
                </h4>
                <p className="text-sm font-extrabold text-emerald-800 mt-0.5">
                  {cms.text("text36", "Khoảng ")}
                  {formatCurrency(netSavings20Years)}
                  {cms.text("text37", " (Đã khấu trừ chi phí lắp đặt ban đầu)")}
                </p>
                <p className="text-[10px] text-emerald-700/80 mt-1">
                  {cms.text(
                    "text38",
                    "* Ước tính dựa trên sản lượng phát điện tiêu chuẩn của tấm pin mặt trời bảo hành hiệu suất 25 năm và tốc độ tăng giá điện lưới EVN trung bình hàng năm.",
                  )}
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
