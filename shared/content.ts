import { z } from "zod";

export const sectionNames = {
  Hero: "Banner trang chủ",
  About: "Giới thiệu",
  Services: "Dịch vụ",
  Projects: "Công trình",
  Gallery: "Thư viện ảnh",
  WhyUs: "Lý do chọn Solarwin",
  Testimonials: "Đánh giá khách hàng",
  Contact: "Liên hệ",
  Footer: "Chân trang",
  FloatingActions: "Liên kết nổi",
  Header: "Điều hướng",
  QuoteForm: "Nội dung form báo giá",
  SolarCalculator: "Công cụ tính điện",
  Home: "SEO trang chủ",
  Catalog: "Vật tư",
  Settings: "Thông tin công ty",
} as const;

export const fieldValue = z.union([
  z.string().max(4000),
  z.number().finite(),
  z.array(z.string().max(4000)).max(40),
]);
export const fieldsSchema = z.record(z.string().regex(/^[a-zA-Z][a-zA-Z0-9_]*$/), fieldValue);
export type Fields = z.infer<typeof fieldsSchema>;
export type Role = "staff" | "admin" | "super_admin";
export type PublicEntry = {
  id: string;
  fields: Fields;
  media: string | null;
  alt?: string;
  base?: number;
};
export type Snapshot = { releaseId: number; entries: Record<string, PublicEntry[]> };

export const quoteFields = z.object({
  name: z.string().trim().min(2, "Vui lòng nhập họ tên").max(80),
  phone: z
    .string()
    .trim()
    .regex(/^[0-9+\s().-]{8,15}$/, "Số điện thoại không hợp lệ")
    .refine((value) => value.replace(/\D/g, "").length >= 8, "Số điện thoại không hợp lệ"),
  address: z.string().trim().min(3, "Vui lòng nhập địa chỉ").max(200),
  bill: z.string().trim().max(50).default(""),
  need: z.enum(["ho-gia-dinh", "doanh-nghiep", "pin-luu-tru", "tram-sac", "bao-tri"]),
  note: z.string().trim().max(1000).default(""),
});
export const quoteStatuses = ["new", "working", "contacted", "closed"] as const;
export const roleSchema = z.enum(["staff", "admin", "super_admin"]);
export const storageLimit = 250_000_000;
export const mediaSizes = {
  thumb: [480, 150_000],
  card: [960, 350_000],
  full: [1600, 750_000],
} as const;
export type MediaSize = keyof typeof mediaSizes;
