import { readFile } from "node:fs/promises";

const routes = [
  ["dist/client/index.html", "Tiết Kiệm Đến"],
  ["dist/client/vat-tu/index.html", "Danh mục"],
];
for (const [file, heading] of routes) {
  const html = await readFile(file, "utf8");
  if (!html.includes(heading) || !html.includes("<h1") || !html.includes('rel="canonical"')) {
    throw new Error(`Missing rendered page content: ${file}`);
  }
}
