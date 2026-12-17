import { expect, test, type APIRequestContext } from "@playwright/test";
import sharp from "sharp";
import { randomUUID } from "node:crypto";
import { readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import path from "node:path";

const api = "http://127.0.0.1:8887";
const admin = "http://127.0.0.1:3101";
const site = "http://127.0.0.1:3100";
const user = (role: "Staff" | "Admin" | "Super") => ({
  email: `${role.toLowerCase()}@solarwin.test`,
  password: `Solarwin-Local-${role}-2026`,
});
const headers = { Origin: admin };
async function login(request: APIRequestContext, role: "Staff" | "Admin" | "Super") {
  const response = await request.post(`${api}/api/admin/local/login`, {
    headers,
    data: user(role),
  });
  expect(response.status(), await response.text()).toBe(200);
}

test("direct URLs and fallback keep the public site accessible", async ({ page, request }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/*", (route) =>
    route.request().url().startsWith(site) ? route.continue() : route.abort(),
  );
  const index = await request.get(site);
  const catalog = await request.get(site + "/vat-tu");
  expect(index.status()).toBe(200);
  expect(catalog.status()).toBe(200);
  expect(await catalog.text()).toContain('rel="canonical"');
  expect((await request.get(site + "/admin", { maxRedirects: 0 })).headers().location).toBe(
    admin + "/",
  );
  const snapshot = await request.get(api + "/v1/site");
  const body = await snapshot.json();
  expect(Object.values(body.entries).flat()).toHaveLength(135);
  expect(
    (
      await request.get(api + "/v1/site", { headers: { "If-None-Match": snapshot.headers().etag } })
    ).status(),
  ).toBe(304);
  expect(
    (await request.get(`${api}/images/${body.entries["Hero.featured"][0].media}/full`)).headers()[
      "content-type"
    ],
  ).toContain("image/webp");
  await page.route("**/v1/site", (route) => route.fulfill({ status: 503 }));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(site + "/vat-tu");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Danh mục");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  expect(errors).toEqual([]);
});

test("blocking direct admin access, cross-origin writes and unauthorized roles", async ({
  playwright,
  request,
}) => {
  expect((await request.get(api + "/api/admin/users")).status()).toBe(401);
  expect(
    (await request.post(api + "/api/admin/local/login", { data: user("Staff") })).status(),
  ).toBe(403);
  expect(
    (
      await request.get(api + "/api/admin/me", { headers: { "Cf-Access-Jwt-Assertion": "fake" } })
    ).status(),
  ).toBe(401);
  const staff = await playwright.request.newContext();
  const manager = await playwright.request.newContext();
  const superAdmin = await playwright.request.newContext();
  const invited = await playwright.request.newContext();
  try {
    await login(staff, "Staff");
    await login(manager, "Admin");
    await login(superAdmin, "Super");
    expect((await staff.get(api + "/api/admin/users")).status()).toBe(403);
    expect((await manager.get(api + "/api/admin/users")).status()).toBe(403);
    expect((await staff.post(api + "/api/admin/publish", { headers })).status()).toBe(403);
    expect((await staff.post(api + "/api/admin/submit", { headers })).status()).toBe(200);
    expect((await staff.post(api + "/api/admin/local/logout", { headers })).status()).toBe(200);
    expect((await staff.get(api + "/api/admin/me")).status()).toBe(401);
    const account = { name: "Tài khoản nghiệm thu", email: "invited@solarwin.test", role: "staff" };
    const creation = await superAdmin.post(api + "/api/admin/users", { headers, data: account });
    expect(creation.status()).toBe(201);
    const { id } = await creation.json();
    const secret = { password: "Local-invited-2026!" };
    expect(
      (
        await manager.post(`${api}/api/admin/local/users/${id}/password`, { headers, data: secret })
      ).status(),
    ).toBe(403);
    expect(
      (
        await superAdmin.post(`${api}/api/admin/local/users/${id}/password`, {
          headers,
          data: secret,
        })
      ).status(),
    ).toBe(200);
    expect(
      (
        await invited.post(api + "/api/admin/local/login", {
          headers,
          data: { email: account.email, ...secret },
        })
      ).status(),
    ).toBe(200);
    expect(
      (
        await superAdmin.patch(`${api}/api/admin/users/${id}`, {
          headers,
          data: { role: "staff", active: false, name: account.name, version: 1 },
        })
      ).status(),
    ).toBe(200);
    expect((await invited.get(api + "/api/admin/me")).status()).toBe(401);
  } finally {
    await staff.dispose();
    await manager.dispose();
    await superAdmin.dispose();
    await invited.dispose();
  }
});

test("upload deduplicates, draft stays private, publish and restore preserve history", async ({
  request,
}) => {
  await login(request, "Super");
  const bytes = await sharp({
    create: { width: 64, height: 40, channels: 3, background: "#cb2432" },
  })
    .webp()
    .toBuffer();
  const upload = {
    name: "Kiểm thử ảnh Solarwin.webp",
    ...Object.fromEntries(
      ["thumb", "card", "full"].map((size) => [
        size,
        { name: size + ".webp", mimeType: "image/webp", buffer: bytes },
      ]),
    ),
  };
  const invalid = await request.post(api + "/api/admin/media/uploads", {
    headers,
    multipart: {
      ...upload,
      thumb: { name: "bad.webp", mimeType: "image/webp", buffer: Buffer.from("<svg></svg>") },
    },
  });
  expect(invalid.status()).toBe(422);
  const oversized = await request.post(api + "/api/admin/media/uploads", {
    headers: { ...headers, "Content-Type": "multipart/form-data; boundary=t" },
    data: Buffer.alloc(1_270_000),
  });
  expect(oversized.status()).toBe(413);
  const first = await request.post(api + "/api/admin/media/uploads", {
    headers,
    multipart: upload,
  });
  expect(first.status(), await first.text()).toBe(201);
  const { id } = await first.json();
  expect(
    (
      await (
        await request.post(api + "/api/admin/media/uploads", { headers, multipart: upload })
      ).json()
    ).duplicate,
  ).toBe(true);
  expect((await request.get(`${api}/images/${id}/full`)).status()).toBe(404);
  expect((await request.get(`${api}/api/admin/media/${id}/preview/full`)).status()).toBe(200);
  const home = (
    await (await request.get(api + "/api/admin/content?section=Hero")).json()
  ).entries.find((entry: { group_key: string }) => entry.group_key === "featured");
  const snapshot = await (await request.get(api + "/v1/site")).json();
  const body = { fields: home.fields, alt: "Ảnh kiểm thử", media_id: id, version: home.version };
  expect(
    (await request.patch(`${api}/api/admin/content/${home.id}`, { headers, data: body })).status(),
  ).toBe(200);
  expect(
    (await request.patch(`${api}/api/admin/content/${home.id}`, { headers, data: body })).status(),
  ).toBe(409);
  expect((await request.get(`${api}/images/${id}/full`)).status()).toBe(404);
  const publish = await request.post(api + "/api/admin/publish", { headers });
  expect(publish.status(), await publish.text()).toBe(200);
  await expect
    .poll(async () => (await request.get(`${api}/images/${id}/full`)).status(), { timeout: 28000 })
    .toBe(200);
  expect((await request.post(`${api}/api/admin/media/${id}/trash`, { headers })).status()).toBe(
    409,
  );
  expect(
    (
      await request.post(`${api}/api/admin/releases/${snapshot.releaseId}/restore`, { headers })
    ).status(),
  ).toBe(200);
  await expect
    .poll(async () => (await request.get(`${api}/images/${id}/full`)).status(), { timeout: 28000 })
    .toBe(404);
  expect(
    (await (await request.get(`${api}/api/admin/content/${home.id}/revisions`)).json()).entries,
  ).toHaveLength(1);
});

test("form saves a genuine D1 record and staff can update quote status", async ({
  page,
  request,
}) => {
  await page.route("**/*", (route) => {
    const uri = route.request().url();
    return uri.startsWith(site) || uri.startsWith(admin) ? route.continue() : route.abort();
  });
  await page.goto(site + "/#quote");
  await page.locator('input[name="name"]').fill("Kiểm thử báo giá");
  await page.locator('input[name="phone"]').fill("0912004567");
  await page.locator('input[name="address"]').fill("Vinh, Nghệ An");
  await page.route("**/v1/quote-requests", (route) =>
    route.fulfill({ status: 503, json: { error: "Chưa lưu được." } }),
  );
  await page.getByRole("button", { name: "Gửi yêu cầu báo giá" }).click();
  await expect(page.getByRole("alert")).toContainText("Chưa lưu được");
  await expect(page.locator('input[name="name"]')).toHaveValue("Kiểm thử báo giá");
  await page.unroute("**/v1/quote-requests");
  await page.getByRole("button", { name: "Gửi yêu cầu báo giá" }).click();
  await expect(page.getByRole("button", { name: "Đã gửi thành công" })).toBeVisible();
  await page.goto(admin);
  await page.getByLabel("Email").fill(user("Staff").email);
  await page.getByLabel("Mật khẩu").fill(user("Staff").password);
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Tổng quan");
  await page.getByRole("button", { name: "Yêu cầu báo giá", exact: true }).click();
  await page.getByRole("button", { name: "Kiểm thử báo giá" }).click();
  await page.getByLabel("Trạng thái xử lý").selectOption("working");
  await page.getByRole("button", { name: "Cập nhật trạng thái" }).click();
  await expect(page.getByLabel("Trạng thái xử lý")).toHaveValue("working");
  expect((await request.get(api + "/v1/quote-requests")).status()).toBe(404);
  const body = {
    name: "Kiểm thử lặp",
    phone: "0912004567",
    address: "Vinh, Nghệ An",
    need: "ho-gia-dinh",
    requestKey: randomUUID(),
    challenge: "invalid",
  };
  expect((await request.post(api + "/v1/quote-requests", { headers, data: body })).status()).toBe(
    403,
  );
  expect(
    (
      await request.post(api + "/v1/quote-requests", { headers: { Origin: site }, data: body })
    ).status(),
  ).toBe(422);
  const good = { ...body, challenge: "solarwin-offline-challenge" };
  const first = await request.post(api + "/v1/quote-requests", {
    headers: { Origin: site },
    data: good,
  });
  const duplicate = await request.post(api + "/v1/quote-requests", {
    headers: { Origin: site },
    data: good,
  });
  expect(first.status()).toBe(201);
  expect(duplicate.status()).toBe(200);
  expect(await first.json()).toEqual(await duplicate.json());
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Mở menu" }).click();
  await expect(page.getByRole("navigation")).toBeVisible();
  await page.getByRole("button", { name: "Thư viện ảnh", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Thư viện ảnh");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
});

test("storage ceiling rejects new writes and supports releasing unused local objects", async ({
  request,
}) => {
  await login(request, "Super");
  const directory = path.join(process.env.SOLARWIN_QA_STATE!, "v3/d1/miniflare-D1DatabaseObject");
  const file = readdirSync(directory).find((name) => /^[a-f0-9]{64}\.sqlite$/.test(name));
  expect(file).toBeTruthy();
  const db = new DatabaseSync(path.join(directory, file!));
  const reservation = "f".repeat(64);
  const bytes = await sharp({
    create: { width: 40, height: 40, channels: 3, background: "#e0a928" },
  })
    .webp()
    .toBuffer();
  const multipart = {
    name: "Giới hạn kho ảnh.webp",
    ...Object.fromEntries(
      ["thumb", "card", "full"].map((size) => [
        size,
        { name: size + ".webp", mimeType: "image/webp", buffer: bytes },
      ]),
    ),
  };
  try {
    db.prepare("INSERT INTO media_assets(id,name,bytes,status) VALUES(?,?,?,'pending')").run(
      reservation,
      "Test quota reservation",
      250_000_000,
    );
    const refused = await request.post(api + "/api/admin/media/uploads", { headers, multipart });
    expect(refused.status(), await refused.text()).toBe(409);
  } finally {
    db.prepare("DELETE FROM media_assets WHERE id=?").run(reservation);
    db.close();
  }
  const result = await request.post(api + "/api/admin/media/uploads", { headers, multipart });
  expect(result.status(), await result.text()).toBe(201);
  const { id } = await result.json();
  expect((await request.post(`${api}/api/admin/media/${id}/trash`, { headers })).status()).toBe(
    200,
  );
  expect((await request.post(`${api}/api/admin/media/${id}/restore`, { headers })).status()).toBe(
    200,
  );
  expect((await request.post(`${api}/api/admin/media/${id}/trash`, { headers })).status()).toBe(
    200,
  );
  expect((await request.post(`${api}/api/admin/media/${id}/purge`, { headers })).status()).toBe(
    200,
  );
  expect((await request.get(`${api}/api/admin/media/${id}/preview/full`)).status()).toBe(404);
});

test("browser optimization uploads a PNG as valid WebP and shows its preview", async ({ page }) => {
  await page.route("**/*", (route) =>
    route.request().url().startsWith(admin) ? route.continue() : route.abort(),
  );
  await page.goto(admin);
  await page.getByLabel("Email").fill(user("Super").email);
  await page.getByLabel("Mật khẩu").fill(user("Super").password);
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await page.getByRole("button", { name: "Thư viện ảnh", exact: true }).click();
  const images = await Promise.all(
    [true, false].map(async (alpha) => ({
      name: alpha ? "Ảnh PNG trong suốt.png" : "Ảnh PNG nền đặc.png",
      alpha,
      buffer: await sharp({
        create: {
          width: 113,
          height: 79,
          channels: alpha ? 4 : 3,
          background: { r: 140, g: 40, b: 211, alpha: alpha ? 0.78 : 1 },
        },
      })
        .png()
        .toBuffer(),
    })),
  );
  await page.locator('input[type="file"]').setInputFiles(
    images.map(({ name, buffer }) => ({
      name,
      mimeType: "image/png",
      buffer,
    })),
  );
  for (const image of images)
    await expect(page.getByText(`${image.name} · Đã tải lên`)).toBeVisible();
  const listing = await page.request.get(admin + "/api/admin/media");
  const assets: { name: string; id: string }[] = (await listing.json()).assets;
  for (const image of images) {
    const asset = assets.find(({ name }) => name === image.name);
    expect(asset).toBeTruthy();
    const preview = await page.request.get(`${admin}/api/admin/media/${asset!.id}/preview/full`);
    expect(preview.headers()["content-type"]).toBe("image/webp");
    expect((await sharp(await preview.body()).metadata()).hasAlpha).toBe(image.alpha);
  }
});

test("rename is versioned and cleanup retains recent or referenced uploads", async ({
  request,
}) => {
  await login(request, "Super");
  const users = await (await request.get(api + "/api/admin/users")).json();
  const user = users.entries.find(
    (entry: { email: string }) => entry.email === "staff@solarwin.test",
  );
  const change = {
    role: user.role,
    active: true,
    name: "Nhân viên đã đổi tên",
    version: user.version,
  };
  expect(
    (await request.patch(api + "/api/admin/users/" + user.id, { headers, data: change })).status(),
  ).toBe(200);
  expect(
    (await request.patch(api + "/api/admin/users/" + user.id, { headers, data: change })).status(),
  ).toBe(409);
  const directory = path.join(process.env.SOLARWIN_QA_STATE!, "v3/d1/miniflare-D1DatabaseObject");
  const filename = readdirSync(directory).find((name) => /^[a-f0-9]{64}\.sqlite$/.test(name))!;
  const db = new DatabaseSync(path.join(directory, filename));
  const orphan = "d".repeat(64);
  const recent = "e".repeat(64);
  const referenced = "b".repeat(64);
  try {
    const insert = db.prepare(
      "INSERT INTO media_assets(id,name,bytes,status,created_at) VALUES(?, 'fixture', 20,'pending',datetime('now',?))",
    );
    insert.run(orphan, "-2 hour");
    insert.run(recent, "-5 minute");
    insert.run(referenced, "-2 hour");
    db.prepare(
      "INSERT INTO content_entries(id,section,group_key,title,fields,media_id) VALUES('recovery-fixture','Hero','featured','fixture','{}',?)",
    ).run(referenced);
    const response = await request.post(api + "/api/admin/media/recover-pending", { headers });
    expect(response.status(), await response.text()).toBe(200);
    expect((await response.json()).removed).toBe(1);
    expect(
      db
        .prepare("SELECT count(*) AS count FROM media_assets WHERE id IN (?,?,?)")
        .get(orphan, recent, referenced)?.count,
    ).toBe(2);
  } finally {
    db.exec("DELETE FROM content_entries WHERE id='recovery-fixture'");
    db.prepare("DELETE FROM media_assets WHERE id IN (?,?,?)").run(orphan, recent, referenced);
    db.close();
  }
});
