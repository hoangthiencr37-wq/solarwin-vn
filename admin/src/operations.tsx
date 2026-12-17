import { useState, type FormEvent } from "react";
import { ArrowLeft, ChevronLeft, ChevronRight, RotateCcw } from "lucide-react";
import { quoteStatuses, type Role } from "../../shared/content";
import { change, errorText, formatDate, isLocal } from "./api";
import { useApi } from "./queries";

export const roles: Record<Role, string> = {
  staff: "Nhân viên",
  admin: "Quản trị viên",
  super_admin: "Quản trị cấp cao",
};
const statusNames = {
  new: "Mới",
  working: "Đang xử lý",
  contacted: "Đã liên hệ",
  closed: "Đã đóng",
} as const;
type Quote = {
  id: string;
  name: string;
  phone: string;
  need: string;
  status: keyof typeof statusNames;
  version: number;
  created_at: string;
};
type QuoteDetails = Quote & { address: string; bill: string; note: string };
const purposes: Record<string, string> = {
  "ho-gia-dinh": "Hộ gia đình",
  "doanh-nghiep": "Doanh nghiệp",
  "pin-luu-tru": "Pin lưu trữ",
  "tram-sac": "Trạm sạc xe điện",
  "bao-tri": "Bảo trì",
};
export const auditLabels: Record<string, string> = {
  "content.edit": "Lưu bản nháp",
  "content.publish": "Xuất bản nội dung",
  "content.submit": "Gửi bản nháp để duyệt",
  "content.create": "Thêm nội dung",
  "content.reorder": "Đổi thứ tự",
  "content.trash": "Đưa nội dung vào thùng rác",
  "content.restore": "Khôi phục nội dung",
  "content.restore_revision": "Khôi phục phiên bản chỉnh sửa",
  "media.upload": "Tải ảnh lên",
  "media.trash": "Đưa ảnh vào thùng rác",
  "media.restore": "Khôi phục ảnh",
  "quote.status": "Cập nhật yêu cầu báo giá",
  "user.invite": "Cấp quyền truy cập",
  "user.permissions": "Đổi quyền tài khoản",
  "publication.restore": "Khôi phục bản xuất bản",
  "backup.create": "Tạo bản sao lưu",
  "media.purge": "Xóa vĩnh viễn ảnh",
  "user.login": "Đăng nhập",
  "user.local_password": "Đặt mật khẩu thử nghiệm",
  "user.update": "Cập nhật tài khoản",
  "user.access_link": "Liên kết danh tính Access",
  "media.recover": "Dọn upload chưa hoàn tất",
};

export function DataState({
  error,
  loaded,
  empty,
}: {
  error?: string;
  loaded: boolean;
  empty?: boolean;
}) {
  if (error)
    return (
      <p className="error" role="alert">
        {error}
      </p>
    );
  if (!loaded) return <p className="empty">Đang tải dữ liệu…</p>;
  return empty ? <p className="empty">Chưa có dữ liệu.</p> : null;
}

export function Quotes() {
  const [id, setId] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(0);
  const [revision, reload] = useState(0);
  return id ? (
    <QuoteView
      key={id}
      id={id}
      back={() => {
        setId("");
        reload((value) => value + 1);
      }}
    />
  ) : (
    <QuoteList
      status={status}
      page={page}
      revision={revision}
      onPage={setPage}
      onStatus={(value) => {
        setStatus(value);
        setPage(0);
      }}
      open={setId}
    />
  );
}

function QuoteList({
  status,
  page,
  revision,
  onPage,
  onStatus,
  open,
}: {
  status: string;
  page: number;
  revision: number;
  onPage: (page: number) => void;
  onStatus: (status: string) => void;
  open: (id: string) => void;
}) {
  const query = useApi<{ entries: Quote[]; hasMore: boolean }>(
    `/quote-requests?before=${page * 30}${status ? `&status=${status}` : ""}`,
    revision,
  );
  return (
    <section className="panel">
      <div className="toolbar">
        <h3>Yêu cầu từ website</h3>
        <select
          aria-label="Lọc trạng thái"
          value={status}
          onChange={(event) => onStatus(event.target.value)}
        >
          <option value="">Mọi trạng thái</option>
          {quoteStatuses.map((value) => (
            <option value={value} key={value}>
              {statusNames[value]}
            </option>
          ))}
        </select>
      </div>
      <DataState error={query.error} loaded={!!query.data} empty={!query.data?.entries.length} />
      {!!query.data?.entries.length && (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Khách hàng</th>
                <th>Số điện thoại</th>
                <th>Nhu cầu</th>
                <th>Trạng thái</th>
                <th>Tiếp nhận</th>
              </tr>
            </thead>
            <tbody>
              {query.data.entries.map((quote) => (
                <tr key={quote.id}>
                  <td>
                    <button className="text-button" onClick={() => open(quote.id)}>
                      {quote.name}
                    </button>
                  </td>
                  <td>{quote.phone}</td>
                  <td>{purposes[quote.need]}</td>
                  <td>
                    <span className="badge">{statusNames[quote.status]}</span>
                  </td>
                  <td>{formatDate(quote.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {(page > 0 || query.data?.hasMore) && (
        <div className="pagination">
          <button
            className="icon-button"
            aria-label="Trang trước"
            disabled={!page}
            onClick={() => onPage(page - 1)}
          >
            <ChevronLeft size={18} />
          </button>
          <span>Trang {page + 1}</span>
          <button
            className="icon-button"
            aria-label="Trang tiếp theo"
            disabled={!query.data?.hasMore}
            onClick={() => onPage(page + 1)}
          >
            <ChevronRight size={18} />
          </button>
        </div>
      )}
    </section>
  );
}

function QuoteView({ id, back }: { id: string; back: () => void }) {
  const [revision, reload] = useState(0);
  const [status, select] = useState<Quote["status"] | "">("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const query = useApi<{
    entry: QuoteDetails;
    history: { status: Quote["status"]; actor: string; created_at: string }[];
  }>(`/quote-requests/${id}`, revision);
  const entry = query.data?.entry;
  return (
    <section className="panel">
      <button className="button subtle" onClick={back}>
        <ArrowLeft size={16} /> Danh sách báo giá
      </button>
      <DataState error={query.error} loaded={!!query.data} />
      {entry && (
        <>
          <h3 className="section-title">{entry.name}</h3>
          <dl className="details">
            <div>
              <dt>Điện thoại</dt>
              <dd>
                <a href={`tel:${entry.phone}`}>{entry.phone}</a>
              </dd>
            </div>
            <div>
              <dt>Nhu cầu</dt>
              <dd>{purposes[entry.need]}</dd>
            </div>
            <div>
              <dt>Địa chỉ</dt>
              <dd>{entry.address}</dd>
            </div>
            <div>
              <dt>Tiền điện</dt>
              <dd>{entry.bill || "—"}</dd>
            </div>
            <div>
              <dt>Lời nhắn</dt>
              <dd>{entry.note || "—"}</dd>
            </div>
            <div>
              <dt>Thời gian tiếp nhận</dt>
              <dd>{formatDate(entry.created_at)}</dd>
            </div>
          </dl>
          <form
            className="actions"
            onSubmit={async (event) => {
              event.preventDefault();
              setBusy(true);
              setMessage("");
              try {
                await change(
                  `/quote-requests/${id}/status`,
                  { status, version: entry.version },
                  "PATCH",
                );
                select("");
                reload((i) => i + 1);
              } catch (error) {
                setMessage(errorText(error));
              } finally {
                setBusy(false);
              }
            }}
          >
            <select
              aria-label="Trạng thái xử lý"
              value={status || entry.status}
              onChange={(event) => select(event.target.value as Quote["status"])}
            >
              {quoteStatuses.map((value) => (
                <option value={value} key={value}>
                  {statusNames[value]}
                </option>
              ))}
            </select>
            <button
              className="button primary"
              disabled={busy || !status || status === entry.status}
            >
              Cập nhật trạng thái
            </button>
          </form>
          {message && (
            <p className="error" role="alert">
              {message}
            </p>
          )}
          <h4>Lịch sử xử lý</h4>
          {query.data?.history.map((item, index) => (
            <div className="list-row" key={index}>
              <span>
                {statusNames[item.status]} · {item.actor || "Website"}
              </span>
              <small>{formatDate(item.created_at)}</small>
            </div>
          ))}
        </>
      )}
    </section>
  );
}

type Account = {
  id: string;
  name: string;
  email: string;
  role: Role;
  active: number;
  version: number;
};
export function Users({ self }: { self: string }) {
  const [revision, reload] = useState(0);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [passwordFor, setPasswordFor] = useState("");
  const [rename, setRename] = useState<Account | null>(null);
  const query = useApi<{ entries: Account[] }>("/users", revision);
  async function save(path: string, data: Record<string, unknown>, method = "POST") {
    setBusy(true);
    setMessage("");
    try {
      await change(path, data, method);
      reload((value) => value + 1);
      return true;
    } catch (error) {
      setMessage(errorText(error));
      return false;
    } finally {
      setBusy(false);
    }
  }
  async function invite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    if (await save("/users", Object.fromEntries(new FormData(form)))) form.reset();
  }
  return (
    <section className="panel">
      <h3>Cấp quyền theo email</h3>
      <form className="inline-form" onSubmit={invite}>
        <label className="field">
          Họ tên
          <input name="name" required minLength={2} maxLength={80} />
        </label>
        <label className="field">
          Email
          <input name="email" required type="email" />
        </label>
        <label className="field">
          Vai trò
          <select name="role">
            {Object.entries(roles).map(([role, label]) => (
              <option key={role} value={role}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <button className="button primary" disabled={busy}>
          Cấp quyền
        </button>
      </form>
      {message && (
        <p className="error" role="alert">
          {message}
        </p>
      )}
      <DataState error={query.error} loaded={!!query.data} />
      {rename && (
        <form
          className="inline-form"
          onSubmit={async (event) => {
            event.preventDefault();
            const name = String(new FormData(event.currentTarget).get("name"));
            if (
              await save(
                `/users/${rename.id}`,
                { name, version: rename.version, role: rename.role, active: !!rename.active },
                "PATCH",
              )
            ) {
              if (rename.id === self) window.location.reload();
              else setRename(null);
            }
          }}
        >
          <label className="field">
            Tên hiển thị
            <input
              key={rename.id}
              name="name"
              defaultValue={rename.name}
              required
              minLength={2}
              maxLength={80}
            />
          </label>
          <button className="button primary" disabled={busy}>
            Lưu tên
          </button>
          <button type="button" className="button subtle" onClick={() => setRename(null)}>
            Hủy
          </button>
        </form>
      )}
      {passwordFor && (
        <form
          className="inline-form"
          onSubmit={async (event) => {
            event.preventDefault();
            const body = Object.fromEntries(new FormData(event.currentTarget));
            if (await save(`/local/users/${passwordFor}/password`, body)) setPasswordFor("");
          }}
        >
          <label className="field">
            Mật khẩu Local mới
            <input
              name="password"
              type="password"
              required
              minLength={12}
              maxLength={100}
              autoComplete="new-password"
            />
          </label>
          <button className="button primary" disabled={busy}>
            Đặt mật khẩu
          </button>
          <button type="button" className="button subtle" onClick={() => setPasswordFor("")}>
            Hủy
          </button>
        </form>
      )}
      {query.data?.entries.map((user) => (
        <div className="list-row" key={user.id}>
          <div>
            <strong>{user.name}</strong>
            <small>{user.email}</small>
          </div>
          <div className="actions">
            <button className="button subtle" disabled={busy} onClick={() => setRename(user)}>
              Đổi tên
            </button>
            {isLocal && user.id !== self && (
              <button className="button subtle" onClick={() => setPasswordFor(user.id)}>
                Mật khẩu Local
              </button>
            )}
            <select
              aria-label={`Vai trò của ${user.name}`}
              value={user.role}
              disabled={user.id === self || busy}
              onChange={(event) =>
                void save(
                  `/users/${user.id}`,
                  {
                    name: user.name,
                    version: user.version,
                    active: !!user.active,
                    role: event.target.value,
                  },
                  "PATCH",
                )
              }
            >
              {Object.entries(roles).map(([role, label]) => (
                <option key={role} value={role}>
                  {label}
                </option>
              ))}
            </select>
            <button
              className="button subtle"
              disabled={user.id === self || busy}
              onClick={() =>
                void save(
                  `/users/${user.id}`,
                  { name: user.name, version: user.version, active: !user.active, role: user.role },
                  "PATCH",
                )
              }
            >
              {user.active ? "Thu hồi quyền" : "Mở khóa"}
            </button>
          </div>
        </div>
      ))}
    </section>
  );
}

export function Trash({ canPurge }: { canPurge: boolean }) {
  const [revision, reload] = useState(0);
  const [error, setError] = useState("");
  const [recovery, setRecovery] = useState("");
  const [recovering, setRecovering] = useState(false);
  const query = useApi<{
    entries: { id: string; title: string }[];
    media: { id: string; name: string }[];
  }>("/trash", revision);
  async function restore(type: string, id: string, action = "restore") {
    try {
      await change(`/${type}/${id}/${action}`);
      reload((value) => value + 1);
      setError("");
    } catch (problem) {
      setError(errorText(problem));
    }
  }
  return (
    <section className="panel">
      {canPurge && (
        <div className="toolbar">
          <button
            disabled={recovering}
            className="button subtle"
            onClick={async () => {
              if (!window.confirm("Dọn tối đa 5 upload chưa hoàn tất đã treo trên một giờ?"))
                return;
              setRecovering(true);
              setError("");
              setRecovery("");
              try {
                const data = await change<{ removed: number }>("/media/recover-pending");
                setRecovery(`Đã dọn ${data.removed} upload chưa hoàn tất.`);
              } catch (problem) {
                setError(errorText(problem));
              } finally {
                setRecovering(false);
              }
            }}
          >
            Dọn upload chưa hoàn tất
          </button>
          {recovery && <p role="status">{recovery}</p>}
        </div>
      )}
      <DataState
        error={query.error || error}
        loaded={!!query.data}
        empty={!query.data?.media.length && !query.data?.entries.length}
      />
      {query.data?.entries.map((row) => (
        <div className="list-row" key={row.id}>
          <span>{row.title}</span>
          <button className="button subtle" onClick={() => void restore("content", row.id)}>
            <RotateCcw size={15} /> Khôi phục
          </button>
        </div>
      ))}
      {query.data?.media.map((row) => (
        <div className="list-row" key={row.id}>
          <span>{row.name}</span>
          <div className="actions">
            <button className="button subtle" onClick={() => void restore("media", row.id)}>
              <RotateCcw size={15} /> Khôi phục
            </button>
            {canPurge && (
              <button
                className="button quiet"
                onClick={() => {
                  if (window.confirm(`Xóa vĩnh viễn “${row.name}” và giải phóng dung lượng?`))
                    void restore("media", row.id, "purge");
                }}
              >
                Xóa vĩnh viễn
              </button>
            )}
          </div>
        </div>
      ))}
    </section>
  );
}

type AuditEvent = { id: number; action: string; target: string; actor: string; created_at: string };
export function Audit() {
  const [cursor, setCursor] = useState<number[]>([]);
  const query = useApi<{ entries: AuditEvent[] }>(
    `/audit-events?before=${cursor.at(-1) ?? Number.MAX_SAFE_INTEGER}`,
  );
  return (
    <section className="panel">
      <DataState error={query.error} loaded={!!query.data} empty={!query.data?.entries.length} />
      {query.data?.entries.map((row) => (
        <div className="list-row" key={row.id}>
          <div>
            <strong>{auditLabels[row.action] || row.action}</strong>
            <small>{row.actor || "Hệ thống"}</small>
          </div>
          <small>{formatDate(row.created_at)}</small>
        </div>
      ))}
      {(cursor.length > 0 || query.data?.entries.length === 50) && (
        <div className="pagination">
          <button
            className="button subtle"
            disabled={!cursor.length}
            onClick={() => setCursor(cursor.slice(0, -1))}
          >
            Trang trước
          </button>
          <button
            className="button subtle"
            disabled={query.data?.entries.length !== 50}
            onClick={() => setCursor([...cursor, query.data!.entries.at(-1)!.id])}
          >
            Trang tiếp
          </button>
        </div>
      )}
    </section>
  );
}

export function Backups() {
  const query = useApi<{
    entries: { id: number; label: string; file_count: number; created_at: string }[];
  }>("/backups");
  return (
    <section className="panel">
      <h3>Bản sao ở máy công ty</h3>
      <p className="muted">
        Tạo và kiểm tra bản sao bằng công cụ sao lưu {isLocal ? "Local" : "Backend"} trong tài liệu
        bàn giao.
      </p>
      <DataState error={query.error} loaded={!!query.data} empty={!query.data?.entries.length} />
      {query.data?.entries.map((row) => (
        <div className="list-row" key={row.id}>
          <div>
            <strong>{row.label}</strong>
            <small>{row.file_count} tệp</small>
          </div>
          <small>{formatDate(row.created_at)}</small>
        </div>
      ))}
    </section>
  );
}
