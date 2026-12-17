import { createRoot } from "react-dom/client";
import { useEffect, useState, type FormEvent } from "react";
import {
  ArrowDownToLine,
  ArrowUpRight,
  Building2,
  CircleCheck,
  ClipboardList,
  FileClock,
  House,
  Image,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  RotateCcw,
  Send,
  Settings,
  Shield,
  Trash2,
  UserRound,
  Wrench,
} from "lucide-react";
import { sectionNames, type Role } from "../../shared/content";
import logo from "./solarwin-logo.webp";
import {
  api,
  ApiError,
  change,
  errorText,
  formatBytes,
  formatDate,
  isLocal,
  isStaging,
  siteUrl,
} from "./api";
import { useApi } from "./queries";
import { Editor } from "./editor";
import { Media } from "./media";
import { Audit, auditLabels, Backups, DataState, Quotes, roles, Trash, Users } from "./operations";
import "./style.css";

type User = { id: string; name: string; email: string; role: Role };
type View =
  | "overview"
  | "home"
  | "media"
  | "catalog"
  | "services"
  | "projects"
  | "quotes"
  | "settings"
  | "users"
  | "audit"
  | "trash"
  | "backup";
const navigation = [
  {
    label: "Công việc",
    items: [
      { id: "overview", text: "Tổng quan", icon: LayoutDashboard },
      { id: "quotes", text: "Yêu cầu báo giá", icon: ClipboardList },
    ],
  },
  {
    label: "Nội dung website",
    items: [
      { id: "home", text: "Trang chủ", icon: House },
      { id: "media", text: "Thư viện ảnh", icon: Image },
      { id: "catalog", text: "Sản phẩm và vật tư", icon: Package },
      { id: "services", text: "Dịch vụ", icon: Wrench },
      { id: "projects", text: "Dự án và công trình", icon: Building2 },
    ],
  },
  {
    label: "Quản trị",
    items: [
      { id: "settings", text: "Cài đặt website", icon: Settings },
      { id: "users", text: "Tài khoản và quyền", icon: Shield, role: "super" },
      { id: "audit", text: "Nhật ký hoạt động", icon: FileClock, role: "admin" },
      { id: "trash", text: "Thùng rác", icon: Trash2, role: "admin" },
      { id: "backup", text: "Sao lưu", icon: ArrowDownToLine, role: "super" },
    ],
  },
] as const;
const homeSections = [
  "Hero",
  "About",
  "WhyUs",
  "Testimonials",
  "SolarCalculator",
  "QuoteForm",
  "Home",
] as const;
const settingSections = ["Settings", "Contact", "Header", "Footer", "FloatingActions"] as const;

function Brand() {
  return (
    <div className="brand">
      <img src={logo} alt="" />
      <div>
        <strong>Solarwin</strong>
        <span>Quản trị website</span>
      </div>
    </div>
  );
}

function Login({ signedIn }: { signedIn: (user: User) => void }) {
  const [message, setMessage] = useState("");
  const [working, setWorking] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setWorking(true);
    setMessage("");
    try {
      await change("/local/login", Object.fromEntries(new FormData(event.currentTarget)));
      signedIn((await api<{ user: User }>("/me")).user);
    } catch (error) {
      setMessage(errorText(error));
    } finally {
      setWorking(false);
    }
  }
  return (
    <main className="login-layout">
      <section className="login-card">
        <Brand />
        <div className="login-heading">
          <h1>Đăng nhập quản trị</h1>
          <p>Sử dụng tài khoản được cấp quyền để quản lý website Solarwin.</p>
        </div>
        {isLocal ? (
          <form onSubmit={submit}>
            <label className="field">
              Email
              <input name="email" type="email" autoComplete="username" required />
            </label>
            <label className="field">
              Mật khẩu
              <input name="password" type="password" autoComplete="current-password" required />
            </label>
            {message && (
              <p role="alert" className="error">
                {message}
              </p>
            )}
            <button className="button primary" disabled={working}>
              {working ? "Đang đăng nhập…" : "Đăng nhập"}
            </button>
          </form>
        ) : (
          <p role="alert" className="error">
            {isStaging
              ? "Phiên Access Staging đã hết hạn. Hãy đăng nhập Access và khởi động lại kết nối Staging."
              : "Phiên truy cập chưa hợp lệ. Hãy đăng nhập bằng tài khoản công ty."}
          </p>
        )}
      </section>
    </main>
  );
}

function Root() {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    api<{ user: User }>("/me")
      .then((result) => setUser(result.user))
      .catch((problem) => {
        if (!(problem instanceof ApiError && problem.status === 401)) setError(errorText(problem));
      })
      .finally(() => setReady(true));
  }, []);
  if (!ready)
    return (
      <main className="login-layout">
        <p>Đang kiểm tra phiên truy cập…</p>
      </main>
    );
  if (error)
    return (
      <main className="login-layout">
        <section className="login-card">
          <Brand />
          <p role="alert" className="error">
            {error}
          </p>
          <button className="button primary" onClick={() => window.location.reload()}>
            Thử lại
          </button>
        </section>
      </main>
    );
  if (!user) return <Login signedIn={setUser} />;
  return (
    <Shell
      user={user}
      logout={async () => {
        if (isStaging) {
          await change("/staging/logout");
        } else if (!isLocal) {
          window.location.assign("/cdn-cgi/access/logout");
          return;
        } else {
          await change("/local/logout");
        }
        setUser(null);
      }}
    />
  );
}

function Shell({ user, logout }: { user: User; logout: () => Promise<void> }) {
  const [view, setView] = useState<View>("overview");
  const [mobileNav, setMobileNav] = useState(false);
  const [notice, setNotice] = useState<{ text: string; ok: boolean } | null>(null);
  const [revision, reload] = useState(0);
  const [working, setWorking] = useState(false);
  const canPublish = user.role !== "staff";
  const active = navigation.flatMap((group) => [...group.items]).find((item) => item.id === view)!;
  const isEditing = ["overview", "home", "catalog", "projects", "services", "settings"].includes(
    view,
  );
  const update = async (action: string) => {
    if (action === "publish" && !window.confirm("Xuất bản toàn bộ nội dung đã lưu lên website?"))
      return;
    setWorking(true);
    setNotice(null);
    try {
      await change(`/${action}`);
      setNotice({
        ok: true,
        text:
          action === "publish"
            ? "Đã xuất bản. Website sẽ cập nhật sau khi cache làm mới."
            : "Đã gửi bản nháp để duyệt.",
      });
      reload((value) => value + 1);
    } catch (error) {
      setNotice({ ok: false, text: errorText(error) });
    } finally {
      setWorking(false);
    }
  };
  return (
    <div className="app-layout">
      {mobileNav && (
        <button className="nav-shade" aria-label="Đóng menu" onClick={() => setMobileNav(false)} />
      )}
      <aside className={`sidebar${mobileNav ? " open" : ""}`}>
        <Brand />
        <nav aria-label="Quản trị">
          {navigation.map((group) => (
            <div className="nav-group" key={group.label}>
              <span>{group.label}</span>
              {group.items.map((item) => {
                if (
                  "role" in item &&
                  (item.role === "super" ? user.role !== "super_admin" : !canPublish)
                )
                  return null;
                return (
                  <button
                    key={item.id}
                    className={view === item.id ? "active" : ""}
                    aria-current={view === item.id ? "page" : undefined}
                    onClick={() => {
                      setView(item.id);
                      setMobileNav(false);
                      setNotice(null);
                    }}
                  >
                    <item.icon size={17} strokeWidth={1.8} />
                    {item.text}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>
        <div className="account">
          <span className="avatar">
            <UserRound size={18} />
          </span>
          <div>
            <strong>{user.name}</strong>
            <small>{roles[user.role]}</small>
          </div>
          <button
            className="icon-button"
            aria-label="Đăng xuất"
            title="Đăng xuất"
            onClick={() =>
              logout().catch((error) => setNotice({ ok: false, text: errorText(error) }))
            }
          >
            <LogOut size={17} />
          </button>
        </div>
      </aside>
      <main className="workspace">
        <header className="topbar">
          <div>
            <button
              className="icon-button mobile-menu"
              aria-label="Mở menu"
              onClick={() => setMobileNav(true)}
            >
              <Menu size={20} />
            </button>
            <span>Quản trị</span>
            <span className="breadcrumb-divider">/</span>
            <strong>{active.text}</strong>
          </div>
          <a href={siteUrl} target="_blank" rel="noreferrer">
            Xem website <ArrowUpRight size={16} />
          </a>
        </header>
        <div className="workspace-body">
          <div className="page-heading">
            <div>
              <h1>{active.text}</h1>
              {view === "overview" && <p>Theo dõi nội dung, thư viện và yêu cầu từ website.</p>}
            </div>
            {isEditing && (
              <div className="actions">
                {(isLocal || isStaging) && (
                  <a
                    className="button subtle"
                    href={`${siteUrl}${view === "catalog" ? "/vat-tu" : "/"}?preview=draft`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Xem bản nháp <ArrowUpRight size={15} />
                  </a>
                )}
                <button
                  className="button primary"
                  disabled={working}
                  onClick={() => void update(canPublish ? "publish" : "submit")}
                >
                  <Send size={16} />
                  {canPublish ? "Xuất bản" : "Gửi duyệt"}
                </button>
              </div>
            )}
          </div>
          {notice && (
            <p role={notice.ok ? "status" : "alert"} className={notice.ok ? "success" : "error"}>
              {notice.text}
            </p>
          )}
          {view === "overview" && (
            <Overview revision={revision} navigate={setView} canPublish={canPublish} />
          )}
          {view === "media" && <Media canDelete={canPublish} />}
          {view === "quotes" && <Quotes />}
          {view === "home" && <SectionEditor sections={homeSections} canPublish={canPublish} />}
          {view === "settings" && (
            <SectionEditor sections={settingSections} canPublish={canPublish} />
          )}
          {view === "catalog" && <Editor key="catalog" section="Catalog" canPublish={canPublish} />}
          {view === "services" && (
            <Editor key="services" section="Services" canPublish={canPublish} />
          )}
          {view === "projects" && (
            <SectionEditor sections={["Projects", "Gallery"]} canPublish={canPublish} />
          )}
          {view === "users" && <Users self={user.id} />}
          {view === "audit" && <Audit />}
          {view === "trash" && <Trash canPurge={user.role === "super_admin"} />}
          {view === "backup" && <Backups />}
        </div>
      </main>
    </div>
  );
}

function SectionEditor({
  sections,
  canPublish,
}: {
  sections: readonly (keyof typeof sectionNames)[];
  canPublish: boolean;
}) {
  const [selected, setSelected] = useState(sections[0]);
  return (
    <>
      <label className="section-picker">
        Khu vực
        <select
          value={selected}
          onChange={(event) => setSelected(event.target.value as keyof typeof sectionNames)}
        >
          {sections.map((section) => (
            <option value={section} key={section}>
              {sectionNames[section]}
            </option>
          ))}
        </select>
      </label>
      <Editor key={selected} section={selected} canPublish={canPublish} />
    </>
  );
}

type OverviewData = {
  counts: {
    content: number;
    media: number;
    bytes: number;
    quotes: number;
    last_backup: string | null;
  };
  recent: { id: number; action: string; created_at: string }[];
  state: {
    draft_version: number;
    published_version: number | null;
    submitted_version: number | null;
    release_id: number | null;
  };
};
function Overview({
  revision,
  navigate,
  canPublish,
}: {
  revision: number;
  navigate: (view: View) => void;
  canPublish: boolean;
}) {
  const query = useApi<OverviewData>("/overview", revision);
  const data = query.data;
  if (!data) return <DataState error={query.error} loaded={false} />;
  const draft = data.state.draft_version !== data.state.published_version;
  return (
    <>
      <div className="status-bar">
        <span className="status-icon">
          <CircleCheck size={20} />
        </span>
        <div>
          <strong>
            {draft
              ? data.state.submitted_version === data.state.draft_version
                ? "Bản nháp đang chờ duyệt"
                : "Có bản nháp chưa xuất bản"
              : "Website đang dùng phiên bản mới nhất"}
          </strong>
          <small>
            {data.state.release_id
              ? `Xuất bản gần nhất · ${formatDate(new Date(data.state.release_id).toISOString())}`
              : "Chưa có bản xuất bản"}
          </small>
        </div>
      </div>
      <div className="metrics">
        <Metric
          icon={Image}
          label="Ảnh trong thư viện"
          value={String(data.counts.media)}
          onClick={() => navigate("media")}
        />
        <Metric
          icon={ClipboardList}
          label="Báo giá mới"
          value={String(data.counts.quotes)}
          onClick={() => navigate("quotes")}
        />
        <Metric
          icon={House}
          label="Mục nội dung"
          value={String(data.counts.content)}
          onClick={() => navigate("home")}
        />
        <Metric
          icon={ArrowDownToLine}
          label="Dung lượng ảnh"
          value={formatBytes(data.counts.bytes)}
          onClick={() => navigate("media")}
        />
      </div>
      <div className="dashboard-grid">
        <section className="panel">
          <div className="toolbar">
            <h3>Hoạt động gần đây</h3>
            {canPublish && (
              <button className="text-button" onClick={() => navigate("audit")}>
                Xem nhật ký <ArrowUpRight size={15} />
              </button>
            )}
          </div>
          {!data.recent.length && <p className="empty">Chưa có hoạt động.</p>}
          {data.recent.map((item) => (
            <div className="list-row" key={item.id}>
              <span>{auditLabels[item.action] || item.action}</span>
              <small>{formatDate(item.created_at)}</small>
            </div>
          ))}
        </section>
        {canPublish && <ReleasePanel revision={revision} />}
      </div>
    </>
  );
}

function Metric({
  icon: Icon,
  label,
  value,
  onClick,
}: {
  icon: typeof Image;
  label: string;
  value: string;
  onClick: () => void;
}) {
  return (
    <button className="metric" onClick={onClick}>
      <span className="metric-icon">
        <Icon size={20} />
      </span>
      <ArrowUpRight className="metric-arrow" size={17} />
      <strong>{value}</strong>
      <span>{label}</span>
    </button>
  );
}

function ReleasePanel({ revision }: { revision: number }) {
  const [localRevision, reload] = useState(0);
  const [message, setMessage] = useState("");
  const query = useApi<{ entries: { id: number; created_at: string; active: number }[] }>(
    "/releases",
    revision + localRevision,
  );
  return (
    <section className="panel">
      <h3>Lịch sử xuất bản</h3>
      <DataState
        error={query.error || message}
        loaded={!!query.data}
        empty={!query.data?.entries.length}
      />
      {query.data?.entries.slice(0, 5).map((release) => (
        <div className="list-row" key={release.id}>
          <span>{formatDate(release.created_at)}</span>
          {release.active ? (
            <span className="badge">Đang công khai</span>
          ) : (
            <button
              className="icon-button"
              aria-label="Khôi phục bản xuất bản"
              onClick={async () => {
                if (!window.confirm("Khôi phục phiên bản công khai này?")) return;
                try {
                  await change(`/releases/${release.id}/restore`);
                  reload((i) => i + 1);
                  window.location.reload();
                } catch (error) {
                  setMessage(errorText(error));
                }
              }}
            >
              <RotateCcw size={16} />
            </button>
          )}
        </div>
      ))}
    </section>
  );
}

createRoot(document.getElementById("root")!).render(<Root />);
